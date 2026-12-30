import { NativeModules } from 'react-native';

export interface CompressedWebVideoResult {
  blob: Blob;
  compressed: boolean;
  contentType: string;
}

export interface CompressedNativeVideoResult {
  uri: string;
  compressed: boolean;
}

const hasNativeCompressorRuntime = (): boolean => {
  try {
    return Boolean(
      (global as any)?.__turboModuleProxy ||
        (global as any)?.NitroModulesProxy ||
        NativeModules?.NitroModules ||
        NativeModules?.Compressor
    );
  } catch {
    return false;
  }
};

/**
 * Native implementation (Android & iOS): compresses videos to crisp Instagram-style
 * 720p H.264 (~2 Mbps) using hardware-accelerated encoding before uploading.
 * Properly detects React Native New Architecture TurboModules (`global.__turboModuleProxy`).
 */
export async function compressVideoFileForUpload(
  uri: string,
  onProgress?: (fraction: number) => void
): Promise<CompressedNativeVideoResult> {
  if (!uri || !hasNativeCompressorRuntime()) {
    return { uri, compressed: false };
  }
  try {
    // Dynamic require only after confirming TurboModule/NativeModule runtime exists
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const compressor = require('react-native-compressor');
    const VideoCompressor = compressor?.Video;
    if (!VideoCompressor || typeof VideoCompressor.compress !== 'function') {
      return { uri, compressed: false };
    }
    const compressedUri: string = await VideoCompressor.compress(
      uri,
      {
        compressionMethod: 'auto',
        maxSize: 720,
        minimumFileSizeForCompress: 2,
      },
      (progress: number) => {
        if (onProgress && Number.isFinite(progress)) {
          onProgress(Math.min(1, Math.max(0, progress)));
        }
      }
    );
    if (compressedUri && compressedUri !== uri) {
      return { uri: compressedUri, compressed: true };
    }
    return { uri: compressedUri || uri, compressed: false };
  } catch {
    return { uri, compressed: false };
  }
}

export async function compressVideoForUpload(
  uri: string,
  onProgress?: (fraction: number) => void
): Promise<string> {
  const result = await compressVideoFileForUpload(uri, onProgress);
  return result.uri;
}

export async function compressWebVideoForUpload(
  file: Blob | File,
  _onProgress?: (fraction: number) => void
): Promise<CompressedWebVideoResult> {
  return {
    blob: file,
    compressed: false,
    contentType: (file?.type || 'video/mp4').split(';')[0].trim().toLowerCase(),
  };
}
