'use strict';

const fs = require('fs');
const path = require('path');
const { listFilesRecursively } = require('./common');
const ui = require('../cli/ui');

/**
 * Export OTA artifacts to a clean static directory ready for GitHub Pages, Cloudflare Pages,
 * Netlify, or any static web server, including a `_headers` file with `expo-signature`.
 */
async function exportToLocal({ distDir, destinationPrefix, config }) {
  const outRoot = config.local.outDir;
  const targetDir = path.join(outRoot, destinationPrefix);
  fs.mkdirSync(targetDir, { recursive: true });

  const allFiles = listFilesRecursively(distDir);
  if (allFiles.length === 0) {
    throw new Error(`No artifacts found in: ${distDir}`);
  }

  let copiedBytes = 0;
  for (const filePath of allFiles) {
    const rel = path.relative(distDir, filePath);
    const dest = path.join(targetDir, rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(filePath, dest);
    copiedBytes += fs.statSync(dest).size;
  }

  const sigFile = path.join(distDir, 'manifest.sig');
  if (fs.existsSync(sigFile)) {
    const sigHeader = fs.readFileSync(sigFile, 'utf-8').trim();
    const manifestRoute = `/${destinationPrefix}/manifest.json`;
    const headersPath = path.join(outRoot, '_headers');

    const block = [
      manifestRoute,
      '  Content-Type: application/json; charset=utf-8',
      '  Cache-Control: no-cache, no-store, must-revalidate',
      '  expo-protocol-version: 1',
      '  expo-sfv-version: 0',
      `  expo-signature: ${sigHeader}`,
      '',
    ].join('\n');

    let existing = fs.existsSync(headersPath) ? fs.readFileSync(headersPath, 'utf-8') : '';
    const escapedRoute = manifestRoute.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    existing = existing.replace(new RegExp(`${escapedRoute}\\n(?:  .*\\n)*\\n?`, 'g'), '');
    fs.writeFileSync(headersPath, existing + block, 'utf-8');
  }

  ui.info('Static Export Dir', targetDir);

  return {
    uploadedCount: allFiles.length,
    skippedCount: 0,
    uploadedBytes: copiedBytes,
    purgedCount: 0,
    totalFiles: allFiles.length,
  };
}

module.exports = {
  exportToLocal,
};
