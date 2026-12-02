'use strict';

const { uploadToS3OrR2 } = require('./s3-r2');
const { uploadToAzure } = require('./azure');
const { exportToLocal } = require('./local');

async function publishArtifacts({ provider, distDir, destinationPrefix, config, keepReleases }) {
  const normalized = (provider || config.provider || 'r2').toLowerCase();

  switch (normalized) {
    case 'r2':
    case 's3':
    case 'cloudflare-r2':
    case 'b2':
      return uploadToS3OrR2({ distDir, destinationPrefix, config, keepReleases });
    case 'azure':
    case 'azure-blob':
      return uploadToAzure({ distDir, destinationPrefix, config, keepReleases });
    case 'local':
    case 'static':
    case 'pages':
      return exportToLocal({ distDir, destinationPrefix, config });
    default:
      throw new Error(
        `Unsupported OTA storage provider "${normalized}". Supported providers: r2, s3, azure, local.`
      );
  }
}

module.exports = {
  publishArtifacts,
};
