'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { generateOtaKeys, verifyManifestSignature } = require('../src/core/crypto');
const { buildAndSignManifest, collectAssetFiles } = require('../src/core/manifest');

test('buildAndSignManifest creates RFC 0001 manifest, filters xml/map assets, and signs validly', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ota-manifest-'));
  try {
    const certsDir = path.join(tmpDir, 'certs');
    const keys = generateOtaKeys({ outDir: certsDir });

    const distDir = path.join(tmpDir, 'dist');
    const bundlesDir = path.join(distDir, 'bundles');
    const assetsDir = path.join(distDir, 'assets');
    fs.mkdirSync(bundlesDir, { recursive: true });
    fs.mkdirSync(assetsDir, { recursive: true });

    const bundlePath = path.join(bundlesDir, 'index.android.hbc');
    fs.writeFileSync(bundlePath, Buffer.from('hermes-bytecode-mock'));

    fs.writeFileSync(path.join(assetsDir, 'logo.png'), Buffer.from('png-data'));
    fs.writeFileSync(path.join(assetsDir, 'keep.xml'), Buffer.from('<xml/>'));
    fs.writeFileSync(path.join(assetsDir, 'bundle.map'), Buffer.from('{}'));

    const collected = collectAssetFiles(assetsDir);
    assert.equal(collected.length, 1);
    assert.ok(collected[0].endsWith('logo.png'));

    const result = buildAndSignManifest({
      channel: 'production',
      platform: 'android',
      runtimeVersion: '2.1.0',
      bundlePath,
      assetsDir,
      distDir,
      baseRemoteUrl: 'https://ota.example.com/ota-updates/production/android/2.1.0',
      critical: true,
      updateTag: 'TEST_01',
      privateKeyPath: keys.privateKeyPath,
    });

    assert.equal(result.manifest.runtimeVersion, '2.1.0');
    assert.equal(result.manifest.extra.critical, true);
    assert.equal(result.manifest.extra.updateTag, 'TEST_01');
    assert.equal(result.manifest.assets.length, 1);
    assert.equal(result.manifest.assets[0].contentType, 'image/png');
    assert.ok(result.manifest.launchAsset.url.startsWith('https://ota.example.com/ota-updates/production/android/2.1.0/bundles/'));
    assert.equal(fs.existsSync(result.manifestPath), true);
    assert.equal(fs.existsSync(result.signaturePath), true);

    const certPem = fs.readFileSync(keys.certificatePath, 'utf-8');
    const manifestJson = fs.readFileSync(result.manifestPath, 'utf-8');
    const sigHeader = fs.readFileSync(result.signaturePath, 'utf-8');
    assert.equal(verifyManifestSignature(manifestJson, sigHeader, certPem), true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
