'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { detectMobileProject } = require('../src/cli/config');
const { runInit } = require('../src/cli/commands/init');
const { findHermescBinary, getHermescPlatformDir } = require('../src/core/bundler');

test('detectMobileProject recognizes Expo Router and Bare React Native projects', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ota-detect-'));
  try {
    // 1. Expo Router project
    const expoDir = path.join(tmpDir, 'expo-app');
    fs.mkdirSync(path.join(expoDir, 'node_modules', 'expo-router'), { recursive: true });
    fs.writeFileSync(path.join(expoDir, 'node_modules', 'expo-router', 'entry.js'), '');
    fs.writeFileSync(
      path.join(expoDir, 'package.json'),
      JSON.stringify({
        name: 'my-expo-app',
        version: '1.2.3',
        main: 'expo-router/entry',
        dependencies: { expo: '^52.0.0', 'expo-router': '^4.0.0', 'expo-updates': '^0.26.0' },
      })
    );
    fs.writeFileSync(
      path.join(expoDir, 'app.json'),
      JSON.stringify({ expo: { name: 'MyExpoApp', runtimeVersion: '1.2.0' } })
    );

    const expoInfo = detectMobileProject(expoDir);
    assert.equal(expoInfo.framework, 'expo');
    assert.equal(expoInfo.hasExpoUpdates, true);
    assert.equal(expoInfo.hasExpoRouter, true);
    assert.equal(expoInfo.runtimeVersion, '1.2.0');
    assert.equal(expoInfo.entryFile, 'node_modules/expo-router/entry.js');

    // 2. Bare React Native project
    const rnDir = path.join(tmpDir, 'rn-app');
    fs.mkdirSync(path.join(rnDir, 'android'), { recursive: true });
    fs.writeFileSync(path.join(rnDir, 'index.js'), '');
    fs.writeFileSync(
      path.join(rnDir, 'package.json'),
      JSON.stringify({
        name: 'my-rn-app',
        version: '3.0.0',
        dependencies: { 'react-native': '0.85.0' },
      })
    );

    const rnInfo = detectMobileProject(rnDir);
    assert.equal(rnInfo.framework, 'react-native');
    assert.equal(rnInfo.entryFile, 'index.js');
    assert.equal(rnInfo.runtimeVersion, '3.0.0');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('runInit scaffolds config, certs, .gitignore, workflow, and patches app.json with --apply', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ota-init-'));
  const origCwd = process.cwd();
  try {
    fs.writeFileSync(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({ name: 'sample-expo', version: '1.0.0', dependencies: { expo: '^52.0.0' } })
    );
    fs.writeFileSync(path.join(tmpDir, 'app.json'), JSON.stringify({ expo: { name: 'SampleExpo' } }));
    fs.mkdirSync(path.join(tmpDir, 'android', 'app', 'src', 'main'), { recursive: true });

    process.chdir(tmpDir);
    await runInit({ provider: 'r2', 'public-url': 'https://cdn.example.com', apply: true });

    assert.equal(fs.existsSync(path.join(tmpDir, 'ota.config.json')), true);
    assert.equal(fs.existsSync(path.join(tmpDir, 'certs', 'private-key.pem')), true);
    assert.equal(fs.existsSync(path.join(tmpDir, 'certs', 'certificate.pem')), true);
    assert.equal(fs.existsSync(path.join(tmpDir, '.github', 'workflows', 'deploy-ota.yml')), true);
    assert.equal(fs.existsSync(path.join(tmpDir, 'android', 'app', 'src', 'main', 'res', 'raw', 'certificate.pem')), true);

    const gitignore = fs.readFileSync(path.join(tmpDir, '.gitignore'), 'utf-8');
    assert.ok(gitignore.includes('certs/private-key.pem'));
    assert.ok(gitignore.includes('.env.ota'));

    const appJson = JSON.parse(fs.readFileSync(path.join(tmpDir, 'app.json'), 'utf-8'));
    assert.equal(appJson.expo.updates.enabled, true);
    assert.equal(appJson.expo.updates.codeSigningCertificate, './certs/certificate.pem');
  } finally {
    process.chdir(origCwd);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('findHermescBinary resolves modern react-native sdks path', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ota-hermes-'));
  try {
    const platDir = getHermescPlatformDir();
    const exeName = process.platform === 'win32' ? 'hermesc.exe' : 'hermesc';
    const binPath = path.join(tmpDir, 'node_modules', 'react-native', 'sdks', 'hermesc', platDir, exeName);
    fs.mkdirSync(path.dirname(binPath), { recursive: true });
    fs.writeFileSync(binPath, '');

    assert.equal(findHermescBinary(tmpDir), binPath);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
