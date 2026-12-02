'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

/**
 * Compute base64url-encoded SHA-256 digest of a file or Buffer.
 * Used for Expo Updates RFC 0001 asset integrity verification.
 * @param {string|Buffer} input
 * @returns {string}
 */
function sha256Base64Url(input) {
  const buf = Buffer.isBuffer(input) ? input : fs.readFileSync(input);
  return crypto.createHash('sha256').update(buf).digest('base64url');
}

/**
 * Compute hex-encoded SHA-256 digest of a file or Buffer.
 * @param {string|Buffer} input
 * @returns {string}
 */
function sha256Hex(input) {
  const buf = Buffer.isBuffer(input) ? input : fs.readFileSync(input);
  return crypto.createHash('sha256').update(buf).digest('hex');
}

/**
 * Compute hex-encoded MD5 digest of a file or Buffer.
 * @param {string|Buffer} input
 * @returns {string}
 */
function md5Hex(input) {
  const buf = Buffer.isBuffer(input) ? input : fs.readFileSync(input);
  return crypto.createHash('md5').update(buf).digest('hex');
}

/**
 * Sign a payload Buffer/string using RSA-SHA256 PKCS#1 v1.5 and return
 * an RFC 0001 / RFC 8941 structured `expo-signature` header value.
 * @param {string|Buffer} payload
 * @param {string} privateKeyPem
 * @param {string} [keyId='main']
 * @returns {{ signatureBase64: string, headerValue: string }}
 */
function signManifestPayload(payload, privateKeyPem, keyId = 'main') {
  const buffer = Buffer.isBuffer(payload) ? payload : Buffer.from(payload, 'utf-8');
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(buffer);
  const signatureBase64 = signer.sign(privateKeyPem, 'base64');
  return {
    signatureBase64,
    headerValue: `sig="${signatureBase64}", keyid="${keyId}"`,
  };
}

/**
 * Parse a structured `expo-signature` header string (`sig="...", keyid="..."`).
 * @param {string} headerValue
 * @returns {{ sig: string, keyid: string } | null}
 */
function parseSignatureHeader(headerValue) {
  if (!headerValue || typeof headerValue !== 'string') return null;
  const sigMatch = headerValue.match(/sig="([^"]+)"/);
  if (!sigMatch) return null;
  const keyIdMatch = headerValue.match(/keyid="([^"]+)"/);
  return {
    sig: sigMatch[1],
    keyid: keyIdMatch ? keyIdMatch[1] : 'main',
  };
}

/**
 * Verify a manifest payload against an X.509 certificate or PEM public key.
 * @param {string|Buffer} payload
 * @param {string} signatureOrHeader - Raw base64 signature or `sig="...", keyid="..."` string
 * @param {string} publicKeyOrCertPem
 * @returns {boolean}
 */
function verifyManifestSignature(payload, signatureOrHeader, publicKeyOrCertPem) {
  const parsed = parseSignatureHeader(signatureOrHeader);
  const signatureBase64 = parsed ? parsed.sig : signatureOrHeader;
  if (!signatureBase64 || !publicKeyOrCertPem) return false;

  const buffer = Buffer.isBuffer(payload) ? payload : Buffer.from(payload, 'utf-8');
  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(buffer);
  return verifier.verify(publicKeyOrCertPem, signatureBase64, 'base64');
}

/**
 * Generate an RSA-2048 keypair and self-signed X.509 certificate (PEM format)
 * compatible with `expo-updates` code signing.
 * Uses OpenSSL for the X.509 certificate when available.
 * @param {object} options
 * @param {string} options.outDir - Directory to write private-key.pem, public-key.pem, certificate.pem
 * @param {string} [options.commonName='RN Zero-Trust OTA']
 * @param {number} [options.days=3650]
 * @param {boolean} [options.force=false]
 * @returns {{ privateKeyPath: string, publicKeyPath: string, certificatePath: string, created: boolean }}
 */
function generateOtaKeys({ outDir, commonName = 'RN Zero-Trust OTA', days = 3650, force = false }) {
  const resolvedDir = path.resolve(outDir);
  const privateKeyPath = path.join(resolvedDir, 'private-key.pem');
  const publicKeyPath = path.join(resolvedDir, 'public-key.pem');
  const certificatePath = path.join(resolvedDir, 'certificate.pem');

  if (!force && fs.existsSync(privateKeyPath) && fs.existsSync(certificatePath)) {
    return { privateKeyPath, publicKeyPath, certificatePath, created: false };
  }

  fs.mkdirSync(resolvedDir, { recursive: true });

  const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });

  fs.writeFileSync(privateKeyPath, privateKey, { mode: 0o600 });
  fs.writeFileSync(publicKeyPath, publicKey, { mode: 0o644 });

  try {
    execFileSync(
      'openssl',
      [
        'req',
        '-new',
        '-x509',
        '-key',
        privateKeyPath,
        '-out',
        certificatePath,
        '-days',
        String(days),
        '-subj',
        `/CN=${commonName.replace(/[/\\]/g, '')}`,
      ],
      { stdio: 'pipe' }
    );
  } catch (err) {
    throw new Error(
      `Failed to generate X.509 certificate via OpenSSL (${err.message}). Ensure 'openssl' is installed and on PATH.`
    );
  }

  return { privateKeyPath, publicKeyPath, certificatePath, created: true };
}

module.exports = {
  sha256Base64Url,
  sha256Hex,
  md5Hex,
  signManifestPayload,
  parseSignatureHeader,
  verifyManifestSignature,
  generateOtaKeys,
};
