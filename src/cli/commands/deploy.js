'use strict';

const fs = require('fs');
const path = require('path');
const { loadOtaConfig } = require('../config');
const { bundleAndCompile } = require('../../core/bundler');
const { buildAndSignManifest, generateAutoTag } = require('../../core/manifest');
const { publishArtifacts } = require('../../providers');
const ui = require('../ui');

async function deploySinglePlatform({ platform, flags, config }) {
  const startMs = Date.now();
  const channel = flags.channel || config.defaultChannel || 'production';
  const runtimeVersion = String(flags.runtime || config.runtimeVersion || '1.0.0');
  const critical = Boolean(flags.critical);
  const updateTag = flags.tag || generateAutoTag();
  const dryRun = Boolean(flags['dry-run']);
  const provider = (flags.provider || config.provider || 'r2').toLowerCase();
  const hermes = flags['no-hermes'] ? false : config.hermes;

  const destinationPrefix = `${config.pathPrefix}/${channel}/${platform}/${runtimeVersion}`.replace(/^\/+/, '');
  const distDir = path.join(config.cwd, 'build', 'ota', channel, platform, runtimeVersion);

  fs.rmSync(distDir, { recursive: true, force: true });
  fs.mkdirSync(distDir, { recursive: true });

  const publicUrl = (flags['public-url'] || config.publicUrl || (provider === 'local' ? 'http://localhost:8080' : '')).replace(
    /\/+$/,
    ''
  );
  if (!publicUrl) {
    throw new Error(
      'Missing public base URL. Set OTA_PUBLIC_URL in .env.ota, `publicUrl` in ota.config.json, or pass --public-url.'
    );
  }

  ui.banner(
    'Zero-Trust OTA Deployment',
    `Channel: ${channel} • Platform: ${platform} • Runtime: ${runtimeVersion} • Tag: ${updateTag}`
  );

  // Stage 1 & 2: Bundle + Hermes
  ui.step(1, dryRun ? 2 : 3, 'Bundling JavaScript & Compiling Bytecode');
  const bundled = bundleAndCompile({
    appDir: config.appDir,
    framework: config.detected.framework,
    platform,
    entryFile: flags.entry || config.entryFile,
    distDir,
    hermes,
    prebuiltBundlePath: flags['bundle-path'] || null,
  });

  const bundleSizeKb = (fs.statSync(bundled.bundlePath).size / 1024).toFixed(1);
  ui.success(`Bundle ready (${bundleSizeKb} KB, engine: ${bundled.usedHermes ? 'Hermes HBC' : 'JS'})`);
  console.log('');

  // Stage 3: RFC 0001 Manifest & RSA-SHA256 Signing
  ui.step(2, dryRun ? 2 : 3, 'Generating & Signing RFC 0001 Manifest (RSA-2048)');
  const baseRemoteUrl = `${publicUrl}/${destinationPrefix}`;
  const signed = buildAndSignManifest({
    channel,
    platform,
    runtimeVersion,
    bundlePath: bundled.bundlePath,
    assetsDir: bundled.assetsDir,
    includeAssets: config.includeAssets,
    distDir,
    baseRemoteUrl,
    critical,
    title: flags.title,
    message: flags.message,
    updateTag,
    appDir: config.appDir,
    privateKeyPem: process.env.OTA_RSA_PRIVATE_KEY ? process.env.OTA_RSA_PRIVATE_KEY.replace(/\\n/g, '\n') : undefined,
    privateKeyPath: flags['private-key'] ? path.resolve(flags['private-key']) : config.privateKeyPath,
    keyId: config.keyId,
  });

  ui.info('Update UUID', signed.manifest.id);
  ui.info('Git Commit', signed.manifest.metadata.gitCommit);
  ui.info('Assets Count', `${signed.manifest.assets.length} asset(s)`);
  ui.info('Urgency', critical ? 'CRITICAL (Forced restart prompt)' : 'SILENT (Background apply)');
  ui.success('Manifest signed & verified');
  console.log('');

  if (dryRun) {
    ui.warn(`Dry run complete. Artifacts written to ${distDir} (skipped upload).`);
    return { manifest: signed.manifest, distDir, dryRun: true };
  }

  // Stage 4: Delta Cloud Sync
  ui.step(3, 3, `Publishing via "${provider}" Delta Engine`);
  const uploadResult = await publishArtifacts({
    provider,
    distDir,
    destinationPrefix,
    config,
    keepReleases: flags['keep-releases'] || config.keepReleases,
  });

  const elapsedSec = ((Date.now() - startMs) / 1000).toFixed(1);
  const uploadedMb = (uploadResult.uploadedBytes / (1024 * 1024)).toFixed(2);
  const cachePct =
    uploadResult.totalFiles > 0 ? Math.round((uploadResult.skippedCount / uploadResult.totalFiles) * 100) : 0;

  console.log('');
  ui.success(`OTA release live in ${elapsedSec}s`);
  ui.info('Transfer', `${uploadResult.uploadedCount} uploaded (${uploadedMb} MB), ${uploadResult.skippedCount} cached (${cachePct}% saved)`);
  ui.info('GC Purged', `${uploadResult.purgedCount} stale bundle(s) removed`);
  ui.info('Manifest URL', `${baseRemoteUrl}/manifest.json`);
  ui.info('Signature URL', `${baseRemoteUrl}/manifest.sig`);
  console.log('');

  return {
    manifest: signed.manifest,
    distDir,
    uploadResult,
    manifestUrl: `${baseRemoteUrl}/manifest.json`,
  };
}

async function runDeploy(flags = {}) {
  const cwd = flags['app-dir'] ? path.resolve(flags['app-dir']) : process.cwd();
  const config = loadOtaConfig(cwd);
  if (flags['app-dir']) {
    config.appDir = path.resolve(flags['app-dir']);
  }

  const platformArg = (flags.platform || 'android').toLowerCase();
  const platforms = platformArg === 'both' ? ['android', 'ios'] : [platformArg];

  const results = [];
  for (const platform of platforms) {
    if (platform !== 'android' && platform !== 'ios') {
      throw new Error(`Invalid platform "${platform}". Use android, ios, or both.`);
    }
    results.push(await deploySinglePlatform({ platform, flags, config }));
  }
  return results;
}

module.exports = { runDeploy, deploySinglePlatform };
