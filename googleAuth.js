const { google } = require('googleapis');
const { OAuth2 } = google.auth;

let oauth2Client = null;

// Initialize OAuth2 client
function initializeOAuth2Client() {
  oauth2Client = new OAuth2(
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET,
    process.env.GOOGLE_REDIRECT_URI
  );
  return oauth2Client;
}

// Get authorization URL
function getAuthUrl() {
  const oauth2Client = initializeOAuth2Client();
  const scopes = [
    'https://www.googleapis.com/auth/drive.file',
    'https://www.googleapis.com/auth/userinfo.email'
  ];
  
  const authUrl = oauth2Client.generateAuthUrl({
    access_type: 'offline',
    scope: scopes,
    prompt: 'consent'
  });
  
  return authUrl;
}

// Handle OAuth callback
async function handleOAuthCallback(code) {
  try {
    const oauth2Client = initializeOAuth2Client();
    const { tokens } = await oauth2Client.getToken(code);
    oauth2Client.setCredentials(tokens);
    return tokens;
  } catch (error) {
    console.error('OAuth callback error:', error);
    throw error;
  }
}

// Set credentials for user
function setUserCredentials(tokens) {
  const oauth2Client = initializeOAuth2Client();
  oauth2Client.setCredentials(tokens);
  return oauth2Client;
}

// Get authenticated client
function getAuthenticatedClient(tokens) {
  const oauth2Client = initializeOAuth2Client();
  if (tokens) {
    oauth2Client.setCredentials(tokens);
  }
  return oauth2Client;
}

module.exports = {
  initializeOAuth2Client,
  getAuthUrl,
  handleOAuthCallback,
  setUserCredentials,
  getAuthenticatedClient
};
