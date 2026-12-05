'use strict';

const crypto = require('crypto');
const express = require('express');

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Create authentication routes for local accounts and Microsoft Entra External ID.
 */
function createAuthRouter(authService, dataStore) {
  const router = express.Router();

  router.get('/config', (_req, res) => {
    res.json({
      entraEnabled: authService.entraEnabled,
      provider: authService.provider,
    });
  });

  router.get('/me', (req, res) => {
    res.json({ user: req.user || null });
  });

  router.post('/register', async (req, res, next) => {
    try {
      const name = String(req.body?.name || '').trim();
      const email = String(req.body?.email || '').trim().toLowerCase();
      const password = String(req.body?.password || '');
      const affiliation = String(req.body?.affiliation || '').trim();

      if (name.length < 2 || name.length > 80) {
        return res.status(400).json({ error: 'Full name must be between 2 and 80 characters.' });
      }
      if (!EMAIL_RE.test(email) || email.length > 120) {
        return res.status(400).json({ error: 'Please enter a valid email address.' });
      }
      if (password.length < 8 || password.length > 128) {
        return res.status(400).json({ error: 'Password must be at least 8 characters.' });
      }
      if (affiliation.length > 100) {
        return res.status(400).json({ error: 'Unit/Department affiliation must be 100 characters or fewer.' });
      }

      const existing = await dataStore.getUserByEmail(email);
      if (existing) {
        return res.status(409).json({ error: 'An account with this email address already exists.' });
      }

      const user = {
        id: `usr-${crypto.randomUUID()}`,
        name,
        email,
        passwordHash: authService.hashPassword(password),
        affiliation: affiliation || 'Community Member',
        role: 'member',
        authProvider: 'local',
        createdAt: new Date().toISOString(),
      };

      await dataStore.createUser(user);
      authService.setSessionCookie(res, user);
      return res.status(201).json({ user: authService.sanitizeUser(user) });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/login', async (req, res, next) => {
    try {
      const email = String(req.body?.email || '').trim().toLowerCase();
      const password = String(req.body?.password || '');

      if (!EMAIL_RE.test(email) || !password) {
        return res.status(400).json({ error: 'Email and password are required.' });
      }

      const user = await dataStore.getUserByEmail(email);
      if (!user || !user.passwordHash || !authService.verifyPassword(password, user.passwordHash)) {
        return res.status(401).json({ error: 'Invalid email or password.' });
      }

      authService.setSessionCookie(res, user);
      return res.json({ user: authService.sanitizeUser(user) });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/logout', (_req, res) => {
    authService.clearSessionCookie(res);
    res.json({ ok: true });
  });

  router.get('/entra/login', async (_req, res, next) => {
    try {
      const authUrl = await authService.getEntraAuthUrl(res);
      res.redirect(authUrl);
    } catch (err) {
      if (err.status === 501) {
        return res.status(501).json({ error: err.message });
      }
      return next(err);
    }
  });

  router.get('/entra/callback', async (req, res, next) => {
    try {
      await authService.handleEntraCallback(req, res);
      res.redirect('/');
    } catch (err) {
      if (err.status && err.status < 500) {
        return res.redirect(`/?authError=${encodeURIComponent(err.message)}`);
      }
      return next(err);
    }
  });

  return router;
}

module.exports = { createAuthRouter };
