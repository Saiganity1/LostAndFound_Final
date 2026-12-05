'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { BlobServiceClient } = require('@azure/storage-blob');

const ALLOWED_IMAGE_TYPES = new Map([
  ['image/jpeg', '.jpg'],
  ['image/png', '.png'],
  ['image/webp', '.webp'],
  ['image/gif', '.gif'],
]);

const SAFE_KEY_RE = /^[a-zA-Z0-9._-]{1,128}$/;

/**
 * Inspect file header bytes to confirm the upload is a supported raster image.
 * Prevents trusting client-supplied MIME headers or uploading active scripts.
 */
function detectImageType(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;

  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { mimeType: 'image/jpeg', ext: '.jpg' };
  }
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { mimeType: 'image/png', ext: '.png' };
  }
  const header6 = buffer.subarray(0, 6).toString('ascii');
  if (header6 === 'GIF87a' || header6 === 'GIF89a') {
    return { mimeType: 'image/gif', ext: '.gif' };
  }
  const riff = buffer.subarray(0, 4).toString('ascii');
  const webp = buffer.subarray(8, 12).toString('ascii');
  if (riff === 'RIFF' && webp === 'WEBP') {
    return { mimeType: 'image/webp', ext: '.webp' };
  }

  return null;
}

/**
 * Create a photo storage adapter backed by Azure Blob Storage when configured,
 * or local disk storage under uploadsDir as a zero-config fallback.
 */
function createBlobStore(config) {
  let containerClient = null;

  async function init() {
    if (config.blob.enabled) {
      const serviceClient = BlobServiceClient.fromConnectionString(config.blob.connectionString);
      containerClient = serviceClient.getContainerClient(config.blob.containerName);
      await containerClient.createIfNotExists();
    } else {
      await fs.promises.mkdir(config.uploadsDir, { recursive: true });
    }
  }

  async function uploadPhoto(file) {
    if (!file || !Buffer.isBuffer(file.buffer)) {
      const err = new Error('Invalid photo upload payload.');
      err.status = 400;
      throw err;
    }

    const detected = detectImageType(file.buffer);
    if (!detected || !ALLOWED_IMAGE_TYPES.has(detected.mimeType)) {
      const err = new Error('Unsupported image format. Allowed formats: JPEG, PNG, WebP, GIF.');
      err.status = 400;
      throw err;
    }

    const key = `${Date.now()}-${crypto.randomUUID()}${detected.ext}`;

    if (containerClient) {
      const blockBlobClient = containerClient.getBlockBlobClient(key);
      await blockBlobClient.uploadData(file.buffer, {
        blobHTTPHeaders: { blobContentType: detected.mimeType },
      });
    } else {
      await fs.promises.mkdir(config.uploadsDir, { recursive: true });
      await fs.promises.writeFile(path.join(config.uploadsDir, key), file.buffer);
    }

    return {
      key,
      url: `/api/media/${key}`,
      mimeType: detected.mimeType,
      size: file.buffer.length,
    };
  }

  async function getPhotoStream(key) {
    if (!SAFE_KEY_RE.test(key) || key.includes('..')) {
      return null;
    }

    const ext = path.extname(key).toLowerCase();
    const mimeMap = {
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.png': 'image/png',
      '.webp': 'image/webp',
      '.gif': 'image/gif',
    };
    const contentType = mimeMap[ext] || 'application/octet-stream';

    if (containerClient) {
      const blobClient = containerClient.getBlockBlobClient(key);
      const exists = await blobClient.exists();
      if (!exists) return null;
      const download = await blobClient.download(0);
      return {
        stream: download.readableStreamBody,
        contentType: download.contentType || contentType,
      };
    }

    const filePath = path.join(config.uploadsDir, path.basename(key));
    try {
      await fs.promises.access(filePath, fs.constants.R_OK);
      return {
        stream: fs.createReadStream(filePath),
        contentType,
      };
    } catch {
      return null;
    }
  }

  async function deletePhotoByUrl(url) {
    if (typeof url !== 'string' || !url.startsWith('/api/media/')) return;
    const key = url.slice('/api/media/'.length);
    if (!SAFE_KEY_RE.test(key) || key.includes('..')) return;

    if (containerClient) {
      const blobClient = containerClient.getBlockBlobClient(key);
      await blobClient.deleteIfExists();
    } else {
      const filePath = path.join(config.uploadsDir, path.basename(key));
      await fs.promises.unlink(filePath).catch(() => {});
    }
  }

  return {
    provider: config.blob.enabled ? 'azure-blob-storage' : 'local-disk',
    init,
    uploadPhoto,
    getPhotoStream,
    deletePhotoByUrl,
  };
}

module.exports = { createBlobStore, detectImageType };
