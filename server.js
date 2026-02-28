require('dotenv').config();
const express = require('express');
const cors = require('cors');
const session = require('express-session');
const path = require('path');
const fs = require('fs');
const { v4: uuidv4 } = require('uuid');
const googleAuth = require('./googleAuth');
const googleDrive = require('./googleDrive');

const app = express();
const PORT = process.env.PORT || 5000;

// Middleware
app.use(cors({
  origin: process.env.FRONTEND_URL || 'http://localhost:3000',
  credentials: true
}));

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.use(session({
  secret: process.env.SESSION_SECRET || 'your-secret-key',
  resave: false,
  saveUninitialized: true,
  cookie: { secure: process.env.NODE_ENV === 'production', httpOnly: true }
}));

// In-memory storage for sessions (use database in production)
const sessions = {};

// Routes
app.get('/api/health', (req, res) => {
  res.json({ status: 'Server is running' });
});

// Create a new session for QR code access
app.post('/api/session/create', (req, res) => {
  try {
    const sessionId = uuidv4();
    sessions[sessionId] = {
      id: sessionId,
      createdAt: new Date(),
      imageCount: 0,
      maxImages: 50,
      images: [],
      userId: null
    };
    
    const qrCodeUrl = `${process.env.FRONTEND_URL || 'http://localhost:3000'}/camera/${sessionId}`;
    
    res.json({
      success: true,
      sessionId,
      qrCodeUrl,
      message: 'Session created successfully'
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// Get session details
app.get('/api/session/:sessionId', (req, res) => {
  const { sessionId } = req.params;
  const session = sessions[sessionId];
  
  if (!session) {
    return res.status(404).json({ success: false, error: 'Session not found' });
  }
  
  res.json({
    success: true,
    sessionId,
    imageCount: session.imageCount,
    maxImages: session.maxImages,
    canUploadMore: session.imageCount < session.maxImages
  });
});

// Upload image to session
app.post('/api/session/:sessionId/upload', (req, res) => {
  const { sessionId } = req.params;
  const { imageData } = req.body;
  
  const session = sessions[sessionId];
  
  if (!session) {
    return res.status(404).json({ success: false, error: 'Session not found' });
  }
  
  if (session.imageCount >= session.maxImages) {
    return res.status(400).json({ 
      success: false, 
      error: `Maximum ${session.maxImages} images reached` 
    });
  }
  
  try {
    const imageId = uuidv4();
    session.images.push({
      id: imageId,
      data: imageData,
      uploadedAt: new Date()
    });
    session.imageCount++;
    
    res.json({
      success: true,
      imageCount: session.imageCount,
      maxImages: session.maxImages,
      canUploadMore: session.imageCount < session.maxImages,
      message: `Image ${session.imageCount}/${session.maxImages} uploaded`
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// Get all images from session
app.get('/api/session/:sessionId/images', (req, res) => {
  const { sessionId } = req.params;
  const session = sessions[sessionId];
  
  if (!session) {
    return res.status(404).json({ success: false, error: 'Session not found' });
  }
  
  res.json({
    success: true,
    images: session.images,
    imageCount: session.imageCount,
    maxImages: session.maxImages
  });
});

// Google Drive authentication (OAuth2)
app.get('/api/auth/google', (req, res) => {
  try {
    const authUrl = googleAuth.getAuthUrl();
    res.json({ 
      success: true,
      authUrl,
      message: 'Google OAuth URL generated'
    });
  } catch (error) {
    res.status(500).json({ 
      success: false, 
      error: error.message 
    });
  }
});

// Google OAuth callback handler
app.get('/api/auth/google/callback', async (req, res) => {
  try {
    const { code, state } = req.query;
    
    if (!code) {
      return res.status(400).json({ 
        success: false, 
        error: 'Authorization code not provided' 
      });
    }

    // Handle OAuth callback
    const tokens = await googleAuth.handleOAuthCallback(code);
    
    // Store tokens in session
    req.session.googleTokens = tokens;
    req.session.userId = uuidv4();
    
    // Redirect to frontend with success
    const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:3000';
    res.redirect(`${frontendUrl}?auth=success&userId=${req.session.userId}`);
  } catch (error) {
    console.error('OAuth callback error:', error);
    const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:3000';
    res.redirect(`${frontendUrl}?auth=error&message=${encodeURIComponent(error.message)}`);
  }
});

// Upload images to Google Drive
app.post('/api/drive/upload', async (req, res) => {
  try {
    const { sessionId } = req.body;
    const session = sessions[sessionId];
    
    if (!session) {
      return res.status(404).json({ 
        success: false, 
        error: 'Session not found' 
      });
    }

    if (session.images.length === 0) {
      return res.status(400).json({ 
        success: false, 
        error: 'No images to upload' 
      });
    }

    // Check if user has Google tokens (authenticated)
    if (!req.session.googleTokens) {
      return res.status(401).json({ 
        success: false, 
        error: 'Not authenticated with Google. Please authenticate first.',
        needsAuth: true,
        authUrl: googleAuth.getAuthUrl()
      });
    }

    // Get authenticated client
    const authClient = googleAuth.getAuthenticatedClient(req.session.googleTokens);
    
    // Get the folder ID from environment
    const folderId = process.env.GOOGLE_DRIVE_FOLDER_ID;
    if (!folderId) {
      return res.status(500).json({ 
        success: false, 
        error: 'Google Drive folder not configured' 
      });
    }

    // Extract image data
    const imageBase64Array = session.images.map(img => img.data);

    // Upload to Google Drive
    const uploadResult = await googleDrive.uploadMultipleImagesToDrive(
      authClient,
      imageBase64Array,
      sessionId,
      folderId
    );

    if (uploadResult.success) {
      // Mark session as uploaded
      session.uploadedAt = new Date();
      session.uploadedCount = uploadResult.successCount;
      
      res.json({
        success: true,
        message: `Successfully uploaded ${uploadResult.successCount} images to Google Drive`,
        uploadResult
      });
    } else {
      res.status(400).json({
        success: false,
        message: `Uploaded ${uploadResult.successCount} images but ${uploadResult.failureCount} failed`,
        uploadResult
      });
    }
  } catch (error) {
    console.error('Drive upload error:', error);
    res.status(500).json({ 
      success: false, 
      error: error.message || 'Failed to upload to Google Drive'
    });
  }
});

// Check Google authentication status
app.get('/api/auth/status', (req, res) => {
  const isAuthenticated = !!req.session.googleTokens;
  res.json({
    success: true,
    isAuthenticated,
    userId: req.session.userId || null
  });
});

// Start server
app.listen(PORT, () => {
  console.log(`Wedding App Backend running on http://localhost:${PORT}`);
});
