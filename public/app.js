'use strict';

(() => {
  const state = {
    config: null,
    user: null,
    posts: [],
    counts: { all: 0, announcement: 0, lost_found: 0, for_sale: 0 },
    stats: { active: 0, lostOpen: 0, foundOpen: 0, forSaleActive: 0, resolved: 0 },
    filters: {
      category: 'all',
      status: 'all',
      lostFoundType: 'all',
      scope: 'all',
      q: '',
      sort: 'pinned_newest',
    },
    activePost: null,
    editingPostId: null,
    retainedPhotos: [],
    selectedFiles: [],
    pendingActionAfterAuth: null,
    confirmDeletePostId: null,
  };

  const $ = (id) => document.getElementById(id);

  function showToast(message) {
    const toast = $('toast');
    toast.textContent = message;
    toast.classList.remove('hidden');
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => toast.classList.add('hidden'), 3200);
  }

  function showAlert(el, message) {
    if (!message) {
      el.textContent = '';
      el.classList.add('hidden');
      return;
    }
    el.textContent = message;
    el.classList.remove('hidden');
  }

  async function api(url, options = {}) {
    const res = await fetch(url, {
      credentials: 'same-origin',
      ...options,
    });
    const isJson = res.headers.get('content-type')?.includes('application/json');
    const data = isJson ? await res.json() : null;
    if (!res.ok) {
      throw new Error(data?.error || `Request failed (${res.status})`);
    }
    return data;
  }

  function formatDate(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  }

  function formatDateTime(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  function formatPrice(value) {
    const symbol = state.config?.community?.currencySymbol || '₱';
    return `${symbol}${Number(value || 0).toLocaleString('en-US', {
      minimumFractionDigits: Number(value) % 1 === 0 ? 0 : 2,
      maximumFractionDigits: 2,
    })}`;
  }

  function createEl(tag, className, text) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined) el.textContent = text;
    return el;
  }

  function getPostBadges(post) {
    const badges = [];
    if (post.pinned) {
      badges.push({ label: 'Pinned', cls: 'badge--pinned' });
    }
    if (post.category === 'announcement') {
      badges.push({
        label: post.official ? 'Official Notice' : 'Announcement',
        cls: 'badge--announcement',
      });
      if (post.priority === 'urgent') {
        badges.push({ label: 'Urgent', cls: 'badge--urgent' });
      }
    } else if (post.category === 'lost_found') {
      badges.push({
        label: post.lostFoundType === 'found' ? 'Found Item' : 'Lost Item',
        cls: post.lostFoundType === 'found' ? 'badge--found' : 'badge--lost',
      });
    } else if (post.category === 'for_sale') {
      badges.push({ label: 'For Sale', cls: 'badge--for_sale' });
    }

    const statusLabels = {
      active: 'Active',
      claimed: 'Claimed / Returned',
      reserved: 'Reserved',
      sold: 'Sold',
      archived: 'Archived',
    };
    const statusCls =
      post.status === 'active'
        ? 'badge--active'
        : post.status === 'reserved'
          ? 'badge--reserved'
          : 'badge--resolved';
    badges.push({ label: statusLabels[post.status] || post.status, cls: statusCls });
    return badges;
  }

  function renderUserControls() {
    const container = $('userControls');
    container.replaceChildren();

    if (!state.user) {
      const signInBtn = createEl('button', 'btn btn--secondary', 'Sign In / Register');
      signInBtn.type = 'button';
      signInBtn.addEventListener('click', () => openAuthModal('login'));
      container.appendChild(signInBtn);
    } else {
      const chip = createEl('div', 'user-chip');
      chip.appendChild(createEl('span', '', state.user.name));
      chip.appendChild(
        createEl('span', 'user-chip__role', state.user.role === 'admin' ? 'Admin' : 'Member')
      );
      container.appendChild(chip);

      const logoutBtn = createEl('button', 'btn btn--secondary btn--sm', 'Sign Out');
      logoutBtn.type = 'button';
      logoutBtn.addEventListener('click', handleLogout);
      container.appendChild(logoutBtn);
    }
  }

  function renderStatsAndCounts() {
    $('statActive').textContent = state.stats.active ?? 0;
    $('statLostFound').textContent = (state.stats.lostOpen || 0) + (state.stats.foundOpen || 0);
    $('statForSale').textContent = state.stats.forSaleActive ?? 0;
    $('statResolved').textContent = state.stats.resolved ?? 0;

    $('countAll').textContent = state.counts.all ?? 0;
    $('countAnnouncement').textContent = state.counts.announcement ?? 0;
    $('countLostFound').textContent = state.counts.lost_found ?? 0;
    $('countForSale').textContent = state.counts.for_sale ?? 0;
  }

  function renderNoticesGrid() {
    const grid = $('noticesGrid');
    const empty = $('emptyState');
    grid.replaceChildren();

    if (!state.posts.length) {
      empty.classList.remove('hidden');
      return;
    }
    empty.classList.add('hidden');

    for (const post of state.posts) {
      const card = createEl('article', `notice-card${post.pinned ? ' notice-card--pinned' : ''}`);
      card.tabIndex = 0;
      card.setAttribute('role', 'button');
      card.setAttribute('aria-label', `Open notice ${post.referenceCode}: ${post.title}`);
      card.addEventListener('click', () => openNoticeDetail(post.id));
      card.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          openNoticeDetail(post.id);
        }
      });

      const media = createEl('div', 'notice-card__media');
      if (Array.isArray(post.photos) && post.photos.length > 0) {
        const img = document.createElement('img');
        img.src = post.photos[0];
        img.alt = post.title;
        img.loading = 'lazy';
        media.appendChild(img);
      } else {
        const ph = createEl('div', 'notice-card__placeholder');
        ph.appendChild(createEl('span', 'notice-card__placeholder-ref', post.referenceCode));
        ph.appendChild(createEl('strong', '', post.communityScope || 'Community Notice'));
        media.appendChild(ph);
      }
      card.appendChild(media);

      const body = createEl('div', 'notice-card__body');
      const top = createEl('div', 'notice-card__top');
      top.appendChild(createEl('span', 'ref-code', post.referenceCode));
      const badgeGroup = createEl('div', 'badge-group');
      for (const b of getPostBadges(post)) {
        badgeGroup.appendChild(createEl('span', `badge ${b.cls}`, b.label));
      }
      top.appendChild(badgeGroup);
      body.appendChild(top);

      body.appendChild(createEl('h3', 'notice-card__title', post.title));
      body.appendChild(createEl('p', 'notice-card__excerpt', post.description));

      const meta = createEl('div', 'notice-card__meta');
      if (post.category === 'for_sale') {
        meta.appendChild(
          createEl('div', 'notice-card__price', `${formatPrice(post.price)} · ${post.condition}`)
        );
      }
      meta.appendChild(createEl('div', '', `Location: ${post.location}`));
      meta.appendChild(createEl('div', '', `Sector: ${post.communityScope || 'Community'}`));
      body.appendChild(meta);
      card.appendChild(body);

      const footer = createEl('div', 'notice-card__footer');
      footer.appendChild(createEl('span', '', `${post.authorName} · ${formatDate(post.createdAt)}`));
      const commentTotal = Array.isArray(post.comments) ? post.comments.length : 0;
      footer.appendChild(
        createEl('span', '', `${commentTotal} ${commentTotal === 1 ? 'reply' : 'replies'}`)
      );
      card.appendChild(footer);

      grid.appendChild(card);
    }
  }

  async function loadConfigAndUser() {
    const [cfg, me] = await Promise.all([api('/api/config'), api('/api/auth/me')]);
    state.config = cfg;
    state.user = me.user;

    $('communityName').textContent = cfg.community.name;
    $('communitySubtitle').textContent = cfg.community.subtitle;
    $('communityTypeBadge').textContent = cfg.community.type.toUpperCase();
    $('currencySymbolLabel').textContent = cfg.community.currencySymbol;
    $('footerStackLabel').textContent =
      `Backend: ${cfg.stack.database} · Media: ${cfg.stack.storage} · Auth: ${cfg.stack.identity}`;

    const entraBtn = $('entraLoginBtn');
    const entraHint = $('entraHint');
    if (cfg.entraEnabled) {
      entraBtn.disabled = false;
      entraHint.textContent = 'Redirects securely to your Microsoft Entra External ID tenant.';
    } else {
      entraBtn.disabled = true;
      entraHint.textContent =
        'Entra External ID SSO activates automatically when ENTRA_* environment variables are set.';
    }

    renderUserControls();
  }

  async function loadPosts() {
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(state.filters)) {
      if (v && v !== 'all') params.set(k, v);
    }
    const data = await api(`/api/posts?${params.toString()}`);
    state.posts = data.posts;
    state.counts = data.counts;
    state.stats = data.stats;
    renderStatsAndCounts();
    renderNoticesGrid();
  }

  function renderDetailModal(post) {
    state.activePost = post;
    state.confirmDeletePostId = null;

    $('detailRefCode').textContent = post.referenceCode;
    const badgesEl = $('detailBadges');
    badgesEl.replaceChildren();
    for (const b of getPostBadges(post)) {
      badgesEl.appendChild(createEl('span', `badge ${b.cls}`, b.label));
    }

    $('detailTitle').textContent = post.title;
    $('detailAuthorLine').textContent =
      `Filed by ${post.authorName} (${post.authorAffiliation || 'Community Member'}) on ${formatDateTime(post.createdAt)}`;

    const gallery = $('detailGallery');
    gallery.replaceChildren();
    if (Array.isArray(post.photos) && post.photos.length > 0) {
      gallery.classList.remove('hidden');
      for (const src of post.photos) {
        const img = document.createElement('img');
        img.src = src;
        img.alt = post.title;
        img.addEventListener('click', () => {
          $('lightboxImg').src = src;
          $('lightboxModal').showModal();
        });
        gallery.appendChild(img);
      }
    } else {
      gallery.classList.add('hidden');
    }

    const ledger = $('detailMetaTable');
    ledger.replaceChildren();
    const rows = [
      ['Community Sector', post.communityScope || 'Community'],
      ['Location / Area', post.location],
      ['Contact Details', post.contactInfo || 'Reply via Notice Board'],
      ['Last Updated', formatDateTime(post.updatedAt)],
    ];
    if (post.category === 'announcement') {
      rows.push(['Priority', post.priority === 'urgent' ? 'Urgent Advisory' : 'Standard Notice']);
      if (post.effectiveDate) rows.push(['Effective Date', formatDate(post.effectiveDate)]);
    } else if (post.category === 'lost_found') {
      rows.push(['Report Type', post.lostFoundType === 'found' ? 'Found Item' : 'Lost Item']);
      rows.push(['Item Classification', post.itemCategory || 'Personal Property']);
      if (post.incidentDate) rows.push(['Date Lost / Found', formatDate(post.incidentDate)]);
    } else if (post.category === 'for_sale') {
      rows.push(['Asking Price', formatPrice(post.price)]);
      rows.push(['Condition', post.condition || 'Good']);
    }

    for (const [label, value] of rows) {
      const wrap = createEl('div', 'meta-ledger__item');
      wrap.appendChild(createEl('dt', '', label));
      wrap.appendChild(createEl('dd', '', value));
      ledger.appendChild(wrap);
    }

    $('detailDescription').textContent = post.description;

    // Owner / Admin Controls
    const ownerBar = $('detailOwnerActions');
    ownerBar.replaceChildren();
    const canManage =
      state.user && (state.user.role === 'admin' || state.user.id === post.authorId);
    if (canManage) {
      ownerBar.classList.remove('hidden');

      const editBtn = createEl('button', 'btn btn--secondary btn--sm', 'Edit Notice');
      editBtn.type = 'button';
      editBtn.addEventListener('click', () => openNoticeForm(post));
      ownerBar.appendChild(editBtn);

      if (post.category === 'lost_found') {
        const nextStatus = post.status === 'claimed' ? 'active' : 'claimed';
        const label = nextStatus === 'claimed' ? 'Mark as Claimed / Returned' : 'Reopen Notice';
        const statusBtn = createEl('button', 'btn btn--success btn--sm', label);
        statusBtn.type = 'button';
        statusBtn.addEventListener('click', () => updatePostStatus(post.id, { status: nextStatus }));
        ownerBar.appendChild(statusBtn);
      } else if (post.category === 'for_sale') {
        if (post.status !== 'reserved') {
          const resBtn = createEl('button', 'btn btn--secondary btn--sm', 'Mark Reserved');
          resBtn.type = 'button';
          resBtn.addEventListener('click', () => updatePostStatus(post.id, { status: 'reserved' }));
          ownerBar.appendChild(resBtn);
        }
        const nextStatus = post.status === 'sold' ? 'active' : 'sold';
        const soldBtn = createEl(
          'button',
          'btn btn--success btn--sm',
          nextStatus === 'sold' ? 'Mark as Sold' : 'Mark Available'
        );
        soldBtn.type = 'button';
        soldBtn.addEventListener('click', () => updatePostStatus(post.id, { status: nextStatus }));
        ownerBar.appendChild(soldBtn);
      } else if (post.category === 'announcement') {
        const nextStatus = post.status === 'archived' ? 'active' : 'archived';
        const archBtn = createEl(
          'button',
          'btn btn--secondary btn--sm',
          nextStatus === 'archived' ? 'Archive Notice' : 'Restore Active'
        );
        archBtn.type = 'button';
        archBtn.addEventListener('click', () => updatePostStatus(post.id, { status: nextStatus }));
        ownerBar.appendChild(archBtn);
      }

      if (state.user.role === 'admin') {
        const pinBtn = createEl(
          'button',
          'btn btn--secondary btn--sm',
          post.pinned ? 'Unpin Notice' : 'Pin Notice'
        );
        pinBtn.type = 'button';
        pinBtn.addEventListener('click', () =>
          updatePostStatus(post.id, { pinned: !post.pinned })
        );
        ownerBar.appendChild(pinBtn);
      }

      const delBtn = createEl('button', 'btn btn--danger btn--sm', 'Delete Notice');
      delBtn.type = 'button';
      delBtn.addEventListener('click', async () => {
        if (state.confirmDeletePostId !== post.id) {
          state.confirmDeletePostId = post.id;
          delBtn.textContent = 'Confirm Permanent Delete';
          return;
        }
        await deletePost(post.id);
      });
      ownerBar.appendChild(delBtn);
    } else {
      ownerBar.classList.add('hidden');
    }

    // Comments
    const comments = Array.isArray(post.comments) ? post.comments : [];
    $('commentCountLabel').textContent = comments.length;
    const list = $('commentsList');
    list.replaceChildren();

    if (!comments.length) {
      list.appendChild(createEl('p', 'muted', 'No inquiries or replies yet.'));
    } else {
      for (const c of comments) {
        const item = createEl('div', 'comment-item');
        const head = createEl('div', 'comment-item__head');
        const left = createEl('div');
        left.appendChild(createEl('strong', '', c.authorName));
        if (c.authorAffiliation) {
          left.appendChild(createEl('span', 'muted', ` · ${c.authorAffiliation}`));
        }
        if (c.authorRole === 'admin') {
          const adminTag = createEl('span', 'badge badge--announcement', 'Admin');
          adminTag.style.marginLeft = '6px';
          left.appendChild(adminTag);
        }
        head.appendChild(left);

        const right = createEl('div');
        right.style.display = 'flex';
        right.style.alignItems = 'center';
        right.style.gap = '8px';
        right.appendChild(createEl('span', 'muted', formatDateTime(c.createdAt)));

        const canDeleteComment =
          state.user &&
          (state.user.role === 'admin' ||
            state.user.id === c.authorId ||
            state.user.id === post.authorId);
        if (canDeleteComment) {
          const rmBtn = createEl('button', 'link-btn muted', 'Remove');
          rmBtn.type = 'button';
          rmBtn.addEventListener('click', () => deleteComment(post.id, c.id));
          right.appendChild(rmBtn);
        }
        head.appendChild(right);
        item.appendChild(head);
        item.appendChild(createEl('p', 'comment-item__body', c.body));
        list.appendChild(item);
      }
    }

    if (state.user) {
      $('commentForm').classList.remove('hidden');
      $('commentSignInPrompt').classList.add('hidden');
    } else {
      $('commentForm').classList.add('hidden');
      $('commentSignInPrompt').classList.remove('hidden');
    }
  }

  async function openNoticeDetail(postId) {
    try {
      const { post } = await api(`/api/posts/${encodeURIComponent(postId)}`);
      renderDetailModal(post);
      window.location.hash = `notice=${post.id}`;
      if (!$('detailModal').open) {
        $('detailModal').showModal();
      }
    } catch (err) {
      showToast(err.message);
    }
  }

  async function updatePostStatus(postId, payload) {
    try {
      const { post } = await api(`/api/posts/${encodeURIComponent(postId)}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      renderDetailModal(post);
      await loadPosts();
      showToast('Notice status updated.');
    } catch (err) {
      showToast(err.message);
    }
  }

  async function deletePost(postId) {
    try {
      await api(`/api/posts/${encodeURIComponent(postId)}`, { method: 'DELETE' });
      $('detailModal').close();
      history.replaceState(null, '', window.location.pathname);
      await loadPosts();
      showToast('Notice removed from registry.');
    } catch (err) {
      showToast(err.message);
    }
  }

  async function deleteComment(postId, commentId) {
    try {
      const { post } = await api(
        `/api/posts/${encodeURIComponent(postId)}/comments/${encodeURIComponent(commentId)}`,
        { method: 'DELETE' }
      );
      renderDetailModal(post);
      await loadPosts();
      showToast('Comment removed.');
    } catch (err) {
      showToast(err.message);
    }
  }

  function syncCategoryFormFields() {
    const cat = $('postCategory').value;
    $('announcementFields').classList.toggle('hidden', cat !== 'announcement');
    $('lostFoundFields').classList.toggle('hidden', cat !== 'lost_found');
    $('forSaleFields').classList.toggle('hidden', cat !== 'for_sale');
    $('adminPinRow').classList.toggle(
      'hidden',
      !(cat === 'announcement' && state.user?.role === 'admin')
    );
  }

  function renderPhotoPreviews() {
    const list = $('photoPreviewList');
    list.replaceChildren();

    state.retainedPhotos.forEach((url, idx) => {
      const box = createEl('div', 'photo-preview');
      const img = document.createElement('img');
      img.src = url;
      img.alt = 'Existing attachment';
      const rm = createEl('button', 'photo-preview__remove', '✕');
      rm.type = 'button';
      rm.title = 'Remove existing photo';
      rm.addEventListener('click', () => {
        state.retainedPhotos.splice(idx, 1);
        renderPhotoPreviews();
      });
      box.append(img, rm);
      list.appendChild(box);
    });

    state.selectedFiles.forEach((file, idx) => {
      const box = createEl('div', 'photo-preview');
      const img = document.createElement('img');
      const objUrl = URL.createObjectURL(file);
      img.src = objUrl;
      img.alt = file.name;
      img.onload = () => URL.revokeObjectURL(objUrl);
      const rm = createEl('button', 'photo-preview__remove', '✕');
      rm.type = 'button';
      rm.title = 'Remove selected photo';
      rm.addEventListener('click', () => {
        state.selectedFiles.splice(idx, 1);
        renderPhotoPreviews();
      });
      box.append(img, rm);
      list.appendChild(box);
    });
  }

  function addFilesToSelection(fileList) {
    const incoming = Array.from(fileList || []);
    for (const f of incoming) {
      if (state.retainedPhotos.length + state.selectedFiles.length >= 4) {
        showAlert($('formError'), 'Maximum of 4 photos allowed per notice.');
        break;
      }
      if (f.size > 5 * 1024 * 1024) {
        showAlert($('formError'), `"${f.name}" exceeds the 5 MB file size limit.`);
        continue;
      }
      state.selectedFiles.push(f);
    }
    renderPhotoPreviews();
  }

  function openNoticeForm(post = null) {
    if (!state.user) {
      state.pendingActionAfterAuth = () => openNoticeForm(null);
      openAuthModal('login');
      return;
    }

    showAlert($('formError'), '');
    $('noticeForm').reset();
    state.selectedFiles = [];
    state.editingPostId = post ? post.id : null;
    state.retainedPhotos = post && Array.isArray(post.photos) ? [...post.photos] : [];

    $('formModalTitle').textContent = post
      ? `Edit Notice (${post.referenceCode})`
      : 'File New Community Notice';
    $('submitNoticeBtn').textContent = post ? 'Save Changes' : 'Publish Notice';

    if (post) {
      $('postCategory').value = post.category;
      $('postCategory').disabled = true;
      $('postScope').value = post.communityScope || 'Barangay';
      $('postTitle').value = post.title || '';
      $('postLocation').value = post.location || '';
      $('postContact').value = post.contactInfo || '';
      $('postDescription').value = post.description || '';
      if (post.category === 'announcement') {
        $('postPriority').value = post.priority || 'standard';
        $('postEffectiveDate').value = post.effectiveDate || '';
        $('postPinned').checked = Boolean(post.pinned);
      } else if (post.category === 'lost_found') {
        $('postLostFoundType').value = post.lostFoundType || 'lost';
        $('postItemCategory').value = post.itemCategory || '';
        $('postIncidentDate').value = post.incidentDate || '';
      } else if (post.category === 'for_sale') {
        $('postPrice').value = post.price ?? '';
        $('postCondition').value = post.condition || 'Good';
      }
    } else {
      $('postCategory').disabled = false;
      $('postCategory').value =
        state.filters.category !== 'all' ? state.filters.category : 'announcement';
      $('postIncidentDate').value = new Date().toISOString().slice(0, 10);
    }

    syncCategoryFormFields();
    renderPhotoPreviews();
    $('noticeFormModal').showModal();
  }

  function openAuthModal(tab = 'login') {
    showAlert($('authError'), '');
    const isLogin = tab === 'login';
    $('tabSignIn').classList.toggle('is-active', isLogin);
    $('tabRegister').classList.toggle('is-active', !isLogin);
    $('loginForm').classList.toggle('hidden', !isLogin);
    $('registerForm').classList.toggle('hidden', isLogin);
    if (!$('authModal').open) {
      $('authModal').showModal();
    }
  }

  async function handleAuthSuccess(user) {
    state.user = user;
    renderUserControls();
    $('authModal').close();
    if (state.activePost && $('detailModal').open) {
      renderDetailModal(state.activePost);
    }
    showToast(`Signed in as ${user.name}`);
    if (typeof state.pendingActionAfterAuth === 'function') {
      const fn = state.pendingActionAfterAuth;
      state.pendingActionAfterAuth = null;
      fn();
    }
  }

  async function handleLogout() {
    await api('/api/auth/logout', { method: 'POST' });
    state.user = null;
    renderUserControls();
    if (state.activePost && $('detailModal').open) {
      renderDetailModal(state.activePost);
    }
    showToast('Signed out.');
  }

  async function openSystemModal() {
    try {
      const health = await api('/api/health');
      const ledger = $('stackLedger');
      ledger.replaceChildren();
      const entries = [
        ['Web Hosting Layer', `Azure App Service (${health.stack.appService})`],
        ['Database Engine', health.stack.database],
        ['Photo Storage', health.stack.storage],
        ['Identity Provider', health.stack.identity],
      ];
      for (const [k, v] of entries) {
        const item = createEl('div', 'meta-ledger__item');
        item.appendChild(createEl('dt', '', k));
        item.appendChild(createEl('dd', '', v));
        ledger.appendChild(item);
      }
      $('systemModal').showModal();
    } catch (err) {
      showToast(err.message);
    }
  }

  function bindEvents() {
    $('currentDateLabel').textContent = new Date().toLocaleDateString('en-US', {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });

    document.querySelectorAll('[data-close-modal]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-close-modal');
        $(id)?.close();
        if (id === 'detailModal') {
          history.replaceState(null, '', window.location.pathname);
        }
      });
    });

    $('newNoticeBtn').addEventListener('click', () => openNoticeForm(null));
    $('systemStatusBtn').addEventListener('click', openSystemModal);
    $('commentSignInBtn').addEventListener('click', () => openAuthModal('login'));

    // Category Tabs
    document.querySelectorAll('.tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        document.querySelectorAll('.tab').forEach((t) => {
          t.classList.remove('is-active');
          t.setAttribute('aria-selected', 'false');
        });
        tab.classList.add('is-active');
        tab.setAttribute('aria-selected', 'true');
        state.filters.category = tab.dataset.category;
        $('lostFoundTypeFilter').classList.toggle(
          'hidden',
          state.filters.category !== 'lost_found'
        );
        if (state.filters.category !== 'lost_found') {
          state.filters.lostFoundType = 'all';
          $('lostFoundTypeFilter').value = 'all';
        }
        loadPosts();
      });
    });

    let searchTimer;
    $('searchInput').addEventListener('input', (e) => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        state.filters.q = e.target.value.trim();
        loadPosts();
      }, 200);
    });

    $('lostFoundTypeFilter').addEventListener('change', (e) => {
      state.filters.lostFoundType = e.target.value;
      loadPosts();
    });
    $('scopeFilter').addEventListener('change', (e) => {
      state.filters.scope = e.target.value;
      loadPosts();
    });
    $('statusFilter').addEventListener('change', (e) => {
      state.filters.status = e.target.value;
      loadPosts();
    });
    $('sortFilter').addEventListener('change', (e) => {
      state.filters.sort = e.target.value;
      loadPosts();
    });

    $('resetFiltersBtn').addEventListener('click', () => {
      state.filters = {
        category: 'all',
        status: 'all',
        lostFoundType: 'all',
        scope: 'all',
        q: '',
        sort: 'pinned_newest',
      };
      $('searchInput').value = '';
      $('scopeFilter').value = 'all';
      $('statusFilter').value = 'all';
      $('sortFilter').value = 'pinned_newest';
      $('lostFoundTypeFilter').value = 'all';
      $('lostFoundTypeFilter').classList.add('hidden');
      document.querySelectorAll('.tab').forEach((t) => {
        const active = t.dataset.category === 'all';
        t.classList.toggle('is-active', active);
        t.setAttribute('aria-selected', active ? 'true' : 'false');
      });
      loadPosts();
    });

    // Notice Form
    $('postCategory').addEventListener('change', syncCategoryFormFields);

    const dropzone = $('photoDropzone');
    const fileInput = $('postPhotosInput');
    dropzone.addEventListener('click', () => fileInput.click());
    dropzone.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        fileInput.click();
      }
    });
    fileInput.addEventListener('change', (e) => {
      addFilesToSelection(e.target.files);
      fileInput.value = '';
    });
    dropzone.addEventListener('dragover', (e) => {
      e.preventDefault();
      dropzone.classList.add('is-dragover');
    });
    dropzone.addEventListener('dragleave', () => dropzone.classList.remove('is-dragover'));
    dropzone.addEventListener('drop', (e) => {
      e.preventDefault();
      dropzone.classList.remove('is-dragover');
      addFilesToSelection(e.dataTransfer.files);
    });

    $('noticeForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      showAlert($('formError'), '');
      const btn = $('submitNoticeBtn');
      btn.disabled = true;

      try {
        const fd = new FormData();
        const cat = $('postCategory').value;
        fd.append('category', cat);
        fd.append('communityScope', $('postScope').value);
        fd.append('title', $('postTitle').value.trim());
        fd.append('location', $('postLocation').value.trim());
        fd.append('contactInfo', $('postContact').value.trim());
        fd.append('description', $('postDescription').value.trim());

        if (cat === 'announcement') {
          fd.append('priority', $('postPriority').value);
          fd.append('effectiveDate', $('postEffectiveDate').value);
          if (state.user?.role === 'admin') {
            fd.append('pinned', String($('postPinned').checked));
          }
        } else if (cat === 'lost_found') {
          fd.append('lostFoundType', $('postLostFoundType').value);
          fd.append('itemCategory', $('postItemCategory').value.trim());
          fd.append('incidentDate', $('postIncidentDate').value);
        } else if (cat === 'for_sale') {
          fd.append('price', $('postPrice').value);
          fd.append('condition', $('postCondition').value);
        }

        if (state.editingPostId) {
          fd.append('retainedPhotos', JSON.stringify(state.retainedPhotos));
        }
        for (const file of state.selectedFiles) {
          fd.append('photos', file);
        }

        const isEdit = Boolean(state.editingPostId);
        const endpoint = isEdit
          ? `/api/posts/${encodeURIComponent(state.editingPostId)}`
          : '/api/posts';
        const { post } = await api(endpoint, {
          method: isEdit ? 'PATCH' : 'POST',
          body: fd,
        });

        $('noticeFormModal').close();
        await loadPosts();
        if (isEdit && $('detailModal').open) {
          renderDetailModal(post);
        }
        showToast(isEdit ? 'Notice updated.' : `Notice ${post.referenceCode} published.`);
      } catch (err) {
        showAlert($('formError'), err.message);
      } finally {
        btn.disabled = false;
      }
    });

    // Comments
    $('commentForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!state.activePost) return;
      const input = $('commentInput');
      const body = input.value.trim();
      if (body.length < 2) return;

      try {
        const { post } = await api(
          `/api/posts/${encodeURIComponent(state.activePost.id)}/comments`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ body }),
          }
        );
        input.value = '';
        renderDetailModal(post);
        await loadPosts();
        showToast('Reply posted.');
      } catch (err) {
        showToast(err.message);
      }
    });

    // Print & Copy Link
    $('printNoticeBtn').addEventListener('click', () => window.print());
    $('copyLinkBtn').addEventListener('click', async () => {
      if (!state.activePost) return;
      const url = `${window.location.origin}/#notice=${state.activePost.id}`;
      try {
        await navigator.clipboard.writeText(url);
        showToast('Reference link copied to clipboard.');
      } catch {
        showToast(url);
      }
    });

    // Auth Modal
    $('tabSignIn').addEventListener('click', () => openAuthModal('login'));
    $('tabRegister').addEventListener('click', () => openAuthModal('register'));

    $('entraLoginBtn').addEventListener('click', () => {
      window.location.href = '/api/auth/entra/login';
    });

    async function submitLogin(email, password) {
      showAlert($('authError'), '');
      try {
        const { user } = await api('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password }),
        });
        await handleAuthSuccess(user);
      } catch (err) {
        showAlert($('authError'), err.message);
      }
    }

    $('loginForm').addEventListener('submit', (e) => {
      e.preventDefault();
      submitLogin($('loginEmail').value.trim(), $('loginPassword').value);
    });

    $('demoResidentBtn').addEventListener('click', () => {
      submitLogin('resident@community.local', 'Resident123!');
    });
    $('demoAdminBtn').addEventListener('click', () => {
      submitLogin('admin@community.local', 'Admin123!');
    });

    $('registerForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      showAlert($('authError'), '');
      try {
        const { user } = await api('/api/auth/register', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: $('regName').value.trim(),
            affiliation: $('regAffiliation').value.trim(),
            email: $('regEmail').value.trim(),
            password: $('regPassword').value,
          }),
        });
        await handleAuthSuccess(user);
      } catch (err) {
        showAlert($('authError'), err.message);
      }
    });
  }

  async function init() {
    bindEvents();

    const params = new URLSearchParams(window.location.search);
    if (params.get('authError')) {
      showAlert($('globalAlert'), params.get('authError'));
      $('globalAlert').classList.add('alert--error');
    }

    try {
      await loadConfigAndUser();
      await loadPosts();

      if (window.location.hash.startsWith('#notice=')) {
        const id = window.location.hash.slice('#notice='.length);
        if (id) openNoticeDetail(id);
      }
    } catch (err) {
      showAlert($('globalAlert'), err.message);
      $('globalAlert').classList.add('alert--error');
    }
  }

  init();
})();
