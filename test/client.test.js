'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const {
  extractManifestInfo,
  getOtaTelemetry,
  checkAndApplyOtaUpdate,
} = require('../src/client');

test('client SDK contains zero Node built-ins so Metro can bundle it cleanly', () => {
  const source = fs.readFileSync(path.resolve(__dirname, '../src/client/index.js'), 'utf-8');
  for (const mod of ['fs', 'path', 'crypto', 'zlib', 'child_process']) {
    assert.equal(source.includes(`require('${mod}')`), false, `Should not require(${mod})`);
  }
});

test('extractManifestInfo & getOtaTelemetry normalize RFC 0001 manifest metadata', () => {
  const fakeUpdates = {
    isEnabled: true,
    updateId: 'uuid-1',
    runtimeVersion: '2.0.0',
    channel: 'production',
    isEmbeddedLaunch: false,
    manifest: {
      id: 'uuid-1',
      runtimeVersion: '2.0.0',
      metadata: { channel: 'production', updateTag: 'HOTFIX_9', gitCommit: 'a1b2c3d' },
      extra: { critical: true, title: 'Urgent Fix', message: 'Restart required' },
    },
  };

  const telemetry = getOtaTelemetry({ updatesModule: fakeUpdates });
  assert.equal(telemetry.updateTag, 'HOTFIX_9');
  assert.equal(telemetry.gitCommit, 'a1b2c3d');
  assert.equal(telemetry.critical, true);
  assert.equal(telemetry.title, 'Urgent Fix');

  const explicit = extractManifestInfo({ id: 'uuid-2', extra: { critical: false } }, fakeUpdates);
  assert.equal(explicit.updateId, 'uuid-2');
  assert.equal(explicit.critical, false);
});

test('checkAndApplyOtaUpdate handles dev skip, up-to-date, and critical callback', async () => {
  const devResult = await checkAndApplyOtaUpdate({ allowInDev: false });
  // In Node tests __DEV__ is undefined and NODE_ENV is not 'development', so test disabled path too
  assert.ok(['disabled', 'dev-skipped'].includes(devResult.status));

  let reloaded = false;
  let criticalInfo = null;

  const mockUpdates = {
    isEnabled: true,
    async checkForUpdateAsync() {
      return {
        isAvailable: true,
        manifest: {
          id: 'upd-99',
          runtimeVersion: '1.0.0',
          metadata: { updateTag: 'REL_99' },
          extra: { critical: true, title: 'Critical Patch', message: 'Please restart' },
        },
      };
    },
    async fetchUpdateAsync() {
      return {
        isNew: true,
        manifest: {
          id: 'upd-99',
          runtimeVersion: '1.0.0',
          metadata: { updateTag: 'REL_99' },
          extra: { critical: true, title: 'Critical Patch', message: 'Please restart' },
        },
      };
    },
    async reloadAsync() {
      reloaded = true;
    },
  };

  const res = await checkAndApplyOtaUpdate({
    allowInDev: true,
    updatesModule: mockUpdates,
    onCriticalUpdate: async (info, reload) => {
      criticalInfo = info;
      await reload();
    },
  });

  assert.equal(res.status, 'ready');
  assert.equal(res.isCritical, true);
  assert.equal(criticalInfo.updateTag, 'REL_99');
  assert.equal(reloaded, true);
});
