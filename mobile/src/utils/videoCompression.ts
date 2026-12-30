/**
 * Web/default fallback: returns the original URI without importing native-only
 * `react-native-compressor` modules (native builds use `videoCompression.native.ts`).
 */
export async function compressVideoForUpload(
  uri: string,
  _onProgress?: (fraction: number) => void
): Promise<string> {
  return uri;
}
