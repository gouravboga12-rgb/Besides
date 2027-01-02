import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand, DeleteObjectsCommand, CreateMultipartUploadCommand, UploadPartCommand, CompleteMultipartUploadCommand, AbortMultipartUploadCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import fs from 'fs';
import path from 'path';
import { v4 as uuidv4 } from 'uuid';

const getBucketName = () => process.env.AWS_S3_BUCKET || process.env.S3_BUCKET_NAME || '';
const getRegion = () => process.env.AWS_REGION || 'eu-north-1';
const getPublicCdnBase = () => (process.env.AWS_S3_PUBLIC_URL || '').trim().replace(/\/$/, '');

const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Extracts the S3 object key from either a direct S3 URL (virtual-hosted or path-style)
 * or a configured CloudFront/CDN URL (`AWS_S3_PUBLIC_URL`).
 */
export const extractS3KeyFromUrl = (url: string): string | null => {
  if (!url || typeof url !== 'string') return null;

  const cdnBase = getPublicCdnBase();
  if (cdnBase && url.startsWith(`${cdnBase}/`)) {
    const rawKey = url.slice(cdnBase.length + 1).split(/[?#]/)[0];
    return rawKey || null;
  }

  const bucket = getBucketName();
  if (!bucket) return null;

  const escapedBucket = escapeRegex(bucket);
  const virtualHosted = url.match(
    new RegExp(`^https?:\\/\\/${escapedBucket}\\.s3(?:\\.[a-z0-9-]+)?\\.amazonaws\\.com\\/([^?#]+)`, 'i')
  );
  if (virtualHosted?.[1]) return virtualHosted[1];

  const pathStyle = url.match(
    new RegExp(`^https?:\\/\\/s3(?:\\.[a-z0-9-]+)?\\.amazonaws\\.com\\/${escapedBucket}\\/([^?#]+)`, 'i')
  );
  return pathStyle?.[1] || null;
};

/**
 * Rewrites legacy direct S3 URLs to `AWS_S3_PUBLIC_URL` (CloudFront), leaving
 * presigned URLs (`X-Amz-*`) and external third-party URLs untouched.
 */
export const rewriteS3UrlToCdn = (url: string): string => {
  if (!url || typeof url !== 'string') return url;
  const cdnBase = getPublicCdnBase();
  if (!cdnBase || url.startsWith(`${cdnBase}/`) || url.includes('X-Amz-')) {
    return url;
  }

  const key = extractS3KeyFromUrl(url);
  if (!key) return url;

  const suffixMatch = url.match(/([?#].*)$/);
  return `${cdnBase}/${key}${suffixMatch?.[1] || ''}`;
};

/**
 * Recursively rewrites legacy S3 URLs in API JSON payloads when `AWS_S3_PUBLIC_URL` is configured.
 */
export const rewriteS3UrlsDeep = <T>(value: T, seen = new WeakSet<object>()): T => {
  if (!getPublicCdnBase() || value === null || value === undefined) return value;
  if (typeof value === 'string') return rewriteS3UrlToCdn(value) as unknown as T;
  if (typeof value !== 'object') return value;
  if (value instanceof Date || Buffer.isBuffer(value) || ArrayBuffer.isView(value)) return value;
  if (seen.has(value as object)) return value;
  seen.add(value as object);

  if (Array.isArray(value)) {
    return value.map((item) => rewriteS3UrlsDeep(item, seen)) as unknown as T;
  }

  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    out[k] = rewriteS3UrlsDeep(v, seen);
  }
  return out as T;
};

export const isS3Configured = (): boolean => {
  return Boolean(getBucketName() && process.env.AWS_ACCESS_KEY_ID && process.env.AWS_SECRET_ACCESS_KEY);
};

let cachedClient: S3Client | null = null;

export const getS3Client = (): S3Client => {
  if (!cachedClient) {
    cachedClient = new S3Client({
      region: getRegion(),
      credentials:
        process.env.AWS_ACCESS_KEY_ID && process.env.AWS_SECRET_ACCESS_KEY
          ? {
              accessKeyId: process.env.AWS_ACCESS_KEY_ID,
              secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
            }
          : undefined,
    });
  }
  return cachedClient;
};

export const buildS3PublicUrl = (key: string): string => {
  const bucket = getBucketName();
  const region = getRegion();
  const customCdn = process.env.AWS_S3_PUBLIC_URL;
  if (customCdn) {
    return `${customCdn.replace(/\/$/, '')}/${key}`;
  }
  return `https://${bucket}.s3.${region}.amazonaws.com/${key}`;
};

export type ChatMediaKind = 'image' | 'video' | 'voice' | 'audio' | 'document';

const ALLOWED_CHAT_MIME_PREFIXES: Record<ChatMediaKind, string[]> = {
  image: ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic'],
  video: ['video/mp4', 'video/quicktime', 'video/webm', 'video/x-m4v'],
  voice: ['audio/webm', 'audio/mp4', 'audio/mpeg', 'audio/ogg', 'audio/aac', 'audio/wav', 'audio/m4a', 'audio/x-m4a'],
  audio: ['audio/webm', 'audio/mp4', 'audio/mpeg', 'audio/ogg', 'audio/aac', 'audio/wav', 'audio/m4a', 'audio/x-m4a'],
  document: [
    'application/pdf',
    'text/plain',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/zip',
  ],
};

const MAX_CHAT_MEDIA_BYTES: Record<ChatMediaKind, number> = {
  image: 15 * 1024 * 1024, // 15 MB
  video: 100 * 1024 * 1024, // 100 MB
  voice: 15 * 1024 * 1024, // 15 MB
  audio: 25 * 1024 * 1024, // 25 MB
  document: 25 * 1024 * 1024, // 25 MB
};

export const inferChatMediaKind = (mimeType: string, requestedKind?: string): ChatMediaKind => {
  if (requestedKind && ['image', 'video', 'voice', 'audio', 'document'].includes(requestedKind)) {
    return requestedKind as ChatMediaKind;
  }
  const lower = (mimeType || '').toLowerCase();
  if (lower.startsWith('image/')) return 'image';
  if (lower.startsWith('video/')) return 'video';
  if (lower.startsWith('audio/')) return 'audio';
  return 'document';
};

export const validateChatMedia = (
  mimeType: string,
  sizeBytes: number,
  requestedKind?: string
): { valid: boolean; mediaType: ChatMediaKind; reason?: string } => {
  const cleanMime = (mimeType || '').split(';')[0].trim().toLowerCase();
  const mediaType = inferChatMediaKind(cleanMime, requestedKind);
  const allowed = ALLOWED_CHAT_MIME_PREFIXES[mediaType];

  if (!cleanMime || !allowed.includes(cleanMime)) {
    return {
      valid: false,
      mediaType,
      reason: `Unsupported ${mediaType} file type (${cleanMime || 'unknown'})`,
    };
  }

  const maxBytes = MAX_CHAT_MEDIA_BYTES[mediaType];
  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0 || sizeBytes > maxBytes) {
    return {
      valid: false,
      mediaType,
      reason: `File size exceeds limit (${Math.round(maxBytes / (1024 * 1024))} MB max for ${mediaType})`,
    };
  }

  return { valid: true, mediaType };
};

/**
 * Uploads a Multer file to AWS S3 when configured, or falls back to local /uploads.
 */
export const uploadFileToStorage = async (
  file: Express.Multer.File,
  folder: 'videos' | 'thumbnails' | 'avatars' | 'stories' | 'voice' | 'chat' | 'website' = 'videos'
): Promise<string> => {
  const ext = path.extname(file.originalname) || '.bin';
  const key = `${folder}/${uuidv4()}${ext}`;

  if (isS3Configured()) {
    const client = getS3Client();
    const body = file.buffer ?? fs.readFileSync(file.path);
    await client.send(
      new PutObjectCommand({
        Bucket: getBucketName(),
        Key: key,
        Body: body,
        ContentType: file.mimetype || 'application/octet-stream',
        CacheControl: 'public, max-age=31536000, immutable',
      })
    );
    if (file.path && fs.existsSync(file.path)) {
      fs.unlink(file.path, () => {});
    }
    return buildS3PublicUrl(key);
  }

  const baseUrl = (process.env.BASE_URL || 'http://localhost:5000').replace(/\/$/, '');
  if (file.filename) {
    return `${baseUrl}/uploads/${file.filename}`;
  }
  const uploadDir = path.resolve(process.env.UPLOAD_DIR || './uploads');
  if (!fs.existsSync(uploadDir)) {
    fs.mkdirSync(uploadDir, { recursive: true });
  }
  const localName = `${uuidv4()}${ext}`;
  fs.writeFileSync(path.join(uploadDir, localName), file.buffer);
  return `${baseUrl}/uploads/${localName}`;
};

/**
 * Uploads private chat media directly to S3 and returns the object key (without exposing a permanent public URL).
 */
export const uploadPrivateChatFileToS3 = async (
  file: Express.Multer.File,
  conversationId: string
): Promise<{ s3Key: string; fallbackUrl?: string }> => {
  const ext = path.extname(file.originalname) || '.bin';
  const s3Key = `chat/${conversationId}/${uuidv4()}${ext}`;

  if (isS3Configured()) {
    const client = getS3Client();
    const body = file.buffer ?? fs.readFileSync(file.path);
    await client.send(
      new PutObjectCommand({
        Bucket: getBucketName(),
        Key: s3Key,
        Body: body,
        ContentType: (file.mimetype || 'application/octet-stream').split(';')[0],
      })
    );
    if (file.path && fs.existsSync(file.path)) {
      fs.unlink(file.path, () => {});
    }
    return { s3Key };
  }

  const baseUrl = (process.env.BASE_URL || 'http://localhost:5000').replace(/\/$/, '');
  const uploadDir = path.resolve(process.env.UPLOAD_DIR || './uploads');
  if (!fs.existsSync(uploadDir)) {
    fs.mkdirSync(uploadDir, { recursive: true });
  }
  const localName = file.filename || `${uuidv4()}${ext}`;
  if (!file.filename && file.buffer) {
    fs.writeFileSync(path.join(uploadDir, localName), file.buffer);
  }
  return {
    s3Key: `local/${localName}`,
    fallbackUrl: `${baseUrl}/uploads/${localName}`,
  };
};

const inferVideoExtension = (mimeType: string, fallbackExt: string): string => {
  const clean = (mimeType || '').split(';')[0].trim().toLowerCase();
  if (clean === 'video/webm') return '.webm';
  if (clean === 'video/quicktime') return '.mov';
  if (clean === 'video/x-m4v') return '.m4v';
  if (clean === 'video/mp4') return '.mp4';
  if (clean === 'image/png') return '.png';
  if (clean === 'image/webp') return '.webp';
  if (clean === 'image/jpeg' || clean === 'image/jpg') return '.jpg';
  return fallbackExt || '.bin';
};

/**
 * Generates a presigned PUT URL for direct client-to-S3 uploads.
 * Intentionally omits CacheControl so browser CORS preflight only requires Content-Type.
 */
export const createPresignedUploadUrl = async (
  folder: string,
  filename: string,
  contentType: string
): Promise<{ uploadUrl: string; publicUrl: string; key: string; signedContentType: string }> => {
  if (!isS3Configured()) {
    throw new Error('AWS S3 is not configured on the server');
  }
  const cleanContentType = (contentType || 'application/octet-stream').split(';')[0].trim().toLowerCase();
  const ext = inferVideoExtension(cleanContentType, path.extname(filename));
  const key = `${folder}/${uuidv4()}${ext}`;
  const command = new PutObjectCommand({
    Bucket: getBucketName(),
    Key: key,
    ContentType: cleanContentType,
  });
  const uploadUrl = await getSignedUrl(getS3Client(), command, { expiresIn: 300 });
  return {
    uploadUrl,
    publicUrl: buildS3PublicUrl(key),
    key,
    signedContentType: cleanContentType,
  };
};

/**
 * Initializes a direct-to-S3 Multipart Upload with immutable CloudFront Cache-Control headers.
 */
export const initMultipartUpload = async (
  folder: 'videos' | 'thumbnails' | 'stories' = 'videos',
  filename: string,
  contentType: string
): Promise<{ uploadId: string; key: string; publicUrl: string; signedContentType: string }> => {
  if (!isS3Configured()) {
    throw new Error('AWS S3 is not configured on the server');
  }
  const cleanContentType = (contentType || 'video/mp4').split(';')[0].trim().toLowerCase();
  const ext = inferVideoExtension(cleanContentType, path.extname(filename || 'reel.mp4'));
  const key = `${folder}/${uuidv4()}${ext}`;
  const res = await getS3Client().send(
    new CreateMultipartUploadCommand({
      Bucket: getBucketName(),
      Key: key,
      ContentType: cleanContentType,
      CacheControl: 'public, max-age=31536000, immutable',
    })
  );
  if (!res.UploadId) {
    throw new Error('S3 failed to initialize multipart upload');
  }
  return {
    uploadId: res.UploadId,
    key,
    publicUrl: buildS3PublicUrl(key),
    signedContentType: cleanContentType,
  };
};

export const signMultipartPart = async (
  key: string,
  uploadId: string,
  partNumber: number
): Promise<string> => {
  if (!isS3Configured()) {
    throw new Error('AWS S3 is not configured on the server');
  }
  const command = new UploadPartCommand({
    Bucket: getBucketName(),
    Key: key,
    UploadId: uploadId,
    PartNumber: partNumber,
  });
  return getSignedUrl(getS3Client(), command, { expiresIn: 900 });
};

export const completeMultipartUpload = async (
  key: string,
  uploadId: string,
  parts: Array<{ PartNumber: number; ETag: string }>
): Promise<{ publicUrl: string; key: string }> => {
  if (!isS3Configured()) {
    throw new Error('AWS S3 is not configured on the server');
  }
  const sortedParts = [...parts]
    .filter((p) => Number.isFinite(p.PartNumber) && p.PartNumber >= 1 && p.ETag)
    .sort((a, b) => a.PartNumber - b.PartNumber)
    .map((p) => ({
      PartNumber: Number(p.PartNumber),
      ETag: String(p.ETag).trim(),
    }));
  if (sortedParts.length === 0) {
    throw new Error('At least one uploaded part is required to complete multipart upload');
  }
  await getS3Client().send(
    new CompleteMultipartUploadCommand({
      Bucket: getBucketName(),
      Key: key,
      UploadId: uploadId,
      MultipartUpload: { Parts: sortedParts },
    })
  );
  return { publicUrl: buildS3PublicUrl(key), key };
};

export const abortMultipartUpload = async (key: string, uploadId: string): Promise<void> => {
  if (!isS3Configured() || !key || !uploadId) return;
  await getS3Client()
    .send(
      new AbortMultipartUploadCommand({
        Bucket: getBucketName(),
        Key: key,
        UploadId: uploadId,
      })
    )
    .catch(() => {});
};

/**
 * Generates a short-lived pre-signed GET URL for private chat media objects.
 */
export const createPresignedDownloadUrl = async (
  s3Key: string,
  expiresInSeconds = 900
): Promise<string> => {
  if (!s3Key) throw new Error('S3 key is required');
  if (s3Key.startsWith('local/')) {
    const baseUrl = (process.env.BASE_URL || 'http://localhost:5000').replace(/\/$/, '');
    return `${baseUrl}/uploads/${s3Key.replace(/^local\//, '')}`;
  }
  if (!isS3Configured()) {
    throw new Error('AWS S3 is not configured on the server');
  }
  const command = new GetObjectCommand({
    Bucket: getBucketName(),
    Key: s3Key,
  });
  return getSignedUrl(getS3Client(), command, { expiresIn: expiresInSeconds });
};

export const deleteFromS3ByKey = async (key: string): Promise<void> => {
  if (!isS3Configured() || !key || key.startsWith('local/')) return;
  const cleanKey = key.replace(/^\/+/, '');
  if (!cleanKey) return;
  await getS3Client().send(
    new DeleteObjectCommand({
      Bucket: getBucketName(),
      Key: cleanKey,
    })
  );
};

export const deleteFromS3ByUrl = async (url: string): Promise<void> => {
  if (!isS3Configured() || !url) return;
  const key = extractS3KeyFromUrl(url);
  if (!key) return;
  await deleteFromS3ByKey(key);
};

/**
 * Deletes many S3 objects given a mix of public/CDN URLs or raw S3 object keys.
 * Safely deduplicates and ignores external URLs, empty values, and `local/` paths.
 */
export const deleteManyFromS3 = async (
  urlsOrKeys: Array<string | null | undefined>
): Promise<number> => {
  if (!isS3Configured() || !Array.isArray(urlsOrKeys) || urlsOrKeys.length === 0) return 0;
  const keySet = new Set<string>();
  for (const item of urlsOrKeys) {
    if (!item || typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (!trimmed || trimmed.startsWith('local/')) continue;
    if (/^https?:\/\//i.test(trimmed)) {
      const extracted = extractS3KeyFromUrl(trimmed);
      if (extracted) keySet.add(extracted);
    } else if (!trimmed.includes('://')) {
      keySet.add(trimmed.replace(/^\/+/, ''));
    }
  }
  const keys = Array.from(keySet).filter(Boolean);
  if (keys.length === 0) return 0;

  let deletedCount = 0;
  const client = getS3Client();
  const bucket = getBucketName();
  for (let i = 0; i < keys.length; i += 1000) {
    const batch = keys.slice(i, i + 1000);
    try {
      await client.send(
        new DeleteObjectsCommand({
          Bucket: bucket,
          Delete: {
            Objects: batch.map((Key) => ({ Key })),
            Quiet: true,
          },
        })
      );
      deletedCount += batch.length;
    } catch (err: any) {
      console.error('[s3] deleteManyFromS3 batch error:', err?.message || err);
    }
  }
  return deletedCount;
};
