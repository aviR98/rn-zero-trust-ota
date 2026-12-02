'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execSync } = require('child_process');
const { sha256Base64Url, sha256Hex, md5Hex, signManifestPayload } = require('./crypto');

const MIME_TYPES = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.json': 'application/json',
  '.hbc': 'application/javascript',
  '.bundle': 'application/javascript',
  '.js': 'application/javascript',
};

const IGNORED_ASSET_EXTENSIONS = new Set(['.map', '.xml', '.ds_store']);

/**
 * Recursively collect valid OTA asset files, skipping source maps and Android XML descriptors
 * which can trigger native hash mismatch errors in expo-updates.
 * @param {string} dir
 * @param {string[]} [fileList]
 * @returns {string[]}
 */
function collectAssetFiles(dir, fileList = []) {
  if (!dir || !fs.existsSync(dir)) return fileList;
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectAssetFiles(fullPath, fileList);
    } else {
      const lower = entry.name.toLowerCase();
      const ext = path.extname(lower);
      if (!IGNORED_ASSET_EXTENSIONS.has(ext) && entry.name !== '.DS_Store') {
        fileList.push(fullPath);
      }
    }
  }
  return fileList;
}

function getGitCommit(appDir) {
  try {
    return execSync('git rev-parse --short HEAD', {
      cwd: appDir || process.cwd(),
      stdio: ['ignore', 'pipe', 'ignore'],
    })
      .toString()
      .trim();
  } catch {
    return 'unknown';
  }
}

function generateAutoTag(date = new Date()) {
  const day = String(date.getDate()).padStart(2, '0');
  const month = date.toLocaleString('en-US', { month: 'short' }).toUpperCase();
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${day}${month}${hours}${minutes}`;
}

/**
 * Build an Expo Updates RFC 0001 compliant manifest and sign it with RSA-SHA256.
 * @param {object} options
 * @param {string} options.channel
 * @param {string} options.platform
 * @param {string} options.runtimeVersion
 * @param {string} options.bundlePath - Compiled .hbc or .bundle file
 * @param {string|null} [options.assetsDir]
 * @param {boolean} [options.includeAssets=true]
 * @param {string} options.distDir
 * @param {string} options.baseRemoteUrl - Full base URL including destination prefix (no trailing slash)
 * @param {boolean} [options.critical=false]
 * @param {string} [options.title]
 * @param {string} [options.message]
 * @param {string} [options.updateTag]
 * @param {string} [options.appDir]
 * @param {string} [options.privateKeyPem]
 * @param {string} [options.privateKeyPath]
 * @param {string} [options.keyId='main']
 */
function buildAndSignManifest(options) {
  const {
    channel = 'development',
    platform = 'android',
    runtimeVersion,
    bundlePath,
    assetsDir = null,
    includeAssets = true,
    distDir,
    baseRemoteUrl,
    critical = false,
    title,
    message,
    updateTag = generateAutoTag(),
    appDir,
    privateKeyPem: providedPem,
    privateKeyPath,
    keyId = 'main',
  } = options;

  if (!runtimeVersion) {
    throw new Error('Missing runtimeVersion for manifest generation.');
  }
  if (!bundlePath || !fs.existsSync(bundlePath)) {
    throw new Error(`Bundle file not found at: ${bundlePath}`);
  }
  if (!baseRemoteUrl) {
    throw new Error('Missing baseRemoteUrl for manifest asset URLs.');
  }

  let privateKeyPem = providedPem;
  if (!privateKeyPem) {
    if (!privateKeyPath || !fs.existsSync(privateKeyPath)) {
      throw new Error(
        `RSA private key missing at: ${privateKeyPath || '(unspecified)'}. Run 'rn-zero-trust-ota keygen' or set OTA_RSA_PRIVATE_KEY.`
      );
    }
    privateKeyPem = fs.readFileSync(privateKeyPath, 'utf-8');
  }

  const normalizedBaseUrl = baseRemoteUrl.replace(/\/+$/, '');
  const bundleExt = path.extname(bundlePath) || '.hbc';
  const bundleHash = sha256Base64Url(bundlePath);
  const bundleShaHex = sha256Hex(bundlePath);
  const timestamp = Date.now();
  const safeTag = String(updateTag).replace(/[^a-zA-Z0-9._-]/g, '-');
  const bundleFilename = `bundle_${platform}_${runtimeVersion}_${timestamp}_${safeTag}${bundleExt}`;
  const finalBundlePath = path.join(path.dirname(bundlePath), bundleFilename);

  if (path.resolve(bundlePath) !== path.resolve(finalBundlePath)) {
    fs.renameSync(bundlePath, finalBundlePath);
  }

  const launchAsset = {
    key: `bundle_${platform}_${runtimeVersion}_${timestamp}_${safeTag}`,
    contentType: 'application/javascript',
    fileExtension: bundleExt,
    url: `${normalizedBaseUrl}/bundles/${bundleFilename}`,
    hash: bundleHash,
  };

  const rawAssets = includeAssets && assetsDir && fs.existsSync(assetsDir) ? collectAssetFiles(assetsDir) : [];
  const seenKeys = new Set();
  const assets = [];

  for (const assetPath of rawAssets) {
    const ext = path.extname(assetPath).toLowerCase();
    const relPath = path.relative(assetsDir, assetPath).replace(/\\/g, '/');
    const hash = sha256Base64Url(assetPath);
    const key = md5Hex(assetPath);
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';

    if (!seenKeys.has(key)) {
      seenKeys.add(key);
      assets.push({
        key,
        contentType,
        fileExtension: ext,
        url: `${normalizedBaseUrl}/assets/${relPath}`,
        hash,
      });
    }
  }

  const updateId = crypto.randomUUID();
  const gitCommit = getGitCommit(appDir);
  const createdAt = new Date().toISOString();

  const manifest = {
    id: updateId,
    createdAt,
    runtimeVersion: String(runtimeVersion),
    launchAsset,
    assets,
    metadata: {
      channel,
      platform,
      updateTag: safeTag,
      gitCommit,
      signedAt: createdAt,
      engine: bundleExt === '.hbc' ? 'hermes' : 'jsc',
    },
    extra: {
      critical: Boolean(critical),
      updateTag: safeTag,
      title: title || (critical ? 'Critical Update Required' : 'Update Ready'),
      message:
        message ||
        (critical
          ? 'A required security or stability update is ready. Please restart the app to apply.'
          : 'A new update has been downloaded and will be applied on next launch.'),
    },
  };

  const manifestJson = JSON.stringify(manifest, null, 2);
  const { headerValue } = signManifestPayload(manifestJson, privateKeyPem, keyId);

  fs.mkdirSync(distDir, { recursive: true });
  const manifestPath = path.join(distDir, 'manifest.json');
  const signaturePath = path.join(distDir, 'manifest.sig');

  fs.writeFileSync(manifestPath, manifestJson, 'utf-8');
  fs.writeFileSync(signaturePath, headerValue, 'utf-8');

  return {
    manifest,
    manifestPath,
    signaturePath,
    signatureHeader: headerValue,
    bundlePath: finalBundlePath,
    bundleFilename,
    bundleShaHex,
  };
}

module.exports = {
  MIME_TYPES,
  collectAssetFiles,
  generateAutoTag,
  buildAndSignManifest,
};
