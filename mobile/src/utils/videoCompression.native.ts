/**
 * Native implementation (Android & iOS): compresses videos to 1080p Full HD using
 * hardware-accelerated H.264 ('auto' mode) before uploading.
 */
export async function compressVideoForUpload(
  uri: string,
  onProgress?: (fraction: number) => void
): Promise<string> {
  if (!uri) return uri;
  try {
    // Dynamic require so older APKs without the native compressor still run OTA updates safely
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const compressor = require('react-native-compressor');
    const VideoCompressor = compressor?.Video;
    if (!VideoCompressor || typeof VideoCompressor.compress !== 'function') {
      return uri;
    }
    const compressedUri: string = await VideoCompressor.compress(
      uri,
      {
        compressionMethod: 'auto',
        maxSize: 1080,
      },
      (progress: number) => {
        if (onProgress && Number.isFinite(progress)) {
          onProgress(Math.min(1, Math.max(0, progress)));
        }
      }
    );
    return compressedUri || uri;
  } catch {
    return uri;
  }
}
