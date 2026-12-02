'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const ui = require('../cli/ui');

function getHermescPlatformDir() {
  switch (process.platform) {
    case 'darwin':
      return 'osx-bin';
    case 'win32':
      return 'win64-bin';
    default:
      return 'linux64-bin';
  }
}

/**
 * Locate the Hermes compiler (`hermesc`) across modern RN (`react-native/sdks/hermesc`)
 * and standalone `hermes-compiler` packages for macOS, Linux, and Windows.
 * @param {string} appDir
 * @returns {string | null}
 */
function findHermescBinary(appDir) {
  const platDir = getHermescPlatformDir();
  const exeName = process.platform === 'win32' ? 'hermesc.exe' : 'hermesc';

  const candidates = [
    path.join(appDir, 'node_modules', 'react-native', 'sdks', 'hermesc', platDir, exeName),
    path.join(appDir, 'node_modules', 'hermes-compiler', 'hermesc', platDir, exeName),
    path.join(appDir, '..', 'node_modules', 'react-native', 'sdks', 'hermesc', platDir, exeName),
    path.join(appDir, '..', 'node_modules', 'hermes-compiler', 'hermesc', platDir, exeName),
  ];

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

function removeSourceMaps(dir) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      removeSourceMaps(full);
    } else if (entry.name.endsWith('.map')) {
      fs.unlinkSync(full);
    }
  }
}

/**
 * Bundle JavaScript for Android/iOS using Expo (`expo export:embed`) or React Native CLI (`react-native bundle`),
 * and optionally compile to optimized Hermes bytecode (`.hbc`).
 */
function bundleAndCompile({
  appDir,
  framework,
  platform,
  entryFile,
  distDir,
  hermes = true,
  prebuiltBundlePath = null,
}) {
  const bundlesDir = path.join(distDir, 'bundles');
  const assetsDir = path.join(distDir, 'assets');
  fs.mkdirSync(bundlesDir, { recursive: true });
  fs.mkdirSync(assetsDir, { recursive: true });

  const rawBundlePath = path.join(bundlesDir, `index.${platform}.bundle`);
  const hbcPath = path.join(bundlesDir, `index.${platform}.hbc`);

  if (prebuiltBundlePath) {
    const resolved = path.resolve(prebuiltBundlePath);
    if (!fs.existsSync(resolved)) {
      throw new Error(`Prebuilt bundle not found at: ${resolved}`);
    }
    const target = resolved.endsWith('.hbc') ? hbcPath : rawBundlePath;
    fs.copyFileSync(resolved, target);
    return {
      bundlePath: target,
      assetsDir,
      usedHermes: target.endsWith('.hbc'),
    };
  }

  const npxCmd = process.platform === 'win32' ? 'npx.cmd' : 'npx';
  const useExpoEmbed =
    framework === 'expo' && fs.existsSync(path.join(appDir, 'node_modules', 'expo', 'bin', 'cli'));

  const subcommand = useExpoEmbed ? ['expo', 'export:embed'] : ['react-native', 'bundle'];
  const args = [
    ...subcommand,
    '--platform',
    platform,
    '--dev',
    'false',
    '--minify',
    'true',
    '--entry-file',
    path.resolve(appDir, entryFile),
    '--bundle-output',
    rawBundlePath,
    '--assets-dest',
    assetsDir,
  ];

  ui.info('Bundler', useExpoEmbed ? 'Expo Metro (expo export:embed)' : 'React Native Metro');
  ui.info('Entry File', entryFile);

  execFileSync(npxCmd, args, {
    cwd: appDir,
    stdio: 'inherit',
  });

  if (!fs.existsSync(rawBundlePath)) {
    throw new Error(`Metro bundle failed: expected output not found at ${rawBundlePath}`);
  }

  removeSourceMaps(distDir);

  if (!hermes) {
    return {
      bundlePath: rawBundlePath,
      assetsDir,
      usedHermes: false,
    };
  }

  const hermesc = findHermescBinary(appDir);
  if (!hermesc) {
    ui.warn('hermesc binary not found in node_modules; shipping minified JS bundle instead.');
    return {
      bundlePath: rawBundlePath,
      assetsDir,
      usedHermes: false,
    };
  }

  ui.info('Hermes Compiler', path.relative(appDir, hermesc));
  execFileSync(hermesc, ['-emit-binary', '-O', '-fstrip-function-names', '-w', '-out', hbcPath, rawBundlePath], {
    stdio: 'inherit',
  });

  fs.unlinkSync(rawBundlePath);

  return {
    bundlePath: hbcPath,
    assetsDir,
    usedHermes: true,
  };
}

module.exports = {
  getHermescPlatformDir,
  findHermescBinary,
  bundleAndCompile,
};
