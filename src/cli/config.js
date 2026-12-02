'use strict';

const fs = require('fs');
const path = require('path');

/**
 * Load `.env.ota` or `.env` from root directories without throwing if absent.
 * @param {string[]} searchDirs
 */
function loadEnvFiles(searchDirs) {
  let dotenv;
  try {
    dotenv = require('dotenv');
  } catch {
    return;
  }

  for (const dir of searchDirs) {
    if (!dir) continue;
    for (const filename of ['.env.ota', '.env']) {
      const candidate = path.join(dir, filename);
      if (fs.existsSync(candidate)) {
        dotenv.config({ path: candidate, override: false });
      }
    }
  }
}

/**
 * Detect whether a directory is an Expo project, Bare React Native project, or standalone deployer.
 * @param {string} appDir
 * @returns {{
 *   framework: 'expo' | 'react-native' | 'unknown',
 *   hasExpoUpdates: boolean,
 *   hasExpoRouter: boolean,
 *   appName: string,
 *   version: string,
 *   runtimeVersion: string | null,
 *   entryFile: string,
 *   hasHermes: boolean
 * }}
 */
function detectMobileProject(appDir) {
  const pkgPath = path.join(appDir, 'package.json');
  const appJsonPath = path.join(appDir, 'app.json');

  let pkg = {};
  if (fs.existsSync(pkgPath)) {
    try {
      pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8'));
    } catch {
      pkg = {};
    }
  }

  let appJson = {};
  if (fs.existsSync(appJsonPath)) {
    try {
      appJson = JSON.parse(fs.readFileSync(appJsonPath, 'utf-8'));
    } catch {
      appJson = {};
    }
  }

  const allDeps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
  const isExpo = Boolean(allDeps.expo || appJson.expo || fs.existsSync(path.join(appDir, 'app.config.js')) || fs.existsSync(path.join(appDir, 'app.config.ts')));
  const isRN = Boolean(allDeps['react-native'] || fs.existsSync(path.join(appDir, 'android')) || fs.existsSync(path.join(appDir, 'ios')));
  const framework = isExpo ? 'expo' : isRN ? 'react-native' : 'unknown';

  const hasExpoUpdates = Boolean(allDeps['expo-updates']);
  const hasExpoRouter = Boolean(allDeps['expo-router'] || pkg.main === 'expo-router/entry');

  let runtimeVersion = null;
  if (appJson.expo && typeof appJson.expo.runtimeVersion === 'string') {
    runtimeVersion = appJson.expo.runtimeVersion;
  } else if (typeof pkg.version === 'string') {
    runtimeVersion = pkg.version;
  }

  const entryCandidates = [
    pkg.main && fs.existsSync(path.join(appDir, pkg.main)) ? pkg.main : null,
    hasExpoRouter && fs.existsSync(path.join(appDir, 'node_modules/expo-router/entry.js')) ? 'node_modules/expo-router/entry.js' : null,
    isExpo && fs.existsSync(path.join(appDir, 'node_modules/expo/AppEntry.js')) ? 'node_modules/expo/AppEntry.js' : null,
    'index.js',
    'index.tsx',
    'index.ts',
    'src/index.js',
    'src/index.tsx',
  ].filter(Boolean);

  let entryFile = 'index.js';
  for (const rel of entryCandidates) {
    if (fs.existsSync(path.join(appDir, rel))) {
      entryFile = rel;
      break;
    }
  }

  const appName = (appJson.expo && appJson.expo.name) || appJson.name || pkg.name || path.basename(appDir);

  return {
    framework,
    hasExpoUpdates,
    hasExpoRouter,
    appName,
    version: pkg.version || '1.0.0',
    runtimeVersion,
    entryFile,
    hasHermes: true,
  };
}

/**
 * Load `ota.config.json` (or `package.json` -> `"ota"`) and merge environment variables.
 * @param {string} cwd
 * @returns {object}
 */
function loadOtaConfig(cwd = process.cwd()) {
  const resolvedCwd = path.resolve(cwd);
  loadEnvFiles([resolvedCwd]);

  let fileConfig = {};
  const configPath = path.join(resolvedCwd, 'ota.config.json');
  if (fs.existsSync(configPath)) {
    fileConfig = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
  } else {
    const pkgPath = path.join(resolvedCwd, 'package.json');
    if (fs.existsSync(pkgPath)) {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8'));
      if (pkg.ota && typeof pkg.ota === 'object') {
        fileConfig = pkg.ota;
      }
    }
  }

  const appDir = path.resolve(resolvedCwd, fileConfig.appDir || '.');
  if (appDir !== resolvedCwd) {
    loadEnvFiles([appDir]);
  }

  const detected = detectMobileProject(appDir);
  const provider = (process.env.OTA_PROVIDER || fileConfig.provider || 'r2').toLowerCase();

  const publicUrl =
    process.env.OTA_PUBLIC_URL ||
    fileConfig.publicUrl ||
    (process.env.STORAGE_BASE_URL && process.env.OTA_CONTAINER_NAME
      ? `${process.env.STORAGE_BASE_URL.replace(/\/+$/, '')}/${process.env.OTA_CONTAINER_NAME}`
      : '');

  return {
    cwd: resolvedCwd,
    configPath: fs.existsSync(configPath) ? configPath : null,
    appDir,
    detected,
    provider,
    publicUrl: publicUrl.replace(/\/+$/, ''),
    pathPrefix: fileConfig.pathPrefix || 'ota-updates',
    defaultChannel: fileConfig.defaultChannel || 'production',
    runtimeVersion: fileConfig.runtimeVersion || detected.runtimeVersion || '1.0.0',
    entryFile: fileConfig.entryFile || detected.entryFile,
    hermes: fileConfig.hermes !== undefined ? Boolean(fileConfig.hermes) : true,
    includeAssets: fileConfig.includeAssets !== undefined ? Boolean(fileConfig.includeAssets) : true,
    keepReleases: Number.isFinite(fileConfig.keepReleases) ? fileConfig.keepReleases : 1,
    privateKeyPath: path.resolve(
      resolvedCwd,
      process.env.OTA_PRIVATE_KEY_PATH || fileConfig.privateKeyPath || './certs/private-key.pem'
    ),
    certificatePath: path.resolve(
      resolvedCwd,
      fileConfig.certificatePath || './certs/certificate.pem'
    ),
    keyId: fileConfig.keyId || 'main',
    s3: {
      bucket: process.env.OTA_S3_BUCKET || (fileConfig.s3 && fileConfig.s3.bucket) || '',
      endpoint: process.env.OTA_S3_ENDPOINT || (fileConfig.s3 && fileConfig.s3.endpoint) || '',
      region: process.env.OTA_S3_REGION || (fileConfig.s3 && fileConfig.s3.region) || 'auto',
      accessKeyId: process.env.OTA_S3_ACCESS_KEY_ID || process.env.AWS_ACCESS_KEY_ID || '',
      secretAccessKey: process.env.OTA_S3_SECRET_ACCESS_KEY || process.env.AWS_SECRET_ACCESS_KEY || '',
    },
    azure: {
      accountName: process.env.AZURE_STORAGE_ACCOUNT || (fileConfig.azure && fileConfig.azure.accountName) || '',
      accountKey: process.env.AZURE_STORAGE_KEY || '',
      containerName: process.env.OTA_CONTAINER_NAME || (fileConfig.azure && fileConfig.azure.containerName) || '',
    },
    local: {
      outDir: path.resolve(resolvedCwd, (fileConfig.local && fileConfig.local.outDir) || './ota-dist'),
    },
  };
}

module.exports = {
  loadEnvFiles,
  detectMobileProject,
  loadOtaConfig,
};
