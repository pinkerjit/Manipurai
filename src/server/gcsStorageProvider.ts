/**
 * SAYOL AI – Google Cloud Storage Private Bucket Provider + Unified Storage Facade
 *
 * Uses @google-cloud/storage for private GCS bucket operations (private ACLs,
 * V4 signed read URLs, resumable upload URLs, lifecycle rules, coordinated delete)
 * when GCS_VOICE_BUCKET is configured. Falls back cleanly to S3 or confined private
 * vault (.sayol_private_storage/) in unconfigured local preview environments.
 */

import { Storage } from '@google-cloud/storage';
import crypto from 'crypto';
import fsp from 'fs/promises';
import path from 'path';
import {
  deletePrivateObject,
  getSigningSecret,
  isS3Configured,
  PRIVATE_VAULT_ROOT,
  readPrivateObjectToTemp,
  storePrivateObject,
} from './audioPipelineService.ts';
import { mintSignedToken } from './voiceAdapters.ts';

let cachedGcsClient: Storage | null = null;

export function isGcsConfigured(env: Record<string, string | undefined> = process.env): boolean {
  return Boolean(String(env['GCS_VOICE_BUCKET'] || '').trim());
}

export function getGcsBucketName(env: Record<string, string | undefined> = process.env): string {
  return String(env['GCS_VOICE_BUCKET'] || '').trim();
}

export function getGcsStorageStatus(env: Record<string, string | undefined> = process.env) {
  const gcsConfigured = isGcsConfigured(env);
  const s3Configured = isS3Configured(env);
  return {
    gcsConfigured,
    s3Configured,
    activeProvider: gcsConfigured ? 'gcs' : s3Configured ? 's3' : 'private_vault',
    bucketName: getGcsBucketName(env) || null,
    projectId: String(env['GOOGLE_CLOUD_PROJECT_ID'] || '').trim() || null,
    signedUrlTtlSeconds: Math.max(30, Math.min(900, Number(env['GCS_SIGNED_URL_TTL_SECONDS'] || 180))),
    lifecycleTempDays: Math.max(1, Math.min(30, Number(env['GCS_LIFECYCLE_TEMP_DAYS'] || 2))),
    vaultPathExists: Boolean(PRIVATE_VAULT_ROOT),
  };
}

function getGcsStorageClient(): Storage {
  if (!cachedGcsClient) {
    const projectId = String(process.env['GOOGLE_CLOUD_PROJECT_ID'] || '').trim() || undefined;
    const keyFilename = String(process.env['GOOGLE_APPLICATION_CREDENTIALS'] || '').trim() || undefined;
    cachedGcsClient = new Storage({
      ...(projectId ? { projectId } : {}),
      ...(keyFilename ? { keyFilename } : {}),
    });
  }
  return cachedGcsClient;
}

export async function uploadGcsPrivateObject(params: {
  objectKey: string;
  buffer: Buffer;
  contentType: string;
  metadata?: Record<string, string>;
}): Promise<{ provider: 'gcs'; bucket: string; objectKey: string; md5Hash: string }> {
  const bucketName = getGcsBucketName();
  if (!bucketName) {
    throw new Error('GCS_VOICE_BUCKET is not configured.');
  }
  const storage = getGcsStorageClient();
  const bucket = storage.bucket(bucketName);
  const file = bucket.file(params.objectKey);

  await file.save(params.buffer, {
    resumable: params.buffer.length > 5 * 1024 * 1024,
    contentType: params.contentType,
    metadata: {
      cacheControl: 'private, max-age=0, no-store',
      metadata: {
        ...(params.metadata || {}),
        sha256: crypto.createHash('sha256').update(params.buffer).digest('hex'),
      },
    },
    validation: 'crc32c',
  });

  const md5Hash = crypto.createHash('md5').update(params.buffer).digest('base64');
  return {
    provider: 'gcs',
    bucket: bucketName,
    objectKey: params.objectKey,
    md5Hash,
  };
}

export async function downloadGcsPrivateObjectToTemp(objectKey: string, tempOutPath: string): Promise<void> {
  const bucketName = getGcsBucketName();
  if (!bucketName) throw new Error('GCS_VOICE_BUCKET is not configured.');
  const storage = getGcsStorageClient();
  await fsp.mkdir(path.dirname(tempOutPath), { recursive: true, mode: 0o700 });
  await storage.bucket(bucketName).file(objectKey).download({ destination: tempOutPath });
}

export async function deleteGcsPrivateObject(objectKey: string): Promise<void> {
  const bucketName = getGcsBucketName();
  if (!bucketName) return;
  const storage = getGcsStorageClient();
  await storage.bucket(bucketName).file(objectKey).delete({ ignoreNotFound: true });
}

export async function createGcsV4SignedReadUrl(objectKey: string, ttlSeconds = 180): Promise<string> {
  const bucketName = getGcsBucketName();
  if (!bucketName) throw new Error('GCS_VOICE_BUCKET is not configured.');
  const storage = getGcsStorageClient();
  const expires = Date.now() + Math.max(30, Math.min(900, ttlSeconds)) * 1000;
  const [url] = await storage
    .bucket(bucketName)
    .file(objectKey)
    .getSignedUrl({
      version: 'v4',
      action: 'read',
      expires,
    });
  return url;
}

export async function createGcsResumableUploadSession(params: {
  objectKey: string;
  contentType: string;
}): Promise<{ uploadUrl: string; bucket: string; objectKey: string }> {
  const bucketName = getGcsBucketName();
  if (!bucketName) throw new Error('GCS_VOICE_BUCKET is not configured.');
  const storage = getGcsStorageClient();
  const [uploadUrl] = await storage
    .bucket(bucketName)
    .file(params.objectKey)
    .createResumableUpload({
      metadata: {
        contentType: params.contentType,
      },
    });
  return {
    uploadUrl,
    bucket: bucketName,
    objectKey: params.objectKey,
  };
}

export async function ensureGcsBucketLifecycleRules(tempDays = 2): Promise<{
  applied: boolean;
  reason?: string;
}> {
  if (!isGcsConfigured()) {
    return { applied: false, reason: 'GCS_VOICE_BUCKET is not configured in this environment.' };
  }
  const bucketName = getGcsBucketName();
  const storage = getGcsStorageClient();
  await storage.bucket(bucketName).setMetadata({
    lifecycle: {
      rule: [
        {
          action: { type: 'Delete' },
          condition: {
            age: Math.max(1, tempDays),
            matchesPrefix: ['temp/'],
          },
        },
        {
          action: { type: 'SetStorageClass', storageClass: 'NEARLINE' },
          condition: {
            age: 90,
            matchesPrefix: ['original/'],
          },
        },
      ],
    },
  });
  return { applied: true };
}

// ============================================================================
// UNIFIED STORAGE FACADE (GCS -> S3 -> Confined Local Vault Fallback)
// ============================================================================

export async function storeUnifiedAudioObject(params: {
  objectKey: string;
  buffer: Buffer;
  contentType: string;
  metadata?: Record<string, string>;
}): Promise<{ provider: 'gcs' | 's3' | 'private_vault'; bucket: string | null; objectKey: string }> {
  if (isGcsConfigured()) {
    const res = await uploadGcsPrivateObject(params);
    return { provider: 'gcs', bucket: res.bucket, objectKey: res.objectKey };
  }
  const res = await storePrivateObject(params.objectKey, params.buffer, params.contentType);
  return {
    provider: res.provider === 's3' ? 's3' : 'private_vault',
    bucket: res.provider === 's3' ? process.env['S3_BUCKET'] || null : null,
    objectKey: res.objectKey,
  };
}

export async function readUnifiedAudioObjectToTemp(params: {
  objectKey: string;
  storageProvider: string;
  tempOutPath: string;
}): Promise<void> {
  if (params.storageProvider === 'gcs' && isGcsConfigured()) {
    await downloadGcsPrivateObjectToTemp(params.objectKey, params.tempOutPath);
    return;
  }
  await readPrivateObjectToTemp(
    params.objectKey,
    params.storageProvider === 's3' ? 's3' : 'local_private',
    params.tempOutPath
  );
}

export async function deleteUnifiedAudioObject(objectKey: string, storageProvider: string): Promise<void> {
  if (!objectKey) return;
  if (storageProvider === 'gcs' && isGcsConfigured()) {
    await deleteGcsPrivateObject(objectKey);
    return;
  }
  await deletePrivateObject(objectKey, storageProvider === 's3' ? 's3' : 'local_private');
}

export async function createUnifiedSignedPlaybackUrl(params: {
  assetId: string;
  recordId: string | null;
  objectKey: string;
  storageProvider: string;
  ttlSeconds?: number;
}): Promise<{ signedUrl: string; expiresInSeconds: number; expiresAt: string }> {
  const ttl = Math.max(30, Math.min(900, params.ttlSeconds ?? getGcsStorageStatus().signedUrlTtlSeconds));
  const expiresAt = new Date(Date.now() + ttl * 1000).toISOString();

  if (params.storageProvider === 'gcs' && isGcsConfigured()) {
    try {
      const signedUrl = await createGcsV4SignedReadUrl(params.objectKey, ttl);
      return { signedUrl, expiresInSeconds: ttl, expiresAt };
    } catch {
      // Fallback to authenticated API proxy stream URL if IAM SignBlob isn't attached to local ADC
    }
  }

  const token = mintSignedToken(
    {
      objectKey: `v1-audio:${params.assetId}`,
      contributionId: 0,
      variantType: 'compressed_or_original',
    },
    getSigningSecret(),
    ttl
  );
  return {
    signedUrl: `/api/v1/audio/${encodeURIComponent(params.assetId)}/stream?token=${encodeURIComponent(token)}`,
    expiresInSeconds: ttl,
    expiresAt,
  };
}
