'use strict';

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');

const CONTENT_TYPES = {
  '.json': 'application/json; charset=utf-8',
  '.sig': 'text/plain; charset=utf-8',
  '.hbc': 'application/javascript',
  '.bundle': 'application/javascript',
  '.js': 'application/javascript',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

const GZIP_EXTENSIONS = new Set(['.hbc', '.bundle', '.js', '.svg']);

function listFilesRecursively(dirPath, acc = []) {
  if (!fs.existsSync(dirPath)) return acc;
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      listFilesRecursively(fullPath, acc);
    } else {
      acc.push(fullPath);
    }
  }
  return acc;
}

function getContentType(filePath) {
  return CONTENT_TYPES[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
}

function getCacheControl(relativePath) {
  if (relativePath.endsWith('manifest.json') || relativePath.endsWith('manifest.sig')) {
    return 'no-cache, no-store, must-revalidate';
  }
  return 'public, max-age=31536000, immutable';
}

function isMutableOrBundle(relativePath) {
  const normalized = relativePath.replace(/\\/g, '/');
  return (
    normalized.endsWith('manifest.json') ||
    normalized.endsWith('manifest.sig') ||
    normalized.includes('bundles/')
  );
}

/**
 * Prepare file payload for upload (optionally gzip-compressing bytecode/svg).
 * @param {string} distDir
 * @param {string} filePath
 * @returns {{
 *   relativePath: string,
 *   buffer: Buffer,
 *   contentType: string,
 *   contentEncoding: string | undefined,
 *   cacheControl: string,
 *   md5Hex: string,
 *   md5Base64: string,
 *   alwaysUpload: boolean
 * }}
 */
function prepareArtifact(distDir, filePath) {
  const relativePath = path.relative(distDir, filePath).replace(/\\/g, '/');
  const ext = path.extname(filePath).toLowerCase();
  const isManifest = relativePath.endsWith('manifest.json') || relativePath.endsWith('manifest.sig');

  let buffer = fs.readFileSync(filePath);
  let contentEncoding;

  if (!isManifest && GZIP_EXTENSIONS.has(ext)) {
    buffer = zlib.gzipSync(buffer, { level: 9 });
    contentEncoding = 'gzip';
  }

  const md5 = crypto.createHash('md5').update(buffer);
  const md5Hex = md5.digest('hex');
  const md5Base64 = Buffer.from(md5Hex, 'hex').toString('base64');

  return {
    relativePath,
    buffer,
    contentType: getContentType(filePath),
    contentEncoding,
    cacheControl: getCacheControl(relativePath),
    md5Hex,
    md5Base64,
    alwaysUpload: isMutableOrBundle(relativePath),
  };
}

/**
 * Select stale bundle keys to purge while keeping the newest N bundles.
 * @param {string[]} existingKeys
 * @param {string} bundlesPrefix
 * @param {string} activeBundleKey
 * @param {number} keepReleases
 * @returns {string[]}
 */
function findStaleBundleKeys(existingKeys, bundlesPrefix, activeBundleKey, keepReleases = 1) {
  const keepCount = Math.max(1, Number(keepReleases) || 1);
  const otherBundles = existingKeys
    .filter((key) => key.startsWith(bundlesPrefix) && key !== activeBundleKey && (key.endsWith('.hbc') || key.endsWith('.bundle')))
    .sort()
    .reverse();

  return otherBundles.slice(Math.max(0, keepCount - 1));
}

module.exports = {
  listFilesRecursively,
  getContentType,
  getCacheControl,
  prepareArtifact,
  findStaleBundleKeys,
};
