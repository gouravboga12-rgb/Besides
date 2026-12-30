import { NativeModules } from 'react-native';

const hasNativeCompressorRuntime = (): boolean => {
  try {
    return Boolean(
      (global as any)?.NitroModulesProxy ||
        NativeModules?.NitroModules ||
        NativeModules?.Compressor
    );
  } catch {
    return false;
  }
};

/**
 * Native implementation (Android & iOS): compresses videos to 1080p Full HD using
 * hardware-accelerated H.264 ('auto' mode) before uploading.
 * Guards against calling NitroModules/Compressor on older APKs without the native module.
 */
export async function compressVideoForUpload(
  uri: string,
  onProgress?: (fraction: number) => void
): Promise<string> {
  if (!uri || !hasNativeCompressorRuntime()) return uri;
  try {
    // Dynamic require only after confirming the native NitroModules/Compressor runtime exists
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
