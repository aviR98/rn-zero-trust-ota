'use strict';

const path = require('path');
const { generateOtaKeys } = require('../../core/crypto');
const ui = require('../ui');

async function runKeygen(flags = {}) {
  const cwd = process.cwd();
  const outDir = path.resolve(cwd, flags['out-dir'] || 'certs');
  const commonName = flags.cn || 'RN Zero-Trust OTA';
  const days = Number(flags.days || 3650);
  const force = Boolean(flags.force);

  ui.banner('Zero-Trust OTA Key Generator', 'RSA-2048 + X.509 Certificate (RFC 0001)');

  const result = generateOtaKeys({ outDir, commonName, days, force });
  if (result.created) {
    ui.success(`Generated RSA-2048 keypair and X.509 certificate in ${path.relative(cwd, outDir) || outDir}`);
  } else {
    ui.warn('Signing keys already exist (pass --force to overwrite).');
  }

  ui.info('Private Key', `${result.privateKeyPath} (KEEP SECRET — never commit)`);
  ui.info('Public Key', result.publicKeyPath);
  ui.info('Certificate', `${result.certificatePath} (embed into Android/iOS binary)`);
}

module.exports = { runKeygen };
