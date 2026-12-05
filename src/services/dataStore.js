'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { CosmosClient } = require('@azure/cosmos');
const { hashPassword } = require('./authService');

/**
 * Generate initial formal sample data when starting with an empty database.
 */
function buildSeedData() {
  const now = Date.now();
  const hoursAgo = (h) => new Date(now - h * 3600 * 1000).toISOString();

  const adminId = 'usr-admin-001';
  const residentId = 'usr-resident-002';
  const campusId = 'usr-campus-003';

  const users = [
    {
      id: adminId,
      name: 'Hon. Elena Mendoza',
      email: 'admin@community.local',
      passwordHash: hashPassword('Admin123!'),
      affiliation: 'Community Administration Office',
      role: 'admin',
      authProvider: 'local',
      createdAt: hoursAgo(240),
    },
    {
      id: residentId,
      name: 'Marco Villanueva',
      email: 'resident@community.local',
      passwordHash: hashPassword('Resident123!'),
      affiliation: 'Tower B · Unit 408',
      role: 'member',
      authProvider: 'local',
      createdAt: hoursAgo(180),
    },
    {
      id: campusId,
      name: 'Clarisse Santos',
      email: 'clarisse@community.local',
      passwordHash: hashPassword('Resident123!'),
      affiliation: 'College of Engineering · Rm 204',
      role: 'member',
      authProvider: 'local',
      createdAt: hoursAgo(140),
    },
  ];

  const posts = [
    {
      id: 'post-seed-001',
      referenceCode: 'NTC-2026-0001',
      category: 'announcement',
      communityScope: 'Barangay / Condominium',
      title: 'Scheduled Water Cistern Maintenance & Backup Power Test',
      description:
        'Please be advised that the Facilities & Engineering Office will conduct semi-annual cistern cleaning and emergency generator load testing on Saturday from 08:00 AM to 01:00 PM.\n\nWater pressure may fluctuate intermittently across Floors 1–12 and Adjacent Annexes. Residents are encouraged to store sufficient water ahead of the maintenance window. Emergency hotline remains active at Local 104.',
      location: 'Main Pump Room & Towers A–B',
      contactInfo: 'adminoffice@community.local · Local 104',
      status: 'active',
      pinned: true,
      official: true,
      priority: 'urgent',
      effectiveDate: '2026-12-12',
      photos: ['/samples/barangay-advisory.svg'],
      authorId: adminId,
      authorName: 'Hon. Elena Mendoza',
      authorAffiliation: 'Community Administration Office',
      createdAt: hoursAgo(42),
      updatedAt: hoursAgo(42),
      comments: [
        {
          id: 'cmt-seed-001',
          authorId: residentId,
          authorName: 'Marco Villanueva',
          authorAffiliation: 'Tower B · Unit 408',
          body: 'Thank you for the advance notice. Will elevator access remain uninterrupted during the generator test?',
          createdAt: hoursAgo(36),
        },
        {
          id: 'cmt-seed-002',
          authorId: adminId,
          authorName: 'Hon. Elena Mendoza',
          authorAffiliation: 'Community Administration Office',
          body: 'Yes, Service Elevator 1 and Passenger Elevator 2 are connected to the primary transfer switch and will experience less than a 10-second changeover.',
          createdAt: hoursAgo(33),
        },
      ],
    },
    {
      id: 'post-seed-002',
      referenceCode: 'NTC-2026-0002',
      category: 'lost_found',
      communityScope: 'Campus',
      lostFoundType: 'lost',
      itemCategory: 'Keys & Access Cards',
      incidentDate: '2026-12-04',
      title: 'Lost: Silver Keyring with Blue Condo/Campus RFID Tag',
      description:
        'Misplaced a set of three brass keys attached to a matte-silver carabiner and a navy-blue RFID access fob between the Main Library steps and the East Courtyard walkway around 4:30 PM.\n\nIf located, kindly leave it at the Security Desk or reply directly to this notice. A modest token of appreciation awaits.',
      location: 'Main Library Steps → East Courtyard',
      contactInfo: 'Security Desk / Reply via Notice Board',
      status: 'active',
      pinned: false,
      official: false,
      photos: ['/samples/lost-keys.svg'],
      authorId: campusId,
      authorName: 'Clarisse Santos',
      authorAffiliation: 'College of Engineering · Rm 204',
      createdAt: hoursAgo(18),
      updatedAt: hoursAgo(18),
      comments: [
        {
          id: 'cmt-seed-003',
          authorId: residentId,
          authorName: 'Marco Villanueva',
          authorAffiliation: 'Tower B · Unit 408',
          body: 'I saw the courtyard roving guard checking near the benches around 5 PM—worth checking Logbook #2 at the East Gate Guardhouse.',
          createdAt: hoursAgo(12),
        },
      ],
    },
    {
      id: 'post-seed-003',
      referenceCode: 'NTC-2026-0003',
      category: 'lost_found',
      communityScope: 'Barangay / Condominium',
      lostFoundType: 'found',
      itemCategory: 'Identification & Wallet',
      incidentDate: '2026-12-05',
      title: 'Found: Tan Leather Cardholder near South Pavilion',
      description:
        'Found a slim tan leather cardholder containing a transit card and a library card (initials R.M.) on the bench beside the South Pavilion mailroom.\n\nItem has been turned over to the Administration & Security Desk for safekeeping. Owner may claim upon presenting matching identification.',
      location: 'South Pavilion Mailroom Bench',
      contactInfo: 'Admin & Security Front Desk (Mon–Sun, 7 AM–9 PM)',
      status: 'active',
      pinned: false,
      official: false,
      photos: ['/samples/found-id.svg'],
      authorId: residentId,
      authorName: 'Marco Villanueva',
      authorAffiliation: 'Tower B · Unit 408',
      createdAt: hoursAgo(6),
      updatedAt: hoursAgo(6),
      comments: [],
    },
    {
      id: 'post-seed-004',
      referenceCode: 'NTC-2026-0004',
      category: 'for_sale',
      communityScope: 'Campus / Condominium',
      price: 2800,
      condition: 'Like New',
      title: 'Solid Ash Study Desk (120×60 cm) with Cable Tray',
      description:
        'Selling a sturdy minimalist study desk in natural ash finish with steel frame and under-desk cable management tray. Purchased 6 months ago; zero scratches or wobble.\n\nIdeal for dormitory rooms or home offices. Pickup at Tower B Lobby (can disassemble legs for easy transport).',
      location: 'Tower B Ground Lobby',
      contactInfo: 'Marco V. · Reply via Notice Board',
      status: 'active',
      pinned: false,
      official: false,
      photos: ['/samples/study-desk.svg'],
      authorId: residentId,
      authorName: 'Marco Villanueva',
      authorAffiliation: 'Tower B · Unit 408',
      createdAt: hoursAgo(3),
      updatedAt: hoursAgo(3),
      comments: [],
    },
  ];

  return { users, posts };
}

/**
 * Unified repository supporting Azure Cosmos DB and local atomic JSON storage.
 */
function createDataStore(config) {
  let postsContainer = null;
  let usersContainer = null;
  let writeChain = Promise.resolve();

  async function readLocalDb() {
    try {
      const raw = await fs.promises.readFile(config.dataFilePath, 'utf8');
      const parsed = JSON.parse(raw);
      return {
        users: Array.isArray(parsed.users) ? parsed.users : [],
        posts: Array.isArray(parsed.posts) ? parsed.posts : [],
      };
    } catch (err) {
      if (err.code === 'ENOENT') {
        return null;
      }
      throw err;
    }
  }

  function writeLocalDb(data) {
    // Serialize writes and use temp-file rename to prevent partial JSON corruption.
    const next = writeChain.then(async () => {
      await fs.promises.mkdir(path.dirname(config.dataFilePath), { recursive: true });
      const tmpPath = `${config.dataFilePath}.${crypto.randomUUID()}.tmp`;
      await fs.promises.writeFile(tmpPath, JSON.stringify(data, null, 2), 'utf8');
      await fs.promises.rename(tmpPath, config.dataFilePath);
    });
    writeChain = next.catch(() => {});
    return next;
  }

  async function init({ seed = true } = {}) {
    if (config.cosmos.enabled) {
      const client = new CosmosClient({
        endpoint: config.cosmos.endpoint,
        key: config.cosmos.key,
      });
      const { database } = await client.databases.createIfNotExists({
        id: config.cosmos.databaseId,
      });
      const postsRes = await database.containers.createIfNotExists({
        id: config.cosmos.postsContainerId,
        partitionKey: { paths: ['/id'] },
      });
      const usersRes = await database.containers.createIfNotExists({
        id: config.cosmos.usersContainerId,
        partitionKey: { paths: ['/id'] },
      });
      postsContainer = postsRes.container;
      usersContainer = usersRes.container;

      if (seed) {
        const { resources: existingPosts } = await postsContainer.items
          .query('SELECT TOP 1 c.id FROM c')
          .fetchAll();
        const { resources: existingUsers } = await usersContainer.items
          .query('SELECT TOP 1 c.id FROM c')
          .fetchAll();

        if (existingPosts.length === 0 && existingUsers.length === 0) {
          const seedData = buildSeedData();
          for (const user of seedData.users) {
            await usersContainer.items.create(user);
          }
          for (const post of seedData.posts) {
            await postsContainer.items.create(post);
          }
        }
      }
      return;
    }

    const existing = await readLocalDb();
    if (!existing) {
      const initial = seed ? buildSeedData() : { users: [], posts: [] };
      await writeLocalDb(initial);
    }
  }

  async function getAllUsers() {
    if (usersContainer) {
      const { resources } = await usersContainer.items.query('SELECT * FROM c').fetchAll();
      return resources;
    }
    const db = (await readLocalDb()) || { users: [], posts: [] };
    return db.users;
  }

  async function getUserById(id) {
    if (!id) return null;
    if (usersContainer) {
      try {
        const { resource } = await usersContainer.item(id, id).read();
        return resource || null;
      } catch (err) {
        if (err.code === 404) return null;
        throw err;
      }
    }
    const db = (await readLocalDb()) || { users: [], posts: [] };
    return db.users.find((u) => u.id === id) || null;
  }

  async function getUserByEmail(email) {
    const normalized = String(email || '').trim().toLowerCase();
    if (!normalized) return null;
    if (usersContainer) {
      const { resources } = await usersContainer.items
        .query({
          query: 'SELECT * FROM c WHERE LOWER(c.email) = @email',
          parameters: [{ name: '@email', value: normalized }],
        })
        .fetchAll();
      return resources[0] || null;
    }
    const db = (await readLocalDb()) || { users: [], posts: [] };
    return db.users.find((u) => u.email.toLowerCase() === normalized) || null;
  }

  async function createUser(user) {
    if (usersContainer) {
      const { resource } = await usersContainer.items.create(user);
      return resource;
    }
    const db = (await readLocalDb()) || { users: [], posts: [] };
    db.users.push(user);
    await writeLocalDb(db);
    return user;
  }

  async function upsertExternalUser({ externalId, email, name, affiliation }) {
    const normalizedEmail = email.trim().toLowerCase();
    const existing = await getUserByEmail(normalizedEmail);
    if (existing) {
      const updated = {
        ...existing,
        name: name || existing.name,
        externalId,
        authProvider: 'entra-external-id',
      };
      if (usersContainer) {
        const { resource } = await usersContainer.item(existing.id, existing.id).replace(updated);
        return resource;
      }
      const db = (await readLocalDb()) || { users: [], posts: [] };
      const idx = db.users.findIndex((u) => u.id === existing.id);
      if (idx !== -1) db.users[idx] = updated;
      await writeLocalDb(db);
      return updated;
    }

    const newUser = {
      id: `usr-${crypto.randomUUID()}`,
      externalId,
      name,
      email: normalizedEmail,
      affiliation: affiliation || 'Verified Community Member',
      role: 'member',
      authProvider: 'entra-external-id',
      createdAt: new Date().toISOString(),
    };
    return createUser(newUser);
  }

  async function getAllPosts() {
    if (postsContainer) {
      const { resources } = await postsContainer.items
        .query('SELECT * FROM c ORDER BY c.createdAt DESC')
        .fetchAll();
      return resources;
    }
    const db = (await readLocalDb()) || { users: [], posts: [] };
    return [...db.posts];
  }

  async function getPostById(id) {
    if (!id) return null;
    if (postsContainer) {
      try {
        const { resource } = await postsContainer.item(id, id).read();
        return resource || null;
      } catch (err) {
        if (err.code === 404) return null;
        throw err;
      }
    }
    const db = (await readLocalDb()) || { users: [], posts: [] };
    return db.posts.find((p) => p.id === id) || null;
  }

  async function nextReferenceCode() {
    const year = new Date().getFullYear();
    const prefix = `NTC-${year}-`;
    const posts = await getAllPosts();
    let maxSeq = 0;
    for (const p of posts) {
      if (typeof p.referenceCode === 'string' && p.referenceCode.startsWith(prefix)) {
        const seq = Number.parseInt(p.referenceCode.slice(prefix.length), 10);
        if (Number.isFinite(seq) && seq > maxSeq) maxSeq = seq;
      }
    }
    return `${prefix}${String(maxSeq + 1).padStart(4, '0')}`;
  }

  async function createPost(postData) {
    const referenceCode = postData.referenceCode || (await nextReferenceCode());
    const record = {
      ...postData,
      id: postData.id || `post-${crypto.randomUUID()}`,
      referenceCode,
      comments: Array.isArray(postData.comments) ? postData.comments : [],
    };
    if (postsContainer) {
      const { resource } = await postsContainer.items.create(record);
      return resource;
    }
    const db = (await readLocalDb()) || { users: [], posts: [] };
    db.posts.unshift(record);
    await writeLocalDb(db);
    return record;
  }

  async function updatePost(id, updater) {
    const existing = await getPostById(id);
    if (!existing) return null;

    const updated = typeof updater === 'function' ? updater(existing) : { ...existing, ...updater };
    if (postsContainer) {
      const { resource } = await postsContainer.item(id, id).replace(updated);
      return resource;
    }
    const db = (await readLocalDb()) || { users: [], posts: [] };
    const idx = db.posts.findIndex((p) => p.id === id);
    if (idx === -1) return null;
    db.posts[idx] = updated;
    await writeLocalDb(db);
    return updated;
  }

  async function deletePost(id) {
    if (postsContainer) {
      try {
        await postsContainer.item(id, id).delete();
        return true;
      } catch (err) {
        if (err.code === 404) return false;
        throw err;
      }
    }
    const db = (await readLocalDb()) || { users: [], posts: [] };
    const idx = db.posts.findIndex((p) => p.id === id);
    if (idx === -1) return false;
    db.posts.splice(idx, 1);
    await writeLocalDb(db);
    return true;
  }

  return {
    provider: config.cosmos.enabled ? 'azure-cosmos-db' : 'local-json',
    init,
    getAllUsers,
    getUserById,
    getUserByEmail,
    createUser,
    upsertExternalUser,
    getAllPosts,
    getPostById,
    createPost,
    updatePost,
    deletePost,
  };
}

module.exports = { createDataStore };
