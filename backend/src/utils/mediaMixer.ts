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

async function getVideoCodec(filePath: string): Promise<string> {
  try {
    const { stdout } = await execFileAsync(
      'ffprobe',
      ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=codec_name', '-of', 'csv=p=0', filePath],
      { timeout: 8000 }
    );
    return stdout.trim().toLowerCase();
  } catch {
    return '';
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
  sourceDuration?: number;
  filterId?: string;
  beautyEnabled?: boolean;
  compressForMobile?: boolean;
}

function buildVideoFilterExpr(filterId?: string, beautyEnabled?: boolean): string | null {
  const parts: string[] = [];
  switch ((filterId || 'normal').toLowerCase()) {
    case 'warm':
      parts.push('eq=saturation=1.18:brightness=0.03', 'colorbalance=rs=0.08:gs=0.02:bs=-0.06');
      break;
    case 'cool':
      parts.push('eq=saturation=1.08:contrast=1.04', 'colorbalance=rs=-0.06:gs=0.01:bs=0.09');
      break;
    case 'vivid':
      parts.push('eq=saturation=1.35:contrast=1.12');
      break;
    case 'vintage':
      parts.push('eq=saturation=0.72:contrast=1.08', 'colorbalance=rs=0.10:gs=0.04:bs=-0.08');
      break;
    case 'bw':
      parts.push('hue=s=0', 'eq=contrast=1.12');
      break;
    case 'cinema':
      parts.push('eq=contrast=1.14:saturation=1.15', 'colorbalance=rs=0.04:bs=0.06');
      break;
    default:
      break;
  }
  if (beautyEnabled) {
    parts.push('eq=brightness=0.04:contrast=0.96:saturation=1.06');
  }
  return parts.length > 0 ? parts.join(',') : null;
}

function normalizeInternalMusicUrl(url?: string): string | undefined {
  if (!url) return undefined;
  const port = process.env.PORT || '5000';
  if (url.startsWith('/api/music/stream/')) {
    return `http://127.0.0.1:${port}${url}`;
  }
  const match = url.match(/\/api\/music\/stream\/[^?#]+/);
  if (match && (url.includes('16.170.255.17') || url.includes('localhost'))) {
    return `http://127.0.0.1:${port}${match[0]}`;
  }
  return url;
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

  const vfExpr = buildVideoFilterExpr(opts.filterId, opts.beautyEnabled);
  const resolvedMusicUrl = normalizeInternalMusicUrl(opts.musicUrl);
  const hasMusic = Boolean(resolvedMusicUrl && (opts.musicVolume ?? 80) > 0);
  const origVol = Math.min(Math.max((opts.originalVolume ?? 100) / 100, 0), 1);
  const musVol = Math.min(Math.max((opts.musicVolume ?? 80) / 100, 0), 1);
  const musicOffset = Math.max(0, Number(opts.musicStartOffset || 0));
  const trimStart = Math.max(0, Number(opts.trimStart || 0));
  const trimEnd = Number(opts.trimEnd || 0);
  const srcDur = Number(opts.sourceDuration || 0);
  const hasTrim =
    trimStart > 0 ||
    (trimEnd > 0 && trimEnd > trimStart && (srcDur <= 0 || trimEnd < srcDur - 0.5));

  if (!hasMusic && !hasTrim && !vfExpr && origVol === 1 && !opts.compressForMobile) {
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

    if (hasMusic && resolvedMusicUrl) {
      await downloadToFile(resolvedMusicUrl, inputMusicPath);
    }

    const [videoHasAudio, videoCodec] = await Promise.all([
      hasAudioStream(inputVideoPath),
      getVideoCodec(inputVideoPath),
    ]);
    const args: string[] = ['-y'];

    if (trimStart > 0) {
      args.push('-ss', String(trimStart));
    }
    args.push('-i', inputVideoPath);
    if (hasTrim && trimEnd > trimStart) {
      args.push('-t', String(trimEnd - trimStart));
    }

    if (hasMusic) {
      args.push('-stream_loop', '-1', '-i', inputMusicPath);
    }

    const musicTrimPrefix = musicOffset > 0 ? `atrim=start=${musicOffset},asetpts=PTS-STARTPTS,` : '';

    // Build audio filter graph
    if (hasMusic && videoHasAudio && origVol > 0) {
      args.push(
        '-filter_complex',
        `[0:a]volume=${origVol.toFixed(2)}[a0];[1:a]${musicTrimPrefix}volume=${musVol.toFixed(2)}[a1];[a0][a1]amix=inputs=2:duration=first:dropout_transition=2[aout]`,
        '-map',
        '0:v:0',
        '-map',
        '[aout]'
      );
    } else if (hasMusic) {
      args.push(
        '-filter_complex',
        `[1:a]${musicTrimPrefix}volume=${musVol.toFixed(2)}[aout]`,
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

    const inputStat = await fs.promises.stat(inputVideoPath);
    const inputSizeMb = inputStat.size / (1024 * 1024);
    const needsMobileCompress = Boolean(opts.compressForMobile) && (inputSizeMb > 8 || videoCodec !== 'h264');

    if (!hasMusic && !hasTrim && !vfExpr && origVol === 1 && !needsMobileCompress) {
      return null;
    }

    const canStreamCopyVideo =
      (videoCodec === 'h264' || (opts.videoUrl || opts.localVideoPath || '').toLowerCase().includes('.mp4')) &&
      !hasTrim &&
      !vfExpr &&
      !needsMobileCompress;

    const scaleFilter = needsMobileCompress ? "scale='min(720,iw)':-2" : null;
    const combinedVf = [scaleFilter, vfExpr].filter(Boolean).join(',');
    if (combinedVf) {
      args.push('-vf', combinedVf);
    }
    if (canStreamCopyVideo) {
      args.push('-c:v', 'copy', '-movflags', '+faststart');
    } else {
      args.push(
        '-c:v',
        'libx264',
        '-threads',
        '1',
        '-preset',
        'ultrafast',
        '-crf',
        '24',
        '-maxrate',
        '1800k',
        '-bufsize',
        '3600k',
        '-pix_fmt',
        'yuv420p',
        '-movflags',
        '+faststart'
      );
    }

    if (!(videoHasAudio && origVol === 0 && !hasMusic)) {
      args.push('-c:a', 'aac', '-b:a', '128k', '-shortest');
    }

    args.push(outputPath);

    await execFileAsync('ffmpeg', args, { timeout: 300000, maxBuffer: 10 * 1024 * 1024 });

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
          CacheControl: 'public, max-age=31536000, immutable',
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
