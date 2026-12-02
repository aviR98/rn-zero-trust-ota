'use strict';

const fs = require('fs');
const { execFileSync } = require('child_process');
const { loadOtaConfig } = require('../config');
const { findHermescBinary } = require('../../core/bundler');
const { signManifestPayload, verifyManifestSignature } = require('../../core/crypto');
const ui = require('../ui');

function checkOpenSsl() {
  try {
    const out = execFileSync('openssl', ['version'], { stdio: ['ignore', 'pipe', 'pipe'] }).toString().trim();
    return out;
  } catch {
    return null;
  }
}

async function runDoctor(flags = {}) {
  const config = loadOtaConfig(flags['app-dir'] || process.cwd());
  let issues = 0;

  ui.banner('rn-zero-trust-ota Doctor', 'Environment, Cryptography & Mobile Integration Check');

  // 1. Node.js
  const major = Number(process.versions.node.split('.')[0]);
  if (major >= 18) {
    ui.success(`Node.js v${process.versions.node}`);
  } else {
    ui.error(`Node.js v${process.versions.node} (>= 18.0.0 required)`);
    issues++;
  }

  // 2. OpenSSL
  const opensslVer = checkOpenSsl();
  if (opensslVer) {
    ui.success(`OpenSSL (${opensslVer})`);
  } else {
    ui.warn('OpenSSL not found on PATH (needed for `keygen` X.509 certificate creation)');
  }

  // 3. Project Detection
  ui.info('Mobile Framework', `${config.detected.framework} (${config.detected.appName})`);
  ui.info('Entry File', config.entryFile);
  if (config.detected.hasExpoUpdates) {
    ui.success('expo-updates is installed in project dependencies');
  } else {
    ui.warn('expo-updates not detected in package.json (install with: npx expo install expo-updates)');
  }

  // 4. Hermes Compiler
  const hermesc = findHermescBinary(config.appDir);
  if (hermesc) {
    ui.success(`Hermes compiler located: ${hermesc}`);
  } else {
    ui.warn('hermesc not found in node_modules (will ship minified JS bundle if deploying from this directory)');
  }

  // 5. Keypair & Certificate Verification
  const hasPriv = fs.existsSync(config.privateKeyPath) || Boolean(process.env.OTA_RSA_PRIVATE_KEY);
  const hasCert = fs.existsSync(config.certificatePath);
  if (hasPriv && hasCert) {
    try {
      const privPem = process.env.OTA_RSA_PRIVATE_KEY
        ? process.env.OTA_RSA_PRIVATE_KEY.replace(/\\n/g, '\n')
        : fs.readFileSync(config.privateKeyPath, 'utf-8');
      const certPem = fs.readFileSync(config.certificatePath, 'utf-8');
      const probe = 'zero-trust-ota-probe';
      const { headerValue } = signManifestPayload(probe, privPem, config.keyId);
      if (verifyManifestSignature(probe, headerValue, certPem)) {
        ui.success('RSA private key matches X.509 certificate.pem');
      } else {
        ui.error('Private key does NOT match certificate.pem! Regenerate with `rn-zero-trust-ota keygen --force`.');
        issues++;
      }
    } catch (err) {
      ui.error(`Certificate verification failed: ${err.message}`);
      issues++;
    }
  } else {
    ui.warn('Signing keys incomplete — run `npx rn-zero-trust-ota keygen` to generate certs.');
  }

  // 6. Provider Config
  ui.info('Storage Provider', config.provider);
  if (config.provider === 'r2' || config.provider === 's3') {
    if (config.s3.bucket && config.s3.accessKeyId && config.s3.secretAccessKey) {
      ui.success(`S3/R2 credentials configured for bucket "${config.s3.bucket}"`);
    } else {
      ui.warn('S3/R2 credentials missing (OTA_S3_BUCKET / OTA_S3_ACCESS_KEY_ID / OTA_S3_SECRET_ACCESS_KEY)');
    }
  } else if (config.provider === 'azure') {
    if (config.azure.accountName && config.azure.accountKey && config.azure.containerName) {
      ui.success(`Azure Blob configured for container "${config.azure.containerName}"`);
    } else {
      ui.warn('Azure Blob credentials missing (AZURE_STORAGE_ACCOUNT / AZURE_STORAGE_KEY / OTA_CONTAINER_NAME)');
    }
  }

  console.log('');
  if (issues === 0) {
    ui.success('Doctor check passed with 0 critical errors.');
  } else {
    ui.error(`Doctor detected ${issues} critical issue(s).`);
    process.exitCode = 1;
  }
}

module.exports = { runDoctor };
