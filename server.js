'use strict';

require('dotenv').config();
const { createApp } = require('./src/app');

async function start() {
  const { app, config, dataStore, blobStore, authService } = await createApp();
  app.listen(config.port, () => {
    console.log(
      `[CommunityBoard] Listening on http://localhost:${config.port} ` +
        `(db=${dataStore.provider}, blob=${blobStore.provider}, auth=${authService.provider})`
    );
  });
}

start().catch((err) => {
  console.error('[CommunityBoard] Failed to start server:', err);
  process.exit(1);
});
