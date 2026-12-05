'use strict';

const path = require('path');
const express = require('express');
const multer = require('multer');
const { loadConfig } = require('./config');
const { createDataStore } = require('./services/dataStore');
const { createBlobStore } = require('./services/blobStore');
const { createAuthService } = require('./services/authService');
const { createAuthRouter } = require('./routes/auth');
const { createPostsRouter } = require('./routes/posts');

/**
 * Initialize and return the configured Express application and backing services.
 */
async function createApp(overrides = {}) {
  const config = loadConfig(overrides);
  const dataStore = createDataStore(config);
  const blobStore = createBlobStore(config);

  await dataStore.init({ seed: overrides.seed !== false });
  await blobStore.init();

  const authService = createAuthService(config, dataStore);

  const app = express();
  app.set('trust proxy', 1);

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: false }));
  app.use(authService.attachUser);

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      timestamp: new Date().toISOString(),
      stack: {
        appService: 'express-node',
        database: dataStore.provider,
        storage: blobStore.provider,
        identity: authService.provider,
      },
    });
  });

  app.get('/api/config', (_req, res) => {
    res.json({
      community: config.community,
      entraEnabled: authService.entraEnabled,
      stack: {
        database: dataStore.provider,
        storage: blobStore.provider,
        identity: authService.provider,
      },
    });
  });

  app.get('/api/media/:key', async (req, res, next) => {
    try {
      const media = await blobStore.getPhotoStream(req.params.key);
      if (!media) {
        return res.status(404).json({ error: 'Media asset not found.' });
      }
      res.setHeader('Content-Type', media.contentType);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      return media.stream.pipe(res);
    } catch (err) {
      return next(err);
    }
  });

  app.use('/api/auth', createAuthRouter(authService, dataStore));
  app.use('/api/posts', createPostsRouter(dataStore, blobStore, authService));

  const publicDir = path.join(__dirname, '..', 'public');
  app.use(express.static(publicDir));

  app.get(/^(?!\/api\/).*/, (_req, res) => {
    res.sendFile(path.join(publicDir, 'index.html'));
  });

  app.use((err, _req, res, _next) => {
    if (err instanceof multer.MulterError) {
      const message =
        err.code === 'LIMIT_FILE_SIZE'
          ? 'Each uploaded photo must be 5 MB or smaller.'
          : err.code === 'LIMIT_FILE_COUNT'
            ? 'A maximum of 4 photos is permitted per notice.'
            : err.message;
      return res.status(400).json({ error: message });
    }

    const status = err.status || 500;
    if (status >= 500 && config.nodeEnv !== 'test') {
      console.error('[server error]', err);
    }
    return res.status(status).json({
      error: status >= 500 ? 'An unexpected server error occurred.' : err.message,
    });
  });

  return { app, config, dataStore, blobStore, authService };
}

module.exports = { createApp };
