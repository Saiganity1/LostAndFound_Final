'use strict';

const crypto = require('crypto');
const { ConfidentialClientApplication } = require('@azure/msal-node');

const SESSION_COOKIE = 'cbf_session';
const ENTRA_STATE_COOKIE = 'cbf_entra_state';
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

/**
 * Hash a plaintext password with a random 16-byte salt using scrypt.
 */
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

/**
 * Constant-time verification of a plaintext password against a stored scrypt hash.
 */
function verifyPassword(password, storedHash) {
  if (!storedHash || typeof storedHash !== 'string' || !storedHash.includes(':')) {
    return false;
  }
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derivedBuf = crypto.scryptSync(password, salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

/**
 * Parse Cookie header into a key/value map without external middleware.
 */
function parseCookies(req) {
  const header = req.headers.cookie;
  const cookies = {};
  if (!header) return cookies;

  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      cookies[key] = decodeURIComponent(val);
    } catch {
      cookies[key] = val;
    }
  }
  return cookies;
}

/**
 * Create authentication & session helper bound to application config.
 */
function createAuthService(config, dataStore) {
  let msalClient = null;
  if (config.entra.enabled) {
    msalClient = new ConfidentialClientApplication({
      auth: {
        clientId: config.entra.clientId,
        authority: config.entra.authority,
        clientSecret: config.entra.clientSecret,
      },
    });
  }

  function signPayload(payload, ttlSeconds = SESSION_TTL_SECONDS) {
    const body = {
      ...payload,
      exp: Math.floor(Date.now() / 1000) + ttlSeconds,
    };
    const encoded = Buffer.from(JSON.stringify(body), 'utf8').toString('base64url');
    const sig = crypto
      .createHmac('sha256', config.sessionSecret)
      .update(encoded)
      .digest('base64url');
    return `${encoded}.${sig}`;
  }

  function verifySignedToken(token) {
    if (!token || typeof token !== 'string') return null;
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [encoded, sig] = parts;
    const expectedSig = crypto
      .createHmac('sha256', config.sessionSecret)
      .update(encoded)
      .digest('base64url');

    const sigBuf = Buffer.from(sig);
    const expBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return null;
    }

    try {
      const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
      if (!payload.exp || payload.exp < Math.floor(Date.now() / 1000)) {
        return null;
      }
      return payload;
    } catch {
      return null;
    }
  }

  function setSessionCookie(res, user) {
    const token = signPayload({
      sub: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
    });
    res.cookie(SESSION_COOKIE, token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: config.isProduction,
      maxAge: SESSION_TTL_SECONDS * 1000,
      path: '/',
    });
  }

  function clearSessionCookie(res) {
    res.clearCookie(SESSION_COOKIE, { path: '/' });
  }

  function sanitizeUser(user) {
    if (!user) return null;
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      affiliation: user.affiliation || '',
      role: user.role || 'member',
      authProvider: user.authProvider || 'local',
      createdAt: user.createdAt,
    };
  }

  /**
   * Populate req.user from signed session cookie if valid.
   */
  async function attachUser(req, _res, next) {
    try {
      const cookies = parseCookies(req);
      const token = cookies[SESSION_COOKIE];
      const payload = verifySignedToken(token);
      if (payload && payload.sub) {
        const user = await dataStore.getUserById(payload.sub);
        if (user) {
          req.user = sanitizeUser(user);
        }
      }
      next();
    } catch (err) {
      next(err);
    }
  }

  function requireAuth(req, res, next) {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required. Please sign in to continue.' });
    }
    return next();
  }

  async function getEntraAuthUrl(res) {
    if (!msalClient) {
      const err = new Error('Microsoft Entra External ID is not configured.');
      err.status = 501;
      throw err;
    }
    const state = crypto.randomBytes(24).toString('hex');
    const signedState = signPayload({ state }, 600);
    res.cookie(ENTRA_STATE_COOKIE, signedState, {
      httpOnly: true,
      sameSite: 'lax',
      secure: config.isProduction,
      maxAge: 600 * 1000,
      path: '/',
    });
    return msalClient.getAuthCodeUrl({
      scopes: ['openid', 'profile', 'email'],
      redirectUri: config.entra.redirectUri,
      state,
    });
  }

  async function handleEntraCallback(req, res) {
    if (!msalClient) {
      const err = new Error('Microsoft Entra External ID is not configured.');
      err.status = 501;
      throw err;
    }
    const { code, state } = req.query;
    const cookies = parseCookies(req);
    const verifiedState = verifySignedToken(cookies[ENTRA_STATE_COOKIE]);
    res.clearCookie(ENTRA_STATE_COOKIE, { path: '/' });

    if (!code || !state || !verifiedState || verifiedState.state !== state) {
      const err = new Error('Invalid or expired authentication state.');
      err.status = 400;
      throw err;
    }

    const tokenResponse = await msalClient.acquireTokenByCode({
      code: String(code),
      scopes: ['openid', 'profile', 'email'],
      redirectUri: config.entra.redirectUri,
    });

    const claims = tokenResponse.idTokenClaims || {};
    const externalId = claims.oid || claims.sub;
    const email = (claims.email || claims.preferred_username || '').toLowerCase();
    const name = claims.name || email || 'Community Member';

    if (!externalId || !email) {
      const err = new Error('Entra ID token did not include required identity claims.');
      err.status = 400;
      throw err;
    }

    const user = await dataStore.upsertExternalUser({
      externalId,
      email,
      name,
      affiliation: 'Verified Entra Member',
    });

    setSessionCookie(res, user);
    return sanitizeUser(user);
  }

  return {
    provider: config.entra.enabled ? 'microsoft-entra-external-id' : 'local-session',
    entraEnabled: config.entra.enabled,
    hashPassword,
    verifyPassword,
    sanitizeUser,
    setSessionCookie,
    clearSessionCookie,
    attachUser,
    requireAuth,
    getEntraAuthUrl,
    handleEntraCallback,
  };
}

module.exports = {
  createAuthService,
  hashPassword,
  verifyPassword,
  parseCookies,
};
