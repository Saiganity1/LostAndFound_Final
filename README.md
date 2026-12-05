# Community Bulletin Board & Lost and Found

A formal community notice board, lost & found registry, and resident marketplace designed for **Barangay**, **Campus**, and **Condominium** communities. Built on Node.js & Express with native integration for the **Microsoft Azure Stack** and seamless local fallbacks for immediate zero-config execution.

## Architecture & Azure Stack Mapping

| Layer | Azure Service | Local Development Fallback | Implementation |
| --- | --- | --- | --- |
| **Web Frontend & Backend** | Azure App Service | Local Node.js (`npm start`) | [server.js](server.js), [src/app.js](src/app.js), [public/](public/) |
| **Posts & Comments Database** | Azure Cosmos DB (`@azure/cosmos`) | Atomic JSON Store (`data/db.json`) | [src/services/dataStore.js](src/services/dataStore.js) |
| **Photo Storage** | Azure Blob Storage (`@azure/storage-blob`) | Local Disk (`uploads/`) | [src/services/blobStore.js](src/services/blobStore.js) |
| **User Sign-ups & Logins** | Microsoft Entra External ID (`@azure/msal-node`) | Scrypt + Signed HttpOnly Session | [src/services/authService.js](src/services/authService.js) |

## Features

- **Three Formal Notice Categories**:
  - **Announcements / Advisories**: Standard or Urgent priority, effective dates, official badge, and administrator pinning.
  - **Lost & Found Registry**: Lost vs. Found classification, item category, incident date, location, and `Claimed / Returned` resolution workflow.
  - **Items for Sale**: Asking price, item condition (`New`, `Like New`, `Good`, `Fair`), and `Available` / `Reserved` / `Sold` status management.
- **Photo Uploads**: Up to 4 photos per notice (JPEG, PNG, WebP, GIF; max 5 MB each) validated by file magic bytes and served securely via `/api/media/:key`.
- **Official Inquiries & Comments**: Authenticated residents/members can post inquiries and replies on any notice; authors and administrators can moderate comments.
- **Search, Filtering & Print-Ready Notice Slips**: Live keyword and reference number (`NTC-YYYY-XXXX`) search, category/sector/status filters, deep-linked notice URLs (`#notice=<id>`), and clean `@media print` notice slips.

## Quick Start (Local Mode)

```bash
npm install
npm start
```

Open `http://localhost:3000`.

### Demo Accounts (Seeded on Empty Database)

- **Community Administrator**: `admin@community.local` / `Admin123!`
- **Resident Member**: `resident@community.local` / `Resident123!`

You can also register a brand-new account directly in the Sign In / Register dialog.

## Running Automated Tests

```bash
npm test
```

## Deploying to Azure App Service

1. Provision **Azure App Service** (Node 18+ or 22 LTS), **Azure Cosmos DB for NoSQL**, **Azure Storage Account** (Blob), and **Microsoft Entra External ID** app registration.
2. Copy `.env.example` values into **App Service → Settings → Environment variables**:
   - `NODE_ENV=production`
   - `SESSION_SECRET=<long-random-secret>`
   - `COSMOS_ENDPOINT`, `COSMOS_KEY`, `COSMOS_DATABASE_ID`, `COSMOS_POSTS_CONTAINER`, `COSMOS_USERS_CONTAINER`
   - `AZURE_STORAGE_CONNECTION_STRING`, `AZURE_STORAGE_CONTAINER`
   - `ENTRA_AUTHORITY`, `ENTRA_CLIENT_ID`, `ENTRA_CLIENT_SECRET`, `ENTRA_REDIRECT_URI` (pointing to `https://<your-app>.azurewebsites.net/api/auth/entra/callback`)
3. Deploy the repository (`az webapp up` or GitHub Actions). App Service automatically runs `npm start`.
