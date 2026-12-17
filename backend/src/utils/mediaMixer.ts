import { execFile } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { promisify } from 'util';
import { PutObjectCommand } from '@aws-sdk/client-s3';
import { v4 as uuidv4 } from 'uuid';
import { buildS3PublicUrl, getS3Client, isS3Configured } from './s3';

const execFileAsync = promisify(execFile);

let ffmpegChecked: boolean | null = null;

export async function isFfmpegAvailable(): Promise<boolean> {
  if (ffmpegChecked !== null) return ffmpegChecked;
  try {
    await execFileAsync('ffmpeg', ['-version'], { timeout: 4000 });
    ffmpegChecked = true;
  } catch {
    ffmpegChecked = false;
  }
  return ffmpegChecked;
}

async function hasAudioStream(filePath: string): Promise<boolean> {
  try {
    const { stdout } = await execFileAsync(
      'ffprobe',
      ['-v', 'error', '-select_streams', 'a', '-show_entries', 'stream=index', '-of', 'csv=p=0', filePath],
      { timeout: 8000 }
    );
    return stdout.trim().length > 0;
  } catch {
    return false;
  }
}

async function downloadToFile(url: string, destPath: string): Promise<void> {
  const resp = await fetch(url, { redirect: 'follow' });
  if (!resp.ok) {
    throw new Error(`Failed to download media (${resp.status}) from ${url}`);
  }
  const buf = Buffer.from(await resp.arrayBuffer());
  await fs.promises.writeFile(destPath, buf);
}

export interface MixVideoOptions {
  videoUrl?: string;
  localVideoPath?: string;
  musicUrl?: string;
  musicStartOffset?: number;
  originalVolume?: number; // 0..100
  musicVolume?: number; // 0..100
  trimStart?: number;
  trimEnd?: number;
}

export interface MixVideoResult {
  videoUrl: string;
  s3Key: string | null;
}

/**
 * Mixes a video (WebM/MP4) with a background music track using FFmpeg,
 * applies dual volume levels + start offset + optional trim,
 * and uploads the watermark-free HD MP4 to S3 (or local /uploads).
 * Returns null if FFmpeg is unavailable or no mixing/transcoding was needed.
 */
export async function mixVideoWithMusic(opts: MixVideoOptions): Promise<MixVideoResult | null> {
  const available = await isFfmpegAvailable();
  if (!available) {
    console.warn('FFmpeg not available; skipping server-side audio/video mix.');
    return null;
  }

  const hasMusic = Boolean(opts.musicUrl && (opts.musicVolume ?? 80) > 0);
  const origVol = Math.min(Math.max((opts.originalVolume ?? 100) / 100, 0), 1);
  const musVol = Math.min(Math.max((opts.musicVolume ?? 80) / 100, 0), 1);
  const musicOffset = Math.max(0, Number(opts.musicStartOffset || 0));
  const trimStart = Math.max(0, Number(opts.trimStart || 0));
  const trimEnd = Number(opts.trimEnd || 0);
  const hasTrim = trimStart > 0 || (trimEnd > 0 && trimEnd > trimStart);

  if (!hasMusic && !hasTrim && origVol === 1) {
    return null;
  }

  const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'besides-mix-'));
  const inputVideoPath = path.join(tmpDir, 'input_video.bin');
  const inputMusicPath = path.join(tmpDir, 'input_music.mp3');
  const outputPath = path.join(tmpDir, `mixed_${uuidv4()}.mp4`);

  try {
    if (opts.localVideoPath && fs.existsSync(opts.localVideoPath)) {
      await fs.promises.copyFile(opts.localVideoPath, inputVideoPath);
    } else if (opts.videoUrl) {
      await downloadToFile(opts.videoUrl, inputVideoPath);
    } else {
      return null;
    }

    if (hasMusic && opts.musicUrl) {
      await downloadToFile(opts.musicUrl, inputMusicPath);
    }

    const videoHasAudio = await hasAudioStream(inputVideoPath);
    const args: string[] = ['-y'];

    if (trimStart > 0) {
      args.push('-ss', String(trimStart));
    }
    args.push('-i', inputVideoPath);
    if (hasTrim && trimEnd > trimStart) {
      args.push('-t', String(trimEnd - trimStart));
    }

    if (hasMusic) {
      args.push('-stream_loop', '-1');
      if (musicOffset > 0) {
        args.push('-ss', String(musicOffset));
      }
      args.push('-i', inputMusicPath);
    }

    // Build audio filter graph
    if (hasMusic && videoHasAudio && origVol > 0) {
      args.push(
        '-filter_complex',
        `[0:a]volume=${origVol.toFixed(2)}[a0];[1:a]volume=${musVol.toFixed(2)}[a1];[a0][a1]amix=inputs=2:duration=first:dropout_transition=2[aout]`,
        '-map',
        '0:v:0',
        '-map',
        '[aout]'
      );
    } else if (hasMusic) {
      args.push(
        '-filter_complex',
        `[1:a]volume=${musVol.toFixed(2)}[aout]`,
        '-map',
        '0:v:0',
        '-map',
        '[aout]'
      );
    } else if (videoHasAudio && origVol === 0) {
      args.push('-map', '0:v:0', '-an');
    } else if (videoHasAudio && origVol < 1) {
      args.push(
        '-filter_complex',
        `[0:a]volume=${origVol.toFixed(2)}[aout]`,
        '-map',
        '0:v:0',
        '-map',
        '[aout]'
      );
    }

    const isMp4Source = (opts.videoUrl || opts.localVideoPath || '').toLowerCase().includes('.mp4');
    if (isMp4Source && !hasTrim) {
      args.push('-c:v', 'copy');
    } else {
      args.push(
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-crf',
        '18',
        '-pix_fmt',
        'yuv420p',
        '-movflags',
        '+faststart'
      );
    }

    if (!(videoHasAudio && origVol === 0 && !hasMusic)) {
      args.push('-c:a', 'aac', '-b:a', '192k', '-shortest');
    }

    args.push(outputPath);

    await execFileAsync('ffmpeg', args, { timeout: 120000, maxBuffer: 10 * 1024 * 1024 });

    const outBuffer = await fs.promises.readFile(outputPath);
    const key = `videos/${uuidv4()}.mp4`;

    if (isS3Configured()) {
      const bucket = process.env.AWS_S3_BUCKET || process.env.S3_BUCKET_NAME || '';
      await getS3Client().send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: key,
          Body: outBuffer,
          ContentType: 'video/mp4',
        })
      );
      return {
        videoUrl: buildS3PublicUrl(key),
        s3Key: key,
      };
    }

    const uploadDir = path.resolve(process.env.UPLOAD_DIR || './uploads');
    if (!fs.existsSync(uploadDir)) {
      fs.mkdirSync(uploadDir, { recursive: true });
    }
    const localName = `${uuidv4()}.mp4`;
    await fs.promises.writeFile(path.join(uploadDir, localName), outBuffer);
    const baseUrl = (process.env.BASE_URL || 'http://localhost:5000').replace(/\/$/, '');
    return {
      videoUrl: `${baseUrl}/uploads/${localName}`,
      s3Key: null,
    };
  } catch (err) {
    console.error('FFmpeg mixVideoWithMusic failed:', err);
    return null;
  } finally {
    fs.promises.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}
