'use strict';

const crypto = require('crypto');
const path = require('path');

/**
 * Build runtime configuration from environment variables with safe local defaults.
 * Allows overrides for isolated test runs.
 */
function loadConfig(overrides = {}) {
  const env = { ...process.env, ...overrides };
  const rootDir = overrides.rootDir || path.resolve(__dirname, '..');

  const cosmosConfigured = Boolean(env.COSMOS_ENDPOINT && env.COSMOS_KEY);
  const blobConfigured = Boolean(env.AZURE_STORAGE_CONNECTION_STRING);
  const entraConfigured = Boolean(
    env.ENTRA_AUTHORITY &&
    env.ENTRA_CLIENT_ID &&
    env.ENTRA_CLIENT_SECRET &&
    env.ENTRA_REDIRECT_URI
  );

  // Ephemeral fallback secret for local dev when SESSION_SECRET is omitted.
  const sessionSecret = env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
  if (!env.SESSION_SECRET && env.NODE_ENV !== 'test') {
    console.warn('[config] SESSION_SECRET not set; using ephemeral secret for this process.');
  }

  return {
    port: Number(env.PORT) || 3000,
    nodeEnv: env.NODE_ENV || 'development',
    isProduction: env.NODE_ENV === 'production',
    rootDir,
    dataFilePath: overrides.dataFilePath || path.join(rootDir, 'data', 'db.json'),
    uploadsDir: overrides.uploadsDir || path.join(rootDir, 'uploads'),
    sessionSecret,
    community: {
      name: env.COMMUNITY_NAME || 'Civic Community Bulletin & Lost and Found',
      type: env.COMMUNITY_TYPE || 'Barangay / Campus / Condominium',
      subtitle:
        env.COMMUNITY_SUBTITLE ||
        'Official Public Notice Board, Lost & Found Registry, and Resident Marketplace',
      currencySymbol: env.CURRENCY_SYMBOL || '₱',
    },
    cosmos: {
      enabled: cosmosConfigured,
      endpoint: env.COSMOS_ENDPOINT || '',
      key: env.COSMOS_KEY || '',
      databaseId: env.COSMOS_DATABASE_ID || 'CommunityBoard',
      postsContainerId: env.COSMOS_POSTS_CONTAINER || 'posts',
      usersContainerId: env.COSMOS_USERS_CONTAINER || 'users',
    },
    blob: {
      enabled: blobConfigured,
      connectionString: env.AZURE_STORAGE_CONNECTION_STRING || '',
      containerName: env.AZURE_STORAGE_CONTAINER || 'post-photos',
    },
    entra: {
      enabled: entraConfigured,
      authority: env.ENTRA_AUTHORITY || '',
      clientId: env.ENTRA_CLIENT_ID || '',
      clientSecret: env.ENTRA_CLIENT_SECRET || '',
      redirectUri: env.ENTRA_REDIRECT_URI || 'http://localhost:3000/api/auth/entra/callback',
    },
  };
}

module.exports = { loadConfig };
