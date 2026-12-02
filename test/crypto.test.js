'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  sha256Base64Url,
  md5Hex,
  signManifestPayload,
  parseSignatureHeader,
  verifyManifestSignature,
  generateOtaKeys,
} = require('../src/core/crypto');

test('generateOtaKeys creates RSA-2048 keypair and X.509 certificate that verify signatures', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ota-crypto-'));
  try {
    const res = generateOtaKeys({ outDir: tmpDir, commonName: 'Test App OTA' });
    assert.equal(res.created, true);
    assert.equal(fs.existsSync(res.privateKeyPath), true);
    assert.equal(fs.existsSync(res.publicKeyPath), true);
    assert.equal(fs.existsSync(res.certificatePath), true);

    // Calling again without force does not overwrite
    const second = generateOtaKeys({ outDir: tmpDir });
    assert.equal(second.created, false);

    const privPem = fs.readFileSync(res.privateKeyPath, 'utf-8');
    const certPem = fs.readFileSync(res.certificatePath, 'utf-8');
    const payload = JSON.stringify({ id: 'abc', runtimeVersion: '1.0.0' });

    const { headerValue } = signManifestPayload(payload, privPem, 'main');
    const parsed = parseSignatureHeader(headerValue);
    assert.ok(parsed);
    assert.equal(parsed.keyid, 'main');

    assert.equal(verifyManifestSignature(payload, headerValue, certPem), true);
    assert.equal(verifyManifestSignature('{"tampered":true}', headerValue, certPem), false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

const crypto = require('node:crypto');

test('hash helpers produce deterministic SHA-256 base64url and MD5 hex', () => {
  const buf = Buffer.from('hello-ota');
  const expectedSha = crypto.createHash('sha256').update(buf).digest('base64url');
  const expectedMd5 = crypto.createHash('md5').update(buf).digest('hex');
  assert.equal(sha256Base64Url(buf), expectedSha);
  assert.equal(md5Hex(buf), expectedMd5);
});
