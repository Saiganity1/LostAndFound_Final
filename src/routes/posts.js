'use strict';

const crypto = require('crypto');
const express = require('express');
const multer = require('multer');

const VALID_CATEGORIES = ['announcement', 'lost_found', 'for_sale'];

const VALID_STATUSES_BY_CATEGORY = {
  announcement: ['active', 'archived'],
  lost_found: ['active', 'claimed'],
  for_sale: ['active', 'reserved', 'sold'],
};

const VALID_CONDITIONS = ['New', 'Like New', 'Good', 'Fair'];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_PHOTOS = 4;
const MAX_FILE_BYTES = 5 * 1024 * 1024;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_FILE_BYTES,
    files: MAX_PHOTOS,
  },
});

function isResolvedStatus(status) {
  return status === 'claimed' || status === 'sold' || status === 'archived';
}

function canManagePost(user, post) {
  return Boolean(user && (user.role === 'admin' || user.id === post.authorId));
}

function validatePostPayload(body, user, existingPost = null) {
  const category = String(body.category || existingPost?.category || '').trim();
  if (!VALID_CATEGORIES.includes(category)) {
    return { error: 'Category must be announcement, lost_found, or for_sale.' };
  }

  const title = String(body.title ?? existingPost?.title ?? '').trim();
  if (title.length < 5 || title.length > 140) {
    return { error: 'Notice title must be between 5 and 140 characters.' };
  }

  const description = String(body.description ?? existingPost?.description ?? '').trim();
  if (description.length < 10 || description.length > 4000) {
    return { error: 'Notice description must be between 10 and 4,000 characters.' };
  }

  const location = String(body.location ?? existingPost?.location ?? '').trim();
  if (location.length < 2 || location.length > 140) {
    return { error: 'Location must be between 2 and 140 characters.' };
  }

  const communityScope = String(
    body.communityScope ?? existingPost?.communityScope ?? 'Barangay / Campus / Condo'
  ).trim();
  if (communityScope.length > 60) {
    return { error: 'Community scope must be 60 characters or fewer.' };
  }

  const contactInfo = String(body.contactInfo ?? existingPost?.contactInfo ?? '').trim();
  if (contactInfo.length > 140) {
    return { error: 'Contact details must be 140 characters or fewer.' };
  }

  const fields = {
    category,
    title,
    description,
    location,
    communityScope: communityScope || 'Barangay / Campus / Condo',
    contactInfo: contactInfo || 'Reply via Notice Board',
  };

  if (category === 'announcement') {
    const priority = String(body.priority ?? existingPost?.priority ?? 'standard').trim();
    if (!['standard', 'urgent'].includes(priority)) {
      return { error: 'Announcement priority must be standard or urgent.' };
    }
    const effectiveDate = String(body.effectiveDate ?? existingPost?.effectiveDate ?? '').trim();
    if (effectiveDate && !DATE_RE.test(effectiveDate)) {
      return { error: 'Effective date must be in YYYY-MM-DD format.' };
    }
    fields.priority = priority;
    fields.effectiveDate = effectiveDate || null;
    if (user.role === 'admin') {
      const pinnedRaw = body.pinned ?? existingPost?.pinned ?? false;
      fields.pinned = pinnedRaw === true || pinnedRaw === 'true';
      fields.official = true;
    } else {
      fields.pinned = existingPost ? Boolean(existingPost.pinned) : false;
      fields.official = existingPost ? Boolean(existingPost.official) : false;
    }
  } else {
    fields.pinned = user.role === 'admin' && (body.pinned === true || body.pinned === 'true')
      ? true
      : Boolean(existingPost?.pinned && user.role === 'admin');
    fields.official = false;
  }

  if (category === 'lost_found') {
    const lostFoundType = String(body.lostFoundType ?? existingPost?.lostFoundType ?? '').trim();
    if (!['lost', 'found'].includes(lostFoundType)) {
      return { error: 'Please specify whether the item is lost or found.' };
    }
    const itemCategory = String(body.itemCategory ?? existingPost?.itemCategory ?? '').trim();
    if (itemCategory.length > 60) {
      return { error: 'Item category must be 60 characters or fewer.' };
    }
    const incidentDate = String(body.incidentDate ?? existingPost?.incidentDate ?? '').trim();
    if (incidentDate && !DATE_RE.test(incidentDate)) {
      return { error: 'Incident date must be in YYYY-MM-DD format.' };
    }
    fields.lostFoundType = lostFoundType;
    fields.itemCategory = itemCategory || 'Personal Property';
    fields.incidentDate = incidentDate || new Date().toISOString().slice(0, 10);
  }

  if (category === 'for_sale') {
    const rawPrice = body.price ?? existingPost?.price;
    const price = Number(rawPrice);
    if (!Number.isFinite(price) || price < 0 || price > 10000000) {
      return { error: 'Price must be a valid non-negative amount.' };
    }
    const condition = String(body.condition ?? existingPost?.condition ?? 'Good').trim();
    if (!VALID_CONDITIONS.includes(condition)) {
      return { error: `Condition must be one of: ${VALID_CONDITIONS.join(', ')}.` };
    }
    fields.price = Math.round(price * 100) / 100;
    fields.condition = condition;
  }

  return { fields };
}

function parseRetainedPhotos(raw) {
  if (!raw) return [];
  let list = raw;
  if (typeof raw === 'string') {
    try {
      list = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(list)) return [];
  return list.filter(
    (u) => typeof u === 'string' && (u.startsWith('/api/media/') || u.startsWith('/samples/'))
  );
}

/**
 * Create REST API router for community notices, photo uploads, and comments.
 */
function createPostsRouter(dataStore, blobStore, authService) {
  const router = express.Router();

  router.get('/', async (req, res, next) => {
    try {
      const allPosts = await dataStore.getAllPosts();

      const stats = {
        total: allPosts.length,
        active: allPosts.filter((p) => !isResolvedStatus(p.status)).length,
        announcements: allPosts.filter((p) => p.category === 'announcement').length,
        lostOpen: allPosts.filter(
          (p) => p.category === 'lost_found' && p.lostFoundType === 'lost' && p.status === 'active'
        ).length,
        foundOpen: allPosts.filter(
          (p) => p.category === 'lost_found' && p.lostFoundType === 'found' && p.status === 'active'
        ).length,
        forSaleActive: allPosts.filter(
          (p) => p.category === 'for_sale' && p.status !== 'sold'
        ).length,
        resolved: allPosts.filter((p) => isResolvedStatus(p.status)).length,
      };

      const counts = {
        all: allPosts.length,
        announcement: stats.announcements,
        lost_found: allPosts.filter((p) => p.category === 'lost_found').length,
        for_sale: allPosts.filter((p) => p.category === 'for_sale').length,
      };

      const category = String(req.query.category || 'all').trim();
      const status = String(req.query.status || 'all').trim();
      const lostFoundType = String(req.query.lostFoundType || 'all').trim();
      const scope = String(req.query.scope || 'all').trim();
      const q = String(req.query.q || '').trim().toLowerCase();
      const sort = String(req.query.sort || 'pinned_newest').trim();

      let filtered = allPosts;

      if (category !== 'all' && VALID_CATEGORIES.includes(category)) {
        filtered = filtered.filter((p) => p.category === category);
      }
      if (status === 'active') {
        filtered = filtered.filter((p) => !isResolvedStatus(p.status));
      } else if (status === 'resolved') {
        filtered = filtered.filter((p) => isResolvedStatus(p.status));
      } else if (status !== 'all') {
        filtered = filtered.filter((p) => p.status === status);
      }
      if (lostFoundType === 'lost' || lostFoundType === 'found') {
        filtered = filtered.filter(
          (p) => p.category === 'lost_found' && p.lostFoundType === lostFoundType
        );
      }
      if (scope !== 'all') {
        filtered = filtered.filter((p) =>
          String(p.communityScope || '').toLowerCase().includes(scope.toLowerCase())
        );
      }
      if (q) {
        filtered = filtered.filter((p) => {
          const haystack = [
            p.referenceCode,
            p.title,
            p.description,
            p.location,
            p.itemCategory,
            p.authorName,
            p.authorAffiliation,
          ]
            .filter(Boolean)
            .join(' ')
            .toLowerCase();
          return haystack.includes(q);
        });
      }

      filtered.sort((a, b) => {
        if (sort === 'pinned_newest') {
          if (Boolean(a.pinned) !== Boolean(b.pinned)) {
            return a.pinned ? -1 : 1;
          }
          return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
        }
        if (sort === 'oldest') {
          return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
        }
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      });

      res.json({ posts: filtered, counts, stats });
    } catch (err) {
      next(err);
    }
  });

  router.get('/:id', async (req, res, next) => {
    try {
      const post = await dataStore.getPostById(req.params.id);
      if (!post) {
        return res.status(404).json({ error: 'Notice not found.' });
      }
      return res.json({ post });
    } catch (err) {
      return next(err);
    }
  });

  router.post(
    '/',
    authService.requireAuth,
    upload.array('photos', MAX_PHOTOS),
    async (req, res, next) => {
      const uploadedUrls = [];
      try {
        const validation = validatePostPayload(req.body || {}, req.user);
        if (validation.error) {
          return res.status(400).json({ error: validation.error });
        }

        const files = Array.isArray(req.files) ? req.files : [];
        for (const file of files) {
          const saved = await blobStore.uploadPhoto(file);
          uploadedUrls.push(saved.url);
        }

        const now = new Date().toISOString();
        const post = await dataStore.createPost({
          ...validation.fields,
          status: 'active',
          photos: uploadedUrls,
          authorId: req.user.id,
          authorName: req.user.name,
          authorAffiliation: req.user.affiliation || 'Community Member',
          createdAt: now,
          updatedAt: now,
          comments: [],
        });

        return res.status(201).json({ post });
      } catch (err) {
        // Roll back newly uploaded blobs if validation or database write failed.
        await Promise.all(uploadedUrls.map((url) => blobStore.deletePhotoByUrl(url)));
        return next(err);
      }
    }
  );

  router.patch(
    '/:id',
    authService.requireAuth,
    upload.array('photos', MAX_PHOTOS),
    async (req, res, next) => {
      const newlyUploaded = [];
      try {
        const existing = await dataStore.getPostById(req.params.id);
        if (!existing) {
          return res.status(404).json({ error: 'Notice not found.' });
        }
        if (!canManagePost(req.user, existing)) {
          return res.status(403).json({ error: 'You do not have permission to modify this notice.' });
        }

        const validation = validatePostPayload(req.body || {}, req.user, existing);
        if (validation.error) {
          return res.status(400).json({ error: validation.error });
        }

        const existingPhotos = Array.isArray(existing.photos) ? existing.photos : [];
        const hasRetainedParam = req.body && Object.prototype.hasOwnProperty.call(req.body, 'retainedPhotos');
        const retained = hasRetainedParam
          ? parseRetainedPhotos(req.body.retainedPhotos).filter((u) => existingPhotos.includes(u))
          : existingPhotos;

        const files = Array.isArray(req.files) ? req.files : [];
        if (retained.length + files.length > MAX_PHOTOS) {
          return res
            .status(400)
            .json({ error: `A maximum of ${MAX_PHOTOS} photos is permitted per notice.` });
        }

        for (const file of files) {
          const saved = await blobStore.uploadPhoto(file);
          newlyUploaded.push(saved.url);
        }

        const nextPhotos = [...retained, ...newlyUploaded];
        const removedPhotos = existingPhotos.filter((url) => !retained.includes(url));

        const updated = await dataStore.updatePost(existing.id, (current) => ({
          ...current,
          ...validation.fields,
          photos: nextPhotos,
          updatedAt: new Date().toISOString(),
        }));

        await Promise.all(removedPhotos.map((url) => blobStore.deletePhotoByUrl(url)));
        return res.json({ post: updated });
      } catch (err) {
        await Promise.all(newlyUploaded.map((url) => blobStore.deletePhotoByUrl(url)));
        return next(err);
      }
    }
  );

  router.patch('/:id/status', authService.requireAuth, async (req, res, next) => {
    try {
      const existing = await dataStore.getPostById(req.params.id);
      if (!existing) {
        return res.status(404).json({ error: 'Notice not found.' });
      }
      if (!canManagePost(req.user, existing)) {
        return res.status(403).json({ error: 'You do not have permission to update this notice.' });
      }

      const nextUpdates = { updatedAt: new Date().toISOString() };

      if (Object.prototype.hasOwnProperty.call(req.body || {}, 'status')) {
        const status = String(req.body.status || '').trim();
        const allowed = VALID_STATUSES_BY_CATEGORY[existing.category] || ['active'];
        if (!allowed.includes(status)) {
          return res.status(400).json({
            error: `Invalid status for ${existing.category}. Allowed: ${allowed.join(', ')}.`,
          });
        }
        nextUpdates.status = status;
      }

      if (Object.prototype.hasOwnProperty.call(req.body || {}, 'pinned')) {
        if (req.user.role !== 'admin') {
          return res.status(403).json({ error: 'Only community administrators may pin or unpin notices.' });
        }
        nextUpdates.pinned = Boolean(req.body.pinned);
      }

      const updated = await dataStore.updatePost(existing.id, (current) => ({
        ...current,
        ...nextUpdates,
      }));
      return res.json({ post: updated });
    } catch (err) {
      return next(err);
    }
  });

  router.delete('/:id', authService.requireAuth, async (req, res, next) => {
    try {
      const existing = await dataStore.getPostById(req.params.id);
      if (!existing) {
        return res.status(404).json({ error: 'Notice not found.' });
      }
      if (!canManagePost(req.user, existing)) {
        return res.status(403).json({ error: 'You do not have permission to delete this notice.' });
      }

      const photos = Array.isArray(existing.photos) ? existing.photos : [];
      await dataStore.deletePost(existing.id);
      await Promise.all(photos.map((url) => blobStore.deletePhotoByUrl(url)));
      return res.json({ ok: true });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/:id/comments', authService.requireAuth, async (req, res, next) => {
    try {
      const body = String(req.body?.body || '').trim();
      if (body.length < 2 || body.length > 1000) {
        return res.status(400).json({ error: 'Comment must be between 2 and 1,000 characters.' });
      }

      const existing = await dataStore.getPostById(req.params.id);
      if (!existing) {
        return res.status(404).json({ error: 'Notice not found.' });
      }

      const comment = {
        id: `cmt-${crypto.randomUUID()}`,
        authorId: req.user.id,
        authorName: req.user.name,
        authorAffiliation: req.user.affiliation || 'Community Member',
        authorRole: req.user.role || 'member',
        body,
        createdAt: new Date().toISOString(),
      };

      const updated = await dataStore.updatePost(existing.id, (current) => ({
        ...current,
        updatedAt: new Date().toISOString(),
        comments: [...(Array.isArray(current.comments) ? current.comments : []), comment],
      }));

      return res.status(201).json({ comment, post: updated });
    } catch (err) {
      return next(err);
    }
  });

  router.delete('/:id/comments/:commentId', authService.requireAuth, async (req, res, next) => {
    try {
      const existing = await dataStore.getPostById(req.params.id);
      if (!existing) {
        return res.status(404).json({ error: 'Notice not found.' });
      }
      const comments = Array.isArray(existing.comments) ? existing.comments : [];
      const target = comments.find((c) => c.id === req.params.commentId);
      if (!target) {
        return res.status(404).json({ error: 'Comment not found.' });
      }

      const allowed =
        req.user.role === 'admin' ||
        req.user.id === target.authorId ||
        req.user.id === existing.authorId;
      if (!allowed) {
        return res.status(403).json({ error: 'You do not have permission to delete this comment.' });
      }

      const updated = await dataStore.updatePost(existing.id, (current) => ({
        ...current,
        comments: (current.comments || []).filter((c) => c.id !== req.params.commentId),
      }));

      return res.json({ ok: true, post: updated });
    } catch (err) {
      return next(err);
    }
  });

  return router;
}

module.exports = { createPostsRouter, VALID_CATEGORIES, VALID_STATUSES_BY_CATEGORY };
