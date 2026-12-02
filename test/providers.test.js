'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { signS3Request, parseListObjectsXml } = require('../src/providers/s3-r2');
const { findStaleBundleKeys, prepareArtifact } = require('../src/providers/common');
const { exportToLocal } = require('../src/providers/local');

test('signS3Request produces valid AWS4-HMAC-SHA256 Authorization header', () => {
  const signed = signS3Request({
    method: 'PUT',
    endpoint: 'https://account123.r2.cloudflarestorage.com',
    bucket: 'my-ota-bucket',
    key: 'ota-updates/production/android/1.0.0/manifest.json',
    body: Buffer.from('{"ok":true}'),
    region: 'auto',
    accessKeyId: 'AKIAEXAMPLE',
    secretAccessKey: 'SECRETKEYEXAMPLE',
    now: new Date('2026-01-01T00:00:00.000Z'),
  });

  assert.equal(
    signed.url,
    'https://account123.r2.cloudflarestorage.com/my-ota-bucket/ota-updates/production/android/1.0.0/manifest.json'
  );
  assert.ok(signed.headers.authorization.startsWith('AWS4-HMAC-SHA256 Credential=AKIAEXAMPLE/20260101/auto/s3/aws4_request'));
  assert.equal(signed.headers['x-amz-date'], '20260101T000000Z');
});

test('parseListObjectsXml extracts keys, ETags, and pagination token', () => {
  const xml = `
    <ListBucketResult>
      <IsTruncated>true</IsTruncated>
      <NextContinuationToken>tok123</NextContinuationToken>
      <Contents><Key>ota/a.png</Key><ETag>&quot;abc123&quot;</ETag></Contents>
      <Contents><Key>ota/b.hbc</Key><ETag>"def456"</ETag></Contents>
    </ListBucketResult>
  `;
  const parsed = parseListObjectsXml(xml);
  assert.equal(parsed.isTruncated, true);
  assert.equal(parsed.nextToken, 'tok123');
  assert.deepEqual(parsed.items, [
    { key: 'ota/a.png', etag: 'abc123' },
    { key: 'ota/b.hbc', etag: 'def456' },
  ]);
});

test('findStaleBundleKeys retains keepReleases newest bundles and removes older ones', () => {
  const keys = [
    'p/bundles/bundle_android_1.0.0_100.hbc',
    'p/bundles/bundle_android_1.0.0_200.hbc',
    'p/bundles/bundle_android_1.0.0_300.hbc',
    'p/assets/logo.png',
  ];

  assert.deepEqual(
    findStaleBundleKeys(keys, 'p/bundles/', 'p/bundles/bundle_android_1.0.0_300.hbc', 1),
    ['p/bundles/bundle_android_1.0.0_200.hbc', 'p/bundles/bundle_android_1.0.0_100.hbc']
  );

  assert.deepEqual(
    findStaleBundleKeys(keys, 'p/bundles/', 'p/bundles/bundle_android_1.0.0_300.hbc', 2),
    ['p/bundles/bundle_android_1.0.0_100.hbc']
  );
});

test('prepareArtifact gzips .hbc files and exportToLocal generates _headers with expo-signature', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ota-local-'));
  try {
    const distDir = path.join(tmpDir, 'dist');
    const outDir = path.join(tmpDir, 'public');
    fs.mkdirSync(path.join(distDir, 'bundles'), { recursive: true });
    fs.writeFileSync(path.join(distDir, 'bundles', 'app.hbc'), Buffer.from('a'.repeat(500)));
    fs.writeFileSync(path.join(distDir, 'manifest.json'), '{"id":"1"}');
    fs.writeFileSync(path.join(distDir, 'manifest.sig'), 'sig="abc==", keyid="main"');

    const prepared = prepareArtifact(distDir, path.join(distDir, 'bundles', 'app.hbc'));
    assert.equal(prepared.contentEncoding, 'gzip');
    assert.ok(prepared.buffer.length < 500);

    const result = await exportToLocal({
      distDir,
      destinationPrefix: 'ota-updates/production/android/1.0.0',
      config: { local: { outDir } },
    });

    assert.equal(result.uploadedCount, 3);
    const headersFile = fs.readFileSync(path.join(outDir, '_headers'), 'utf-8');
    assert.ok(headersFile.includes('/ota-updates/production/android/1.0.0/manifest.json'));
    assert.ok(headersFile.includes('expo-signature: sig="abc==", keyid="main"'));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
