'use strict';

const path = require('path');
const { BlobServiceClient, StorageSharedKeyCredential } = require('@azure/storage-blob');
const { listFilesRecursively, prepareArtifact, findStaleBundleKeys } = require('./common');
const ui = require('../cli/ui');

async function uploadToAzure({ distDir, destinationPrefix, config, keepReleases = 1 }) {
  const { accountName, accountKey, containerName } = config.azure;
  if (!accountName || !accountKey || !containerName) {
    throw new Error(
      'Missing Azure Blob credentials. Set AZURE_STORAGE_ACCOUNT, AZURE_STORAGE_KEY, and OTA_CONTAINER_NAME.'
    );
  }

  const allFiles = listFilesRecursively(distDir);
  if (allFiles.length === 0) {
    throw new Error(`No files found to upload in: ${distDir}`);
  }

  const credential = new StorageSharedKeyCredential(accountName, accountKey);
  const blobServiceClient = new BlobServiceClient(`https://${accountName}.blob.core.windows.net`, credential);
  const containerClient = blobServiceClient.getContainerClient(containerName);

  ui.info('Target Container', `azure://${accountName}/${containerName}/${destinationPrefix}`);
  ui.info('Artifacts', `${allFiles.length} file(s)`);

  const existingBlobsMap = new Map();
  try {
    for await (const blob of containerClient.listBlobsFlat({ prefix: destinationPrefix })) {
      existingBlobsMap.set(
        blob.name,
        blob.properties.contentMD5 ? Buffer.from(blob.properties.contentMD5).toString('base64') : null
      );
    }
  } catch {
    // Proceed without delta cache if listing fails
  }

  let uploadedCount = 0;
  let skippedCount = 0;
  let processedCount = 0;
  let uploadedBytes = 0;
  const CONCURRENCY = 50;

  ui.renderProgressBar(0, allFiles.length, 0, 0);

  for (let i = 0; i < allFiles.length; i += CONCURRENCY) {
    const batch = allFiles.slice(i, i + CONCURRENCY);
    await Promise.all(
      batch.map(async (filePath) => {
        const artifact = prepareArtifact(distDir, filePath);
        const blobName = `${destinationPrefix}/${artifact.relativePath}`;
        const existingMd5 = existingBlobsMap.get(blobName);

        if (!artifact.alwaysUpload && existingMd5 && existingMd5 === artifact.md5Base64) {
          skippedCount++;
          processedCount++;
          ui.renderProgressBar(processedCount, allFiles.length, uploadedCount, skippedCount);
          return;
        }

        const blockBlobClient = containerClient.getBlockBlobClient(blobName);
        await blockBlobClient.upload(artifact.buffer, artifact.buffer.length, {
          blobHTTPHeaders: {
            blobContentType: artifact.contentType,
            blobContentEncoding: artifact.contentEncoding,
            blobCacheControl: artifact.cacheControl,
          },
        });

        uploadedCount++;
        processedCount++;
        uploadedBytes += artifact.buffer.length;
        ui.renderProgressBar(processedCount, allFiles.length, uploadedCount, skippedCount);
      })
    );
  }

  if (process.stdout.isTTY) process.stdout.write('\n');

  const bundlesPrefix = `${destinationPrefix}/bundles/`;
  const newBundleFile = allFiles.find((f) => f.endsWith('.hbc') || f.endsWith('.bundle'));
  let purged = 0;

  if (newBundleFile) {
    const activeBlobName = `${bundlesPrefix}${path.basename(newBundleFile)}`;
    const staleBlobs = findStaleBundleKeys(Array.from(existingBlobsMap.keys()), bundlesPrefix, activeBlobName, keepReleases);

    await Promise.all(
      staleBlobs.map(async (blobName) => {
        await containerClient.getBlockBlobClient(blobName).delete();
        purged++;
      })
    );
  }

  return {
    uploadedCount,
    skippedCount,
    uploadedBytes,
    purgedCount: purged,
    totalFiles: allFiles.length,
  };
}

module.exports = {
  uploadToAzure,
};
