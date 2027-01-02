import { execFile } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { promisify } from 'util';
import prisma from '../prisma';
import { uploadFileToStorage, deleteFromS3ByUrl } from './s3';

const execFileAsync = promisify(execFile);

interface OptimizeJob {
  targetType: 'video' | 'reply';
  targetId: string;
  sourceUrl: string;
  needsThumbnail?: boolean;
  thumbnailOnly?: boolean;
}

const queue: OptimizeJob[] = [];
let isProcessing = false;

export function enqueueVideoOptimization(job: OptimizeJob) {
  if (!job.sourceUrl || !job.targetId) return;
  queue.push(job);
  if (!isProcessing) {
    void processNextJob();
  }
}

async function processNextJob() {
  if (isProcessing) return;
  const job = queue.shift();
  if (!job) return;
  isProcessing = true;

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'besides-opt-'));
  const inPath = path.join(tmpDir, 'input.mp4');
  const outPath = path.join(tmpDir, 'faststart.mp4');
  const thumbPath = path.join(tmpDir, 'thumb.jpg');

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 60_000);
    const resp = await fetch(job.sourceUrl, { signal: controller.signal });
    clearTimeout(timer);
    if (!resp.ok) throw new Error(`Download failed: ${resp.status}`);

    const buf = Buffer.from(await resp.arrayBuffer());
    if (buf.length < 1024) throw new Error('Video too small');
    fs.writeFileSync(inPath, buf);

    const extractSmartThumbnail = async (videoPath: string): Promise<string | undefined> => {
      try {
        // Use FFmpeg's thumbnail filter to pick the most representative non-black frame
        await execFileAsync(
          'ffmpeg',
          [
            '-y',
            '-i',
            videoPath,
            '-vf',
            "thumbnail,scale='min(480,iw)':-2",
            '-frames:v',
            '1',
            '-q:v',
            '4',
            thumbPath,
          ],
          { timeout: 25_000 }
        );
        if (fs.existsSync(thumbPath) && fs.statSync(thumbPath).size > 512) {
          const thumbBuf = fs.readFileSync(thumbPath);
          return await uploadFileToStorage(
            {
              buffer: thumbBuf,
              originalname: `thumb_${job.targetId}.jpg`,
              mimetype: 'image/jpeg',
            } as Express.Multer.File,
            'thumbnails'
          );
        }
      } catch {
        // Non-fatal if thumbnail extraction fails
      }
      return undefined;
    };

    if (job.thumbnailOnly) {
      const generatedThumbUrl = await extractSmartThumbnail(inPath);
      if (generatedThumbUrl) {
        if (job.targetType === 'video') {
          await prisma.video.update({
            where: { id: job.targetId },
            data: { thumbnailUrl: generatedThumbUrl },
          });
        } else {
          await prisma.videoReply.update({
            where: { id: job.targetId },
            data: { thumbnailUrl: generatedThumbUrl },
          });
        }
      }
      return;
    }

    // Transcode to universal 720p H.264 MP4 with +faststart (moov atom at front for instant start)
    await execFileAsync(
      'ffmpeg',
      [
        '-y',
        '-i',
        inPath,
        '-vf',
        "scale='min(720,iw)':-2",
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-crf',
        '24',
        '-pix_fmt',
        'yuv420p',
        '-c:a',
        'aac',
        '-b:a',
        '128k',
        '-movflags',
        '+faststart',
        outPath,
      ],
      { timeout: 120_000 }
    );

    const outBuf = fs.readFileSync(outPath);
    const optimizedUrl = await uploadFileToStorage(
      {
        buffer: outBuf,
        originalname: `opt_${job.targetId}.mp4`,
        mimetype: 'video/mp4',
      } as Express.Multer.File,
      'videos'
    );

    const generatedThumbUrl = job.needsThumbnail
      ? await extractSmartThumbnail(outPath)
      : undefined;

    if (job.targetType === 'video') {
      await prisma.video.update({
        where: { id: job.targetId },
        data: {
          videoUrl: optimizedUrl,
          ...(generatedThumbUrl ? { thumbnailUrl: generatedThumbUrl } : {}),
        },
      });
    } else {
      await prisma.videoReply.update({
        where: { id: job.targetId },
        data: {
          videoUrl: optimizedUrl,
          ...(generatedThumbUrl ? { thumbnailUrl: generatedThumbUrl } : {}),
        },
      });
    }

    // Remove the raw pre-optimized source object so every video is only stored once in S3
    if (job.sourceUrl && job.sourceUrl !== optimizedUrl) {
      await deleteFromS3ByUrl(job.sourceUrl).catch(() => {});
    }
  } catch (err: any) {
    console.warn(`[videoOptimizer] skipped ${job.targetType} ${job.targetId}:`, err?.message || err);
  } finally {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {}
    isProcessing = false;
    if (queue.length > 0) {
      setImmediate(() => void processNextJob());
    }
  }
}
