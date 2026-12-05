'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createApp } = require('../src/app');

// Minimal valid 1x1 transparent PNG
const SAMPLE_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64'
);

async function startTestServer() {
  const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'cbf-test-'));
  const { app } = await createApp({
    NODE_ENV: 'test',
    SESSION_SECRET: 'test-session-secret-0123456789abcdef',
    dataFilePath: path.join(tmpDir, 'db.json'),
    uploadsDir: path.join(tmpDir, 'uploads'),
  });

  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const addr = server.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  return {
    baseUrl,
    async close() {
      await new Promise((resolve) => server.close(resolve));
      await fs.promises.rm(tmpDir, { recursive: true, force: true });
    },
  };
}

function extractCookie(res) {
  const setCookie = res.headers.get('set-cookie');
  return setCookie ? setCookie.split(';')[0] : '';
}

test('Community Bulletin Board & Lost and Found API lifecycle', async (t) => {
  const ctx = await startTestServer();
  t.after(() => ctx.close());

  let memberCookie = '';
  let otherCookie = '';
  let adminCookie = '';
  let createdPostId = '';
  let uploadedMediaUrl = '';
  let createdCommentId = '';

  await t.test('GET /api/health reports stack providers', async () => {
    const res = await fetch(`${ctx.baseUrl}/api/health`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'ok');
    assert.equal(body.stack.database, 'local-json');
    assert.equal(body.stack.storage, 'local-disk');
    assert.equal(body.stack.identity, 'local-session');
  });

  await t.test('Seeded posts are listed with counts and stats', async () => {
    const res = await fetch(`${ctx.baseUrl}/api/posts`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.ok(body.posts.length >= 4);
    assert.ok(body.stats.active >= 4);
    assert.equal(body.counts.all, body.posts.length);
  });

  await t.test('Unauthenticated post creation is rejected with 401', async () => {
    const res = await fetch(`${ctx.baseUrl}/api/posts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        category: 'announcement',
        title: 'Unauthorized Notice',
        description: 'Should fail without authentication.',
        location: 'Lobby',
      }),
    });
    assert.equal(res.status, 401);
  });

  await t.test('User registration validates inputs and sets session cookie', async () => {
    const badRes = await fetch(`${ctx.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'A', email: 'invalid', password: '123' }),
    });
    assert.equal(badRes.status, 400);

    const res = await fetch(`${ctx.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Paolo Reyes',
        email: 'paolo@example.com',
        password: 'Password123!',
        affiliation: 'Tower A · Unit 901',
      }),
    });
    assert.equal(res.status, 201);
    memberCookie = extractCookie(res);
    assert.ok(memberCookie.startsWith('cbf_session='));
    const body = await res.json();
    assert.equal(body.user.email, 'paolo@example.com');
    assert.equal(body.user.passwordHash, undefined);

    const dupRes = await fetch(`${ctx.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Paolo Reyes',
        email: 'paolo@example.com',
        password: 'Password123!',
      }),
    });
    assert.equal(dupRes.status, 409);
  });

  await t.test('Rejects spoofed non-image upload via magic byte check', async () => {
    const fd = new FormData();
    fd.append('category', 'lost_found');
    fd.append('lostFoundType', 'lost');
    fd.append('title', 'Lost Scientific Calculator');
    fd.append('location', 'Engineering Building Room 301');
    fd.append('description', 'Left a black scientific calculator on the desk after exam.');
    fd.append('photos', new Blob(['<script>alert(1)</script>'], { type: 'image/png' }), 'evil.png');

    const res = await fetch(`${ctx.baseUrl}/api/posts`, {
      method: 'POST',
      headers: { Cookie: memberCookie },
      body: fd,
    });
    assert.equal(res.status, 400);
  });

  await t.test('Creates Lost & Found notice with real PNG photo and serves media', async () => {
    const fd = new FormData();
    fd.append('category', 'lost_found');
    fd.append('lostFoundType', 'found');
    fd.append('itemCategory', 'Electronics');
    fd.append('communityScope', 'Campus');
    fd.append('title', 'Found: Silver USB-C Flash Drive');
    fd.append('location', 'Science Library Computer Lab');
    fd.append('description', 'Found a 64GB silver flash drive plugged into workstation 12.');
    fd.append('photos', new Blob([SAMPLE_PNG], { type: 'image/png' }), 'drive.png');

    const res = await fetch(`${ctx.baseUrl}/api/posts`, {
      method: 'POST',
      headers: { Cookie: memberCookie },
      body: fd,
    });
    assert.equal(res.status, 201);
    const body = await res.json();
    createdPostId = body.post.id;
    assert.match(body.post.referenceCode, /^NTC-\d{4}-\d{4}$/);
    assert.equal(body.post.photos.length, 1);
    uploadedMediaUrl = body.post.photos[0];

    const mediaRes = await fetch(`${ctx.baseUrl}${uploadedMediaUrl}`);
    assert.equal(mediaRes.status, 200);
    assert.equal(mediaRes.headers.get('content-type'), 'image/png');
  });

  await t.test('Adds and deletes comment on notice', async () => {
    const res = await fetch(`${ctx.baseUrl}/api/posts/${createdPostId}/comments`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: memberCookie,
      },
      body: JSON.stringify({ body: 'Turned over to the Science Library circulation counter.' }),
    });
    assert.equal(res.status, 201);
    const body = await res.json();
    createdCommentId = body.comment.id;
    assert.equal(body.post.comments.length, 1);

    const delRes = await fetch(
      `${ctx.baseUrl}/api/posts/${createdPostId}/comments/${createdCommentId}`,
      {
        method: 'DELETE',
        headers: { Cookie: memberCookie },
      }
    );
    assert.equal(delRes.status, 200);
    const afterDel = await delRes.json();
    assert.equal(afterDel.post.comments.length, 0);
  });

  await t.test('Enforces ownership on status changes and allows author resolution', async () => {
    const loginOther = await fetch(`${ctx.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'resident@community.local', password: 'Resident123!' }),
    });
    assert.equal(loginOther.status, 200);
    otherCookie = extractCookie(loginOther);

    const forbidden = await fetch(`${ctx.baseUrl}/api/posts/${createdPostId}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: otherCookie },
      body: JSON.stringify({ status: 'claimed' }),
    });
    assert.equal(forbidden.status, 403);

    const allowed = await fetch(`${ctx.baseUrl}/api/posts/${createdPostId}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: memberCookie },
      body: JSON.stringify({ status: 'claimed' }),
    });
    assert.equal(allowed.status, 200);
    const updated = await allowed.json();
    assert.equal(updated.post.status, 'claimed');
  });

  await t.test('Only admin can pin notices', async () => {
    const memberPin = await fetch(`${ctx.baseUrl}/api/posts/${createdPostId}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: memberCookie },
      body: JSON.stringify({ pinned: true }),
    });
    assert.equal(memberPin.status, 403);

    const adminLogin = await fetch(`${ctx.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin@community.local', password: 'Admin123!' }),
    });
    assert.equal(adminLogin.status, 200);
    adminCookie = extractCookie(adminLogin);

    const adminPin = await fetch(`${ctx.baseUrl}/api/posts/${createdPostId}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ pinned: true }),
    });
    assert.equal(adminPin.status, 200);
    const pinnedBody = await adminPin.json();
    assert.equal(pinnedBody.post.pinned, true);
  });

  await t.test('Deleting post removes both record and uploaded media blob', async () => {
    const delRes = await fetch(`${ctx.baseUrl}/api/posts/${createdPostId}`, {
      method: 'DELETE',
      headers: { Cookie: memberCookie },
    });
    assert.equal(delRes.status, 200);

    const getPost = await fetch(`${ctx.baseUrl}/api/posts/${createdPostId}`);
    assert.equal(getPost.status, 404);

    const getMedia = await fetch(`${ctx.baseUrl}${uploadedMediaUrl}`);
    assert.equal(getMedia.status, 404);
  });
});
