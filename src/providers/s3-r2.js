'use strict';

const path = require('path');
const crypto = require('crypto');
const { URL } = require('url');
const { listFilesRecursively, prepareArtifact, findStaleBundleKeys } = require('./common');
const ui = require('../cli/ui');

function hmacSha256(key, data) {
  return crypto.createHmac('sha256', key).update(data, 'utf-8').digest();
}

function sha256HexBuffer(data) {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function encodeRfc3986(str) {
  return encodeURIComponent(str).replace(/[!'()*]/g, (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`);
}

function canonicalizePath(pathname) {
  return pathname
    .split('/')
    .map((seg) => encodeRfc3986(seg))
    .join('/');
}

/**
 * Create an AWS Signature Version 4 signed request descriptor for S3-compatible APIs (Cloudflare R2, AWS S3, MinIO, B2).
 */
function signS3Request({
  method,
  endpoint,
  bucket,
  key = '',
  query = {},
  headers = {},
  body = Buffer.alloc(0),
  region = 'auto',
  accessKeyId,
  secretAccessKey,
  now = new Date(),
}) {
  const baseUrl = new URL(endpoint);
  const cleanKey = key.replace(/^\/+/, '');
  const fullPath = cleanKey ? `/${bucket}/${cleanKey}` : `/${bucket}`;
  const canonicalUri = canonicalizePath(fullPath);

  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const payloadHash = sha256HexBuffer(body);

  const sortedQueryKeys = Object.keys(query).sort();
  const canonicalQuery = sortedQueryKeys
    .map((k) => `${encodeRfc3986(k)}=${encodeRfc3986(String(query[k]))}`)
    .join('&');

  const requestHeaders = {
    host: baseUrl.host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
  };

  for (const [k, v] of Object.entries(headers)) {
    if (v !== undefined && v !== null) {
      requestHeaders[k.toLowerCase()] = String(v).trim();
    }
  }

  const signedHeaderNames = Object.keys(requestHeaders).sort();
  const canonicalHeaders = signedHeaderNames.map((k) => `${k}:${requestHeaders[k]}\n`).join('');
  const signedHeaders = signedHeaderNames.join(';');

  const canonicalRequest = [
    method.toUpperCase(),
    canonicalUri,
    canonicalQuery,
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n');

  const credentialScope = `${dateStamp}/${region}/s3/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256HexBuffer(Buffer.from(canonicalRequest, 'utf-8')),
  ].join('\n');

  const kDate = hmacSha256(`AWS4${secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, region);
  const kService = hmacSha256(kRegion, 's3');
  const kSigning = hmacSha256(kService, 'aws4_request');
  const signature = crypto.createHmac('sha256', kSigning).update(stringToSign, 'utf-8').digest('hex');

  requestHeaders.authorization =
    `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${credentialScope}, ` +
    `SignedHeaders=${signedHeaders}, Signature=${signature}`;

  const url = `${baseUrl.origin}${canonicalUri}${canonicalQuery ? `?${canonicalQuery}` : ''}`;
  return { url, headers: requestHeaders };
}

function parseListObjectsXml(xmlText) {
  const items = [];
  const contentsRegex = /<Contents>([\s\S]*?)<\/Contents>/g;
  let match;
  while ((match = contentsRegex.exec(xmlText)) !== null) {
    const block = match[1];
    const keyMatch = block.match(/<Key>([\s\S]*?)<\/Key>/);
    const etagMatch = block.match(/<ETag>([\s\S]*?)<\/ETag>/);
    if (keyMatch) {
      const etag = etagMatch ? etagMatch[1].replace(/&quot;|"/g, '').trim() : '';
      items.push({ key: keyMatch[1], etag });
    }
  }
  const truncatedMatch = xmlText.match(/<IsTruncated>(true|false)<\/IsTruncated>/);
  const tokenMatch = xmlText.match(/<NextContinuationToken>([\s\S]*?)<\/NextContinuationToken>/);
  return {
    items,
    isTruncated: truncatedMatch ? truncatedMatch[1] === 'true' : false,
    nextToken: tokenMatch ? tokenMatch[1] : null,
  };
}

async function listExistingObjects(s3Config, prefix) {
  const existing = new Map();
  let continuationToken = null;

  do {
    const query = { 'list-type': '2', prefix };
    if (continuationToken) {
      query['continuation-token'] = continuationToken;
    }
    const req = signS3Request({
      method: 'GET',
      endpoint: s3Config.endpoint,
      bucket: s3Config.bucket,
      query,
      region: s3Config.region,
      accessKeyId: s3Config.accessKeyId,
      secretAccessKey: s3Config.secretAccessKey,
    });

    const res = await fetch(req.url, { method: 'GET', headers: req.headers });
    if (!res.ok) {
      return existing;
    }
    const xml = await res.text();
    const parsed = parseListObjectsXml(xml);
    for (const item of parsed.items) {
      existing.set(item.key, item.etag);
    }
    continuationToken = parsed.isTruncated ? parsed.nextToken : null;
  } while (continuationToken);

  return existing;
}

async function uploadToS3OrR2({ distDir, destinationPrefix, config, keepReleases = 1 }) {
  const s3 = { ...config.s3 };
  if (!s3.bucket || !s3.accessKeyId || !s3.secretAccessKey) {
    throw new Error(
      'Missing S3/R2 credentials. Set OTA_S3_BUCKET, OTA_S3_ACCESS_KEY_ID, and OTA_S3_SECRET_ACCESS_KEY (plus OTA_S3_ENDPOINT for Cloudflare R2).'
    );
  }
  if (!s3.endpoint) {
    s3.endpoint = `https://s3.${s3.region || 'us-east-1'}.amazonaws.com`;
  }

  const allFiles = listFilesRecursively(distDir);
  if (allFiles.length === 0) {
    throw new Error(`No files found to upload in: ${distDir}`);
  }

  ui.info('Target Bucket', `s3://${s3.bucket}/${destinationPrefix}`);
  ui.info('Artifacts', `${allFiles.length} file(s)`);

  const existingMap = await listExistingObjects(s3, destinationPrefix);
  let uploadedCount = 0;
  let skippedCount = 0;
  let processedCount = 0;
  let uploadedBytes = 0;
  const CONCURRENCY = 25;

  ui.renderProgressBar(0, allFiles.length, 0, 0);

  for (let i = 0; i < allFiles.length; i += CONCURRENCY) {
    const batch = allFiles.slice(i, i + CONCURRENCY);
    await Promise.all(
      batch.map(async (filePath) => {
        const artifact = prepareArtifact(distDir, filePath);
        const objectKey = `${destinationPrefix}/${artifact.relativePath}`;

        const remoteEtag = existingMap.get(objectKey);
        if (!artifact.alwaysUpload && remoteEtag && remoteEtag === artifact.md5Hex) {
          skippedCount++;
          processedCount++;
          ui.renderProgressBar(processedCount, allFiles.length, uploadedCount, skippedCount);
          return;
        }

        const headers = {
          'content-type': artifact.contentType,
          'cache-control': artifact.cacheControl,
          'content-md5': artifact.md5Base64,
        };
        if (artifact.contentEncoding) {
          headers['content-encoding'] = artifact.contentEncoding;
        }

        const req = signS3Request({
          method: 'PUT',
          endpoint: s3.endpoint,
          bucket: s3.bucket,
          key: objectKey,
          headers,
          body: artifact.buffer,
          region: s3.region,
          accessKeyId: s3.accessKeyId,
          secretAccessKey: s3.secretAccessKey,
        });

        const res = await fetch(req.url, {
          method: 'PUT',
          headers: req.headers,
          body: artifact.buffer,
        });

        if (!res.ok) {
          const text = await res.text();
          throw new Error(`S3/R2 upload failed for ${objectKey} (${res.status}): ${text}`);
        }

        uploadedCount++;
        processedCount++;
        uploadedBytes += artifact.buffer.length;
        ui.renderProgressBar(processedCount, allFiles.length, uploadedCount, skippedCount);
      })
    );
  }

  if (process.stdout.isTTY) process.stdout.write('\n');

  const bundlesPrefix = `${destinationPrefix}/bundles/`;
  const newBundleFile = allFiles.find((f) => f.endsWith('.hbc') || f.endsWith('.bundle'));
  let purged = 0;

  if (newBundleFile) {
    const activeBundleKey = `${bundlesPrefix}${path.basename(newBundleFile)}`;
    const staleKeys = findStaleBundleKeys(Array.from(existingMap.keys()), bundlesPrefix, activeBundleKey, keepReleases);

    await Promise.all(
      staleKeys.map(async (staleKey) => {
        const req = signS3Request({
          method: 'DELETE',
          endpoint: s3.endpoint,
          bucket: s3.bucket,
          key: staleKey,
          region: s3.region,
          accessKeyId: s3.accessKeyId,
          secretAccessKey: s3.secretAccessKey,
        });
        const res = await fetch(req.url, { method: 'DELETE', headers: req.headers });
        if (res.ok || res.status === 204) purged++;
      })
    );
  }

  return {
    uploadedCount,
    skippedCount,
    uploadedBytes,
    purgedCount: purged,
    totalFiles: allFiles.length,
  };
}

module.exports = {
  signS3Request,
  parseListObjectsXml,
  uploadToS3OrR2,
};
