const { google } = require('googleapis');
const { Readable } = require('stream');
const sharp = require('sharp');

// Initialize Drive API
function getDriveApi(authClient) {
  return google.drive({ version: 'v3', auth: authClient });
}

// Upload image to Google Drive
async function uploadImageToDrive(authClient, imageBase64, fileName, folderId) {
  try {
    // Convert base64 to buffer
    const imageBuffer = Buffer.from(imageBase64.split(',')[1], 'base64');
    
    // Compress image to reduce size
    const compressedBuffer = await sharp(imageBuffer)
      .resize(1920, 1440, {
        fit: 'inside',
        withoutEnlargement: true
      })
      .jpeg({ quality: 80 })
      .toBuffer();

    const drive = getDriveApi(authClient);
    
    const fileMetadata = {
      name: fileName,
      parents: [folderId]
    };

    const media = {
      mimeType: 'image/jpeg',
      body: Readable.from(compressedBuffer)
    };

    const response = await drive.files.create({
      resource: fileMetadata,
      media: media,
      fields: 'id, webViewLink, name, mimeType, createdTime'
    });

    return {
      success: true,
      fileId: response.data.id,
      fileName: response.data.name,
      link: response.data.webViewLink,
      createdTime: response.data.createdTime
    };
  } catch (error) {
    console.error('Drive upload error:', error);
    throw error;
  }
}

// Upload multiple images to Google Drive
async function uploadMultipleImagesToDrive(authClient, images, sessionId, folderId) {
  try {
    const results = [];
    let successCount = 0;
    let failureCount = 0;

    for (let i = 0; i < images.length; i++) {
      try {
        const fileName = `${sessionId}-photo-${i + 1}-${Date.now()}.jpg`;
        const result = await uploadImageToDrive(authClient, images[i], fileName, folderId);
        results.push(result);
        successCount++;
      } catch (error) {
        console.error(`Failed to upload image ${i + 1}:`, error.message);
        failureCount++;
        results.push({
          success: false,
          index: i + 1,
          error: error.message
        });
      }
    }

    return {
      success: failureCount === 0,
      totalImages: images.length,
      successCount,
      failureCount,
      results
    };
  } catch (error) {
    console.error('Batch upload error:', error);
    throw error;
  }
}

// Create a folder in Google Drive
async function createDriveFolder(authClient, folderName, parentFolderId) {
  try {
    const drive = getDriveApi(authClient);
    
    const fileMetadata = {
      name: folderName,
      mimeType: 'application/vnd.google-apps.folder'
    };

    if (parentFolderId) {
      fileMetadata.parents = [parentFolderId];
    }

    const response = await drive.files.create({
      resource: fileMetadata,
      fields: 'id, webViewLink, name'
    });

    return {
      success: true,
      folderId: response.data.id,
      folderName: response.data.name,
      link: response.data.webViewLink
    };
  } catch (error) {
    console.error('Create folder error:', error);
    throw error;
  }
}

// Get Google Drive user info
async function getUserInfo(authClient) {
  try {
    const drive = getDriveApi(authClient);
    const response = await drive.files.get({
      fileId: 'root',
      fields: 'owners'
    });
    return response.data;
  } catch (error) {
    console.error('Get user info error:', error);
    throw error;
  }
}

module.exports = {
  uploadImageToDrive,
  uploadMultipleImagesToDrive,
  createDriveFolder,
  getUserInfo,
  getDriveApi
};
