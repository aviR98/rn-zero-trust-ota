#!/usr/bin/env node
'use strict';

const pkg = require('../package.json');
const ui = require('../src/cli/ui');
const { runInit } = require('../src/cli/commands/init');
const { runKeygen } = require('../src/cli/commands/keygen');
const { runDeploy } = require('../src/cli/commands/deploy');
const { runDoctor } = require('../src/cli/commands/doctor');

function parseCliArgs(argv) {
  const positionals = [];
  const flags = {};

  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token.startsWith('--')) {
      const eqIdx = token.indexOf('=');
      if (eqIdx !== -1) {
        flags[token.slice(2, eqIdx)] = token.slice(eqIdx + 1);
      } else {
        const key = token.slice(2);
        const next = argv[i + 1];
        if (next && !next.startsWith('-')) {
          flags[key] = next;
          i++;
        } else {
          flags[key] = true;
        }
      }
    } else if (token === '-h') {
      flags.help = true;
    } else if (token === '-v') {
      flags.version = true;
    } else {
      positionals.push(token);
    }
  }

  return { command: positionals[0] || 'help', positionals, flags };
}

function printHelp() {
  console.log(`
${ui.colors.brightCyan}${ui.colors.bold}rn-zero-trust-ota v${pkg.version}${ui.colors.reset} — Plug-and-play Zero-Trust OTA for React Native & Expo

${ui.colors.bold}Usage:${ui.colors.reset}
  npx rn-zero-trust-ota <command> [options]

${ui.colors.bold}Commands:${ui.colors.reset}
  ${ui.colors.cyan}init${ui.colors.reset}       Initialize ota.config.json, RSA-2048 certs, .gitignore, and CI workflow
  ${ui.colors.cyan}keygen${ui.colors.reset}     Generate RSA-2048 private key + X.509 certificate.pem
  ${ui.colors.cyan}deploy${ui.colors.reset}     Bundle (Expo/RN), compile Hermes HBC, sign RFC 0001 manifest & sync
  ${ui.colors.cyan}doctor${ui.colors.reset}     Verify environment, certificates, Hermes compiler & cloud config

${ui.colors.bold}Common Deploy Options:${ui.colors.reset}
  --platform <android|ios|both>   Target platform (default: android)
  --channel <name>                Release channel (default: production)
  --runtime <version>             Native runtimeVersion (default from ota.config.json)
  --tag <label>                   Release tag (auto-generated timestamp if omitted)
  --critical                      Mark release as critical (prompts forced app reload)
  --provider <r2|s3|azure|local>  Override storage provider
  --app-dir <path>                Path to React Native / Expo app (default: cwd)
  --public-url <url>              Override public CDN base URL
  --no-hermes                     Ship minified JS bundle instead of Hermes .hbc
  --dry-run                       Build & sign locally without uploading

${ui.colors.bold}Examples:${ui.colors.reset}
  npx rn-zero-trust-ota init --provider r2 --public-url https://ota.myapp.com --apply
  npx rn-zero-trust-ota deploy --platform both --channel production --tag v1.2.0
  npx rn-zero-trust-ota deploy --platform android --critical --tag HOTFIX_01
  npx rn-zero-trust-ota doctor
`);
}

async function main() {
  const { command, flags } = parseCliArgs(process.argv.slice(2));

  if (flags.version) {
    console.log(pkg.version);
    return;
  }

  if (flags.help || command === 'help') {
    printHelp();
    return;
  }

  switch (command) {
    case 'init':
      await runInit(flags);
      break;
    case 'keygen':
      await runKeygen(flags);
      break;
    case 'deploy':
      await runDeploy(flags);
      break;
    case 'doctor':
      await runDoctor(flags);
      break;
    default:
      ui.error(`Unknown command: "${command}"`);
      printHelp();
      process.exitCode = 1;
  }
}

main().catch((err) => {
  ui.error(err.message || String(err));
  process.exit(1);
});
