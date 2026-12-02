'use strict';

const fs = require('fs');
const path = require('path');
const { detectMobileProject } = require('../config');
const { generateOtaKeys } = require('../../core/crypto');
const ui = require('../ui');

function ensureGitignoreEntries(cwd, entries) {
  const gitignorePath = path.join(cwd, '.gitignore');
  const existing = fs.existsSync(gitignorePath) ? fs.readFileSync(gitignorePath, 'utf-8') : '';
  const lines = new Set(existing.split(/\r?\n/).map((l) => l.trim()));
  const missing = entries.filter((entry) => !lines.has(entry));

  if (missing.length > 0) {
    const prefix = existing && !existing.endsWith('\n') ? '\n' : '';
    const block = `${prefix}\n# Zero-Trust OTA secrets (never commit)\n${missing.join('\n')}\n`;
    fs.writeFileSync(gitignorePath, existing + block, 'utf-8');
    return true;
  }
  return false;
}

function patchExpoAppJson(appDir, { manifestUrl, runtimeVersion }) {
  const appJsonPath = path.join(appDir, 'app.json');
  if (!fs.existsSync(appJsonPath)) return false;

  const parsed = JSON.parse(fs.readFileSync(appJsonPath, 'utf-8'));
  if (!parsed.expo || typeof parsed.expo !== 'object') return false;

  parsed.expo.runtimeVersion = parsed.expo.runtimeVersion || runtimeVersion;
  parsed.expo.updates = {
    ...(parsed.expo.updates || {}),
    enabled: true,
    url: manifestUrl || (parsed.expo.updates && parsed.expo.updates.url) || 'https://ota.yourdomain.com/ota-updates/production/android/1.0.0/manifest.json',
    checkAutomatically: 'ON_LOAD',
    fallbackToCacheTimeout: 0,
    codeSigningCertificate: './certs/certificate.pem',
    codeSigningMetadata: {
      keyid: 'main',
      alg: 'rsa-v1_5-sha256',
    },
  };

  fs.writeFileSync(appJsonPath, `${JSON.stringify(parsed, null, 2)}\n`, 'utf-8');
  return true;
}

async function runInit(flags = {}) {
  const cwd = process.cwd();
  const appDir = path.resolve(cwd, flags['app-dir'] || '.');
  const detected = detectMobileProject(appDir);
  const provider = (flags.provider || 'r2').toLowerCase();
  const publicUrl = (flags['public-url'] || 'https://ota.yourdomain.com').replace(/\/+$/, '');
  const runtimeVersion = flags.runtime || detected.runtimeVersion || '1.0.0';
  const channel = flags.channel || 'production';
  const force = Boolean(flags.force);

  ui.banner('rn-zero-trust-ota Setup', 'Plug-and-play zero-trust OTA initialization');
  ui.info('Detected Project', `${detected.appName} (${detected.framework})`);
  ui.info('Entry File', detected.entryFile);
  ui.info('Storage Provider', provider);

  // 1. Generate RSA-2048 + X.509 certs
  const keys = generateOtaKeys({
    outDir: path.join(cwd, 'certs'),
    commonName: `${detected.appName} OTA`,
    force,
  });
  if (keys.created) {
    ui.success('Created RSA-2048 keypair & X.509 certificate in ./certs/');
  } else {
    ui.info('Certificates', 'Existing ./certs/ retained');
  }

  // 2. Protect secrets in .gitignore
  const gitignoreUpdated = ensureGitignoreEntries(cwd, ['.env.ota', 'certs/private-key.pem']);
  if (gitignoreUpdated) {
    ui.success('Added .env.ota and certs/private-key.pem to .gitignore');
  }

  // 3. Write ota.config.json
  const configPath = path.join(cwd, 'ota.config.json');
  if (!fs.existsSync(configPath) || force) {
    const configPayload = {
      provider,
      publicUrl,
      pathPrefix: 'ota-updates',
      defaultChannel: channel,
      runtimeVersion,
      entryFile: detected.entryFile,
      hermes: true,
      includeAssets: true,
      keepReleases: 1,
      privateKeyPath: './certs/private-key.pem',
      certificatePath: './certs/certificate.pem',
    };
    fs.writeFileSync(configPath, `${JSON.stringify(configPayload, null, 2)}\n`, 'utf-8');
    ui.success('Created ota.config.json');
  } else {
    ui.info('Config', 'ota.config.json already exists (pass --force to overwrite)');
  }

  // 4. Write .env.ota.example
  const envExampleSrc = path.resolve(__dirname, '../../../.env.example');
  const envExampleDest = path.join(cwd, '.env.ota.example');
  if (fs.existsSync(envExampleSrc) && (!fs.existsSync(envExampleDest) || force)) {
    fs.copyFileSync(envExampleSrc, envExampleDest);
    ui.success('Created .env.ota.example');
  }

  // 5. Copy GitHub Actions workflow template if requested or .github absent
  if (!flags['no-workflow']) {
    const workflowSrc = path.resolve(__dirname, '../../../templates/github-deploy-ota.yml');
    const workflowDir = path.join(cwd, '.github', 'workflows');
    const workflowDest = path.join(workflowDir, 'deploy-ota.yml');
    if (fs.existsSync(workflowSrc) && (!fs.existsSync(workflowDest) || force)) {
      fs.mkdirSync(workflowDir, { recursive: true });
      fs.copyFileSync(workflowSrc, workflowDest);
      ui.success('Created .github/workflows/deploy-ota.yml');
    }
  }

  // 6. Optionally patch Expo app.json or copy Android raw cert
  if (flags.apply) {
    if (detected.framework === 'expo') {
      const manifestUrl = `${publicUrl}/ota-updates/${channel}/android/${runtimeVersion}/manifest.json`;
      if (patchExpoAppJson(appDir, { manifestUrl, runtimeVersion })) {
        ui.success('Patched app.json with expo.updates & codeSigningCertificate');
      }
    }
    const androidRawDir = path.join(appDir, 'android', 'app', 'src', 'main', 'res', 'raw');
    if (fs.existsSync(path.join(appDir, 'android', 'app', 'src', 'main'))) {
      fs.mkdirSync(androidRawDir, { recursive: true });
      fs.copyFileSync(keys.certificatePath, path.join(androidRawDir, 'certificate.pem'));
      ui.success('Copied certificate.pem into android/app/src/main/res/raw/certificate.pem');
    }
  }

  console.log('');
  ui.info('Next Step 1', 'Copy .env.ota.example to .env.ota and add your R2 / S3 / Azure credentials.');
  if (!detected.hasExpoUpdates) {
    ui.info('Next Step 2', 'Install expo-updates in your mobile app: npx expo install expo-updates');
  }
  ui.info('Next Step 3', 'Wrap your root component with <OtaProvider> from "rn-zero-trust-ota".');
  ui.info('Next Step 4', 'Deploy an OTA update: npx rn-zero-trust-ota deploy --platform android');
  console.log('');
}

module.exports = { runInit, ensureGitignoreEntries, patchExpoAppJson };
