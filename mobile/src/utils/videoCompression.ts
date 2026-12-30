export interface CompressedWebVideoResult {
  blob: Blob;
  compressed: boolean;
  contentType: string;
}

export interface CompressedNativeVideoResult {
  uri: string;
  compressed: boolean;
}

/**
 * Web/default fallback for native URI helper.
 */
export async function compressVideoFileForUpload(
  uri: string,
  _onProgress?: (fraction: number) => void
): Promise<CompressedNativeVideoResult> {
  return { uri, compressed: false };
}

export async function compressVideoForUpload(
  uri: string,
  _onProgress?: (fraction: number) => void
): Promise<string> {
  return uri;
}

const MIN_COMPRESS_BYTES = 2 * 1024 * 1024; // 2 MB
const MAX_COMPRESS_BYTES = 150 * 1024 * 1024; // 150 MB
const COMPRESS_TIMEOUT_MS = 45_000;

/**
 * Instagram-style client-side Web video compression using Mediabunny + WebCodecs GPU acceleration.
 * Converts large uploaded/recorded clips into fast-start 720p H.264/AAC MP4 right in the browser,
 * gracefully falling back to the original blob if WebCodecs is unavailable or slower/larger.
 */
export async function compressWebVideoForUpload(
  file: Blob | File,
  onProgress?: (fraction: number) => void
): Promise<CompressedWebVideoResult> {
  const fallbackMime = (file?.type || 'video/mp4').split(';')[0].trim().toLowerCase() || 'video/mp4';
  if (!file || typeof window === 'undefined') {
    return { blob: file, compressed: false, contentType: fallbackMime };
  }
  if (typeof (window as any).VideoEncoder === 'undefined') {
    return { blob: file, compressed: false, contentType: fallbackMime };
  }
  if (file.size <= MIN_COMPRESS_BYTES || file.size > MAX_COMPRESS_BYTES) {
    return { blob: file, compressed: false, contentType: fallbackMime };
  }

  let input: any = null;
  let conversion: any = null;
  let timeoutHandle: any = null;
  let timedOut = false;

  try {
    const mb = await import('mediabunny');
    const {
      ALL_FORMATS,
      BlobSource,
      BufferTarget,
      Conversion,
      Input,
      Mp4OutputFormat,
      Output,
    } = mb as any;

    if (!ALL_FORMATS || !BlobSource || !BufferTarget || !Conversion || !Input || !Mp4OutputFormat || !Output) {
      return { blob: file, compressed: false, contentType: fallbackMime };
    }

    input = new Input({
      formats: ALL_FORMATS,
      source: new BlobSource(file),
    });

    const videoTrack = await input.getPrimaryVideoTrack?.().catch(() => null);
    if (!videoTrack) {
      return { blob: file, compressed: false, contentType: fallbackMime };
    }

    const dispW = Number(videoTrack.displayWidth || videoTrack.codedWidth || 720);
    const dispH = Number(videoTrack.displayHeight || videoTrack.codedHeight || 1280);
    const isPortrait = dispH >= dispW;

    const videoOptions: Record<string, any> = {
      codec: 'avc',
      bitrate: 2_000_000,
      fit: 'contain',
      hardwareAcceleration: 'prefer-hardware',
    };
    if (isPortrait) {
      videoOptions.width = Math.min(720, Math.max(2, Math.round(dispW)));
    } else {
      videoOptions.height = Math.min(720, Math.max(2, Math.round(dispH)));
    }

    const output = new Output({
      format: new Mp4OutputFormat({ fastStart: 'in-memory' }),
      target: new BufferTarget(),
    });

    conversion = await Conversion.init({
      input,
      output,
      video: videoOptions,
      audio: {
        codec: 'aac',
        bitrate: 128_000,
      },
    });

    if (!conversion?.isValid) {
      return { blob: file, compressed: false, contentType: fallbackMime };
    }

    conversion.onProgress = (progress: number) => {
      if (!timedOut && onProgress && Number.isFinite(progress)) {
        onProgress(Math.min(1, Math.max(0, progress)));
      }
    };

    await Promise.race([
      conversion.execute(),
      new Promise((_, reject) => {
        timeoutHandle = setTimeout(() => {
          timedOut = true;
          try {
            void conversion?.cancel?.();
          } catch {}
          reject(new Error('Web video compression timed out'));
        }, COMPRESS_TIMEOUT_MS);
      }),
    ]);

    if (timeoutHandle) clearTimeout(timeoutHandle);

    const mp4Buffer = output?.target?.buffer;
    if (!mp4Buffer || mp4Buffer.byteLength <= 0) {
      return { blob: file, compressed: false, contentType: fallbackMime };
    }

    const compressedBlob = new Blob([mp4Buffer], { type: 'video/mp4' });
    if (compressedBlob.size >= file.size * 0.96) {
      // Original file is already equally compact or smaller
      return { blob: file, compressed: false, contentType: fallbackMime };
    }

    onProgress?.(1);
    return {
      blob: compressedBlob,
      compressed: true,
      contentType: 'video/mp4',
    };
  } catch {
    return { blob: file, compressed: false, contentType: fallbackMime };
  } finally {
    if (timeoutHandle) clearTimeout(timeoutHandle);
    try {
      input?.dispose?.();
    } catch {}
  }
}
