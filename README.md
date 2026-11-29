> **Implementation & Verification Status**: Current architecture, verified test results, and operational procedures are documented in the [Project Audit](docs/PROJECT_AUDIT.md), [Implementation Report](docs/IMPLEMENTATION_REPORT.md), and [Deployment Guide](docs/DEPLOYMENT.md).

# Food Distribution Platform (FoodShare)

A full-stack web application connecting commercial food donors (restaurants, bakeries, caterers, grocery stores) with local non-profits, shelters, soup kitchens, and community recipients. The platform orchestrates surplus food discovery, atomic reservation claiming, scheduled pickup coordination, and community food requests to eliminate edible food waste and alleviate local food insecurity.

---

## Table of Contents

- [Overview](#overview)
- [Key Features](#key-features)
- [Screenshots & Visuals](#screenshots--visuals)
- [Technology Stack](#technology-stack)
- [System Architecture](#system-architecture)
- [Repository Structure](#repository-structure)
- [Prerequisites](#prerequisites)
- [Installation & Local Setup](#installation--local-setup)
- [Environment Variables](#environment-variables)
- [Available Scripts](#available-scripts)
- [Testing & Quality Verification](#testing--quality-verification)
- [API Reference](#api-reference)
- [Security & Hardening](#security--hardening)
- [Docker & Production Deployment](#docker--production-deployment)
- [Known Limitations](#known-limitations)
- [Contributing](#contributing)
- [License & Acknowledgments](#license--acknowledgments)

---

## Overview

### The Problem
Commercial food establishments routinely produce edible, high-quality surplus food. Due to logistical barriers—unpredictable donation timing, lack of allergen safety metadata, communication overhead, and the risk of double-allocation—millions of tons of wholesome food are discarded into landfills, generating potent greenhouse gases while vulnerable community members experience food scarcity.

### The Solution
The **Food Distribution Platform** bridges this coordination gap with:
- **Verified Donor & Recipient Lifecycles**: Role-based portals tailored specifically for commercial food donors and verified community recipients.
- **Race-Condition-Free Reservation**: Atomic MongoDB operations ensuring that donations cannot be double-claimed or erroneously transitioned.
- **Transparent Scheduling & Safety**: Explicit pickup time windows, food category classification, and allergen disclosure.
- **Direct Participant Coordination**: Privacy-scoped contact disclosure revealing phone numbers and pickup details exclusively to confirmed participants.
- **Real-Time Notification Inbox**: Durable, authenticated in-app messaging paired with live WebSocket updates and optional email/SMS dispatches.

---

## Key Features

### 🍲 Donor Workflow
- **Comprehensive Listing Creation**: Specify food title, description, category (Cooked Meals, Bakery, Produce, Dairy, Canned Goods, Packaged), quantity with fractional support (minimum 0.1), units (servings, kg, lbs, items, boxes), allergens, preparation timestamp, expiry timestamp, and pickup window (start and end times).
- **Secure Image Uploads**: Multi-part image upload with MIME and magic-byte file signature validation to prevent malicious uploads.
- **Location & Geocoding.** The optional Google geocoder resolves addresses on creation and address edits. Listings without usable coordinates remain accessible through the food feed.
- **Conditional Listing Management.** Donors can edit available listings and cancel listings before pickup. State and ownership checks are atomic.
- **Donor Analytics & History**: Dashboard tracking historical donation volume, completion rates, and status progression (`available` &rarr; `claimed` &rarr; `picked-up` &rarr; `completed`).

### 🤝 Recipient & Shelter Workflow
- **Searchable Food Feed.** Browse food by submitted keyword, category, status and page.
- **Geospatial Radius Discovery.** The Leaflet map uses OpenStreetMap tiles and can filter available listings around a browser-provided or previously saved location.
- **Atomic Reservation Claiming**: High-concurrency claim mechanism preventing race conditions between simultaneous claimants.
- **Pickup Coordination Board (`/volunteers`)**: Centralized coordination dashboard for recipients to review active claims, navigate to pickup locations, access donor contact details, and mark donations as physically picked up and completed.
- **Community Food Requests (`/requests`).** Recipients and shelters can post specific community needs. Donors can commit supplies, and either participant can reopen an unfulfilled commitment.

### Volunteer Delivery
- Approved volunteers set their availability, service radius, transportation and carrying limits. The delivery dashboard recommends matching tasks and keeps assignment history.
- A recipient can request a volunteer from a claimed donation. Pickup and drop-off use separate confirmation codes. Participants can message each other and view the volunteer’s latest shared position during the task.
- Volunteer workflows and rollout requirements are documented in the [logistics report](docs/v2/08_VOLUNTEER_AND_LOGISTICS.md).

### 🛡️ Administrative Governance
- **Platform Telemetry (`/admin`)**: Real-time overview of active donors, active recipients, total listings, completed pickups, and aggregate platform success rates.
- **User Account Moderation**: Review paginated user profiles, search accounts, and toggle user active/inactive status with immediate session and socket revocation.
- **Donation Oversight**: Administrative search, full inspection, and listing deletion with automatic notifications dispatched to affected participants.
- **Pickup Reminders.** An administrator can trigger reminders through the API. The response reports provider acceptance by channel.
- **Operator-Only Provisioning**: Dedicated CLI command (`npm run admin:create`) ensures administrative accounts cannot be created via public self-registration.

### 🔔 Real-Time & Notification Services
- **Authenticated WebSocket Connections**: Socket.IO connections authenticated via JWT, placing users into secure private rooms (`user-<id>`) and role channels (`role-<role>`).
- **Notification Inbox (`/notifications`).** Paginated in-app notifications for claims, pickups, completions, cancellations, requests and administrative removals, with a total unread count and 90-day retention.
- **Optional Email & SMS Dispatch.** SMTP sends welcome mail, subscribed listing alerts, donor claim updates and manual reminders. Twilio sends opted-in donor claim updates and claimant pickup reminders. Listing email respects the saved radius when both locations are known.

### ⚠️ Honest Identification of Unsupported & Incomplete Features
In accordance with the repository's [Implementation Report](docs/IMPLEMENTATION_REPORT.md):
- **Inactive User Marketing Campaigns**: `POST /api/admin/reminders/inactive-users` returns `501 Not Implemented`.
- **Administrator recovery.** Administrators use the operator-managed recovery process. Donors and recipients can request a reset link.

---

## Screenshots & Visuals

### Public Landing Page & Discovery Preview
The landing page provides marketing messaging, real-time public telemetry, and immediate access to the public donation feed.

![FoodShare Landing Page & Public Discovery Preview](image.png)

### Additional Interface Views
> **TODO (Screenshots)**: The following high-resolution production captures will be added following upcoming visual asset audits:
> - `<!-- TODO: docs/images/donor-dashboard.png - Donor Listing & Analytics Portal -->`
> - `<!-- TODO: docs/images/recipient-map.png - Geospatial Leaflet Donation Discovery Map -->`
> - `<!-- TODO: docs/images/pickup-coordination.png - Participant Pickup & Status Tracking Board -->`
> - `<!-- TODO: docs/images/admin-panel.png - Administrator Platform Oversight & User Moderation -->`

---

## Technology Stack

| Layer | Technologies & Libraries | Purpose |
|---|---|---|
| **Frontend Framework** | React 19, React DOM 19, Vite 8 | Component-driven single-page app, development server and production build |
| **Routing & Navigation** | React Router DOM 7 (`7.7.1`) | Client-side routing with authenticated layout guards |
| **Styling & Design System** | Tailwind CSS 3 (`3.4.15`), Material-UI 7 (`7.3.1`) | Utility-first layouts, dark-mode glassmorphism, accessible components |
| **Mapping & Geospatial UI** | Leaflet (`1.9.4`), React-Leaflet (`5.0.0`) | Interactive maps and marker rendering (local CSS bundled) |
| **HTTP & Real-Time Client** | Axios (`1.11.0`), Socket.IO Client (`4.8.3`) | RESTful API requests, automatic token refresh queue, live socket events |
| **Date & Form Utilities** | date-fns (`2.30.0`), `@mui/x-date-pickers` (`7.29.4`) | Pickup window scheduling, ISO date formatting, and validation |
| **Backend Runtime** | Node.js 22 LTS, Express 5 | RESTful API server, static SPA serving, and middleware pipeline |
| **Database & ODM** | MongoDB, Mongoose (`7.5.0`) | Document storage, schema constraints, conditional queries, 2dsphere indexing |
| **Real-Time Engine** | Socket.IO (`4.7.2`) | Authenticated WebSocket server with scoped user/role rooms |
| **Authentication & Crypto** | JSON Web Tokens, bcryptjs | Ten-minute access tokens, seven-day device sessions, and bcrypt password hashing |
| **Security & Protection** | Helmet, express-rate-limit, express-validator | CSP headers, brute-force auth rate limiting, unsafe input-key rejection, schema validation |
| **Media Handling** | Multer (`2.4.0`) | Multipart file uploads with image signature (magic-byte) inspection |
| **External Integrations** | Nodemailer (`10.1.2`), Twilio (`4.15.0`), node-geocoder (`4.2.0`) | Asynchronous SMTP emails, SMS dispatch, and geocoding |
| **Testing Frameworks** | Jest, Supertest, mongodb-memory-server, Vitest, React Testing Library | In-memory integration testing, API contract tests, React component tests |
| **Containerization & CI** | Docker (multi-stage `node:22-bookworm-slim`), GitHub Actions | Containerized deployment and automated CI verification |

---

## System Architecture

### Client-Server Architecture & Data Flow

```mermaid
flowchart TD
    Client["React 19 SPA (Client)\nTailwind CSS + MUI 7"]

    subgraph Express_Backend ["Node.js / Express Backend (Port 5000)"]
        Security["Security Middleware\nHelmet CSP | CORS | RateLimiters | MongoSanitize"]
        AuthMiddleware["Auth & RBAC Middleware\nJWT Verification | Session Versioning"]
        APIControllers["API Controllers\n/auth | /donations | /requests | /users | /admin"]
        SocketServer["Socket.IO Server\nRoom-based Events: user-{id}, role-{role}"]
        UploadHandler["Multer Upload Service\nMagic-Byte Verification | Storage"]
        BackgroundQueue["Background Job Service\nGraceful Drain | Best-Effort Delivery"]
    end

    subgraph Data_Storage ["Data & File Storage"]
        MongoDB[("MongoDB Database\nAtomic Mutations | 2dsphere Geospatial Index")]
        UploadDisk[("Persistent Storage\nserver/uploads/")]
    end

    subgraph External_Services ["Optional External Services"]
        SMTP["SMTP Server (Nodemailer)"]
        TwilioService["Twilio API (SMS)"]
        GeocoderAPI["Geocoding Provider (Google/OSM)"]
    end

    Client -- "HTTPS REST API (/api/*)" --> Security
    Client -- "WSS WebSocket (JWT Handshake)" --> SocketServer
    Security --> AuthMiddleware --> APIControllers
    APIControllers --> MongoDB
    APIControllers --> UploadHandler --> UploadDisk
    APIControllers --> BackgroundQueue
    BackgroundQueue -.-> SMTP
    BackgroundQueue -.-> TwilioService
    APIControllers -.-> GeocoderAPI
    SocketServer -- "Targeted State Broadcasts" --> Client
```

### Request Lifecycle & Concurrency Model
1. **Authentication**: Users authenticate via `POST /api/auth/login`. The server issues a short-lived 10-minute access JWT and an HttpOnly cookie for a seven-day device session. MongoDB stores only the refresh hash.
2. **Session Versioning.** Password changes and resets, administrator deactivation and logout-all increment the account session version. Ordinary logout revokes the current device.
3. **Atomic Claim Operations.** Listing claims use a conditional `Donation.findOneAndUpdate`. Simultaneous claims result in one success and HTTP 409 for the conflicting attempt.
4. **Scheduled Lifecycles**: Donations follow a strictly enforced unidirectional state machine:
   $$\text{available} \longrightarrow \text{claimed} \longrightarrow \text{picked-up} \longrightarrow \text{completed}$$
   Donors can cancel before pickup. A claim that misses its window appears expired in history and drops off the active pickup board.

---

## Repository Structure

```
Food-Distribution-Platform/
├── .github/
│   └── workflows/
│       └── ci.yml                 # Automated CI workflow (Node 22, lint, test, build)
├── client/                        # Frontend React 19 application
│   ├── public/                    # Manifest and icons
│   ├── src/
│   │   ├── components/            # Reusable UI components (Navbar, Footer, Layouts, Chips)
│   │   ├── context/               # React Contexts (AuthContext, NotificationContext, TrackingContext)
│   │   ├── pages/                 # Route page components (Dashboard, Donations, Map, Requests, Admin)
│   │   ├── App.jsx                # Application router and protected route wrappers
│   │   ├── config.ts              # Environment-aware API and asset URL resolvers
│   │   └── setupTests.js          # Vitest DOM testing configuration
│   ├── .env.example               # Client environment variable template
│   ├── package.json               # Client dependencies and scripts
│   ├── vite.config.mts            # Build, local API proxy, and frontend test configuration
│   └── tailwind.config.js         # Tailwind utility styling configuration
├── docs/                          # Technical reports and operational guides
│   ├── DEPLOYMENT.md              # Detailed local, container, and production deployment guide
│   ├── IMPLEMENTATION_REPORT.md   # Complete architectural audit findings and remediations
│   ├── PROJECT_AUDIT.md           # Initial baseline risk assessment
│   └── verification/              # Empirical execution outputs and results.json
├── shared/                        # TypeScript contracts and donation status definitions
├── scripts/
│   └── create-admin.js            # Secure interactive CLI utility to provision administrator
├── server/                        # Express 5 backend application
│   ├── config/
│   │   └── security.js            # JWT signing secrets and crypto token verification
│   ├── middleware/                # Auth verification, rate limiting, and Multer upload
│   ├── models/                    # Mongoose schemas (Donation, User, FoodRequest, Notification)
│   ├── routes/                    # API route endpoints (auth, donations, requests, users, admin)
│   ├── services/                  # Background jobs, email service, notification service, SMS
│   ├── test/                      # Backend automated integration tests
│   ├── utils/                     # Geocoding utilities
│   ├── uploads/                   # Local storage for uploaded donation photos (.gitkeep tracked)
│   └── index.js                   # Application entry point, Express server, and Socket.IO
├── .dockerignore                  # Docker build context exclusions
├── .env.example                   # Backend environment variable template
├── .gitignore                     # Comprehensive repository ignore rules
├── Dockerfile                     # Multi-stage container definition (node:22-bookworm-slim)
├── image.png                      # Verified landing page visual asset
├── LICENSE                        # MIT License (Copyright (c) 2025 Ankesh Singh)
├── package.json                   # Root manifest, workspace scripts, engine requirements
└── README.md                      # Project landing page and documentation
```

---

## Prerequisites

- **Node.js**: Use Node 22 LTS at version `22.13.0` or newer on that line, matching Docker and CI.
- **npm**: `v10.0.0` or higher.
- **MongoDB**: `v7.0` or `v8.0` (local instance, containerized MongoDB, or MongoDB Atlas).
- **Docker** (optional): `v24.0+` for containerized verification.
- **Optional External Services**:
  - SMTP server credentials (e.g. Gmail App Password, SendGrid, Amazon SES) for email alerts.
  - Twilio account credentials (Account SID, Auth Token, Sender Phone) for SMS alerts.
  - Google Maps Geocoding API key for address coordinate resolution.

---

## Installation & Local Setup

### 1. Clone the Repository
```bash
git clone https://github.com/ankesh15/Food-Distribution-Platform.git
cd Food-Distribution-Platform
```

### 2. Install Dependencies
Install dependencies for both the root backend and client application:
```bash
# Install root backend dependencies
npm ci

# Install frontend client dependencies
npm ci --prefix client
```

### 3. Configure Environment Variables
Copy the sanitized environment template to create your local `.env`. Never overwrite an existing configuration:
```bash
# Preserve any existing .env; copy only if absent:
cp -n .env.example .env
```
Open `.env` in your text editor and supply your local MongoDB URI and development secrets. For development, default fallback values are provided for local execution.

### 4. Database Setup
Ensure MongoDB is running locally. If you use Docker, launch an isolated development instance:
```bash
docker run -d --name foodshare-local-mongo \
  -p 127.0.0.1:27017:27017 \
  -v foodshare-local-mongo:/data/db mongo:8.2
```

### 5. Provision Administrator Account (Optional)
Because public registration is strictly limited to `donor` and `recipient` roles, provision an initial administrator using the interactive CLI script:
```bash
npm run admin:create
```
Follow the terminal prompts to specify the administrator name, email, and password. The script hashes the password and securely inserts the account into the database.

### 6. Start the Development Servers
Run the full-stack development environment:
```bash
npm run dev
```
This invokes `concurrently` to run both services simultaneously:
- **Backend API**: Starts `node --watch server/index.js` on `http://localhost:5000` with Node's native file watcher.
- **Frontend Client**: Starts Vite on `http://localhost:3000`. Vite forwards `/api`, `/uploads` and `/socket.io` to `http://127.0.0.1:5000`. The browser origin must appear in the server’s `CLIENT_URL`.

### 7. Verified URLs
- **Frontend Portal**: `http://localhost:3000`
- **Backend API Root**: `http://localhost:5000/api`
- **Database Readiness Check**: `http://localhost:5000/api/health` (returns `200` with database status, or `503` if disconnected)
- **Process Liveness Probe**: `http://localhost:5000/api/live` (returns `200 {"status":"OK"}`)

---

## Environment Variables

### Backend Configuration (`.env`)
The backend uses `dotenv` to load configuration from the root `.env` file (loaded only in non-test environments).

| Variable Name | Required? | Default / Example | Sensitive? | Purpose & Description |
|---|---|---|---|---|
| `PORT` | Optional | `5000` | No | Port on which the Express server and Socket.IO listen. |
| `NODE_ENV` | Required | `development` | No | Execution environment (`development`, `test`, `production`). |
| `MONGODB_URI` | **Required** | `mongodb://127.0.0.1:27017/foodshare` | **Yes** | Connection string for MongoDB database, including database name. |
| `JWT_SECRET` | **Required** | Generated per process if unset in dev | **Yes** | Cryptographic secret for signing access tokens (min. 32 chars in production). |
| `JWT_REFRESH_SECRET` | **Required** | Generated per process if unset in dev | **Yes** | Cryptographic secret for refresh tokens (must be independent of `JWT_SECRET`). |
| `CLIENT_URL` | **Required (Prod)** | `http://localhost:3000` | No | Allowed CORS origin(s), comma-separated. Must use HTTPS in production. |
| `TRUST_PROXY_HOPS` | Optional | Unset | No | Integer from 1 to 5 indicating trusted reverse proxy hops for IP resolution. |
| `UPLOAD_DIR` | Optional | `server/uploads` | No | Persistent filesystem path for storing uploaded donation images. |
| `FOODSHARE_VERIFICATION_DOCUMENT_KEY` | Required in production | Unset | **Yes** | Independent 32-byte hex key for private verification evidence. Generate with `openssl rand -hex 32`. |
| `ADMIN_TOTP_KEYS` | Required in production | Unset | **Yes** | JSON object mapping administrator account email addresses to separate Base32 authenticator keys. |
| `REFRESH_COOKIE_SAME_SITE` | Optional | `lax` | No | Use `lax` or `strict` on same-site deployments. Cross-site HTTPS can use `none` where supported. |
| `EMAIL_HOST` | Required in production | `smtp.gmail.com` | No | SMTP host for outbound notification emails. |
| `EMAIL_PORT` | Optional | `587` | No | SMTP port (`587` for STARTTLS, `465` for SSL/TLS). |
| `EMAIL_USER` | Required in production | `your_email@gmail.com` | **Yes** | SMTP username / authentication email. |
| `EMAIL_PASS` | Required in production | `your_app_password` | **Yes** | SMTP password or third-party application token. |
| `TWILIO_ACCOUNT_SID` | Optional | Unset | **Yes** | Twilio Account SID for SMS dispatch. |
| `TWILIO_AUTH_TOKEN` | Optional | Unset | **Yes** | Twilio Auth Token for SMS dispatch. |
| `TWILIO_PHONE_NUMBER`| Optional | Unset | No | Twilio source phone number in E.164 format. |
| `GOOGLE_MAPS_API_KEY`| Optional | Unset | **Yes** | Google Maps API key for address geocoding. |

### Frontend Build Configuration (`client/.env`)
| Variable | Default | Purpose |
|---|---|---|
| `VITE_API_URL` | `/api` | Public API base URL. Set before building for a separately hosted API. |
| `VITE_SOCKET_URL` | Origin of the API base URL | Public Socket.IO URL. Set before building if it uses a different origin. |
| `FOODSHARE_DEV_API_TARGET` | `http://127.0.0.1:5000` | Local Vite proxy target. This value stays on the development server. |

The migration accepts `REACT_APP_API_URL` and `REACT_APP_SOCKET_URL` as fallbacks. Rename them to the corresponding `VITE_` names when updating deployment configuration. Vite embeds `VITE_` values in public assets. Keep credentials and private keys in server configuration.

---

## Available Scripts

### Root Scripts (`package.json`)
Run these commands from the repository root:

| Command | Action |
|---|---|
| `npm run dev` | Starts both backend server and frontend client concurrently in watch mode. |
| `npm run server` | Starts the Express server using Node's native watcher (`node --watch server/index.js`). |
| `npm run client` | Starts the Vite development server for the client. |
| `npm run build` | Compiles the production React application bundle into `client/build/`. |
| `npm start` | Launches the production Express server (`node server/index.js`). |
| `npm test` | Runs backend suites using Jest (`--runInBand --detectOpenHandles`). |
| `npm run test:client` | Runs frontend unit and workflow tests once using Vitest and React Testing Library. |
| `npm run test:all` | Executes both backend and frontend test suites sequentially. |
| `npm run lint` | Executes ESLint across the frontend source with zero warnings permitted (`--max-warnings=0`). |
| `npm run typecheck` | Checks TypeScript modules and the shared, typed donation status helper. |
| `npm run format:check` | Checks formatting of the TypeScript modules and shared contracts. |
| `npm run check:server` | Validates JavaScript syntax across all server and operator files using `node --check`. |
| `npm run admin:create` | Interactive CLI tool to provision an initial administrator account. |
| `npm run install-all` | Installs both package trees from their committed lockfiles with `npm ci`. |

### Client Scripts (`client/package.json`)
Run these commands within the `client/` directory:

| Command | Action |
|---|---|
| `npm start` | Starts the Vite dev server on `http://localhost:3000`. |
| `npm run build` | Builds optimized production static files into `build/`. |
| `npm test` | Runs frontend tests once with Vitest. |
| `npm run lint` | Runs ESLint on `src/` (`--max-warnings=0`). |
| `npm run test:watch` | Runs frontend tests in watch mode. |
| `npm run preview` | Serves the built frontend locally on port 3000. |

---

## Testing & Quality Verification

### Test Suites Architecture
The automated test infrastructure is isolated from production systems:
- **Zero Production Mutation**: Backend integration tests run against an in-memory database managed by `mongodb-memory-server`. They do not connect to `.env` or external networks.
- **External Mocking**: Outbound SMTP and Twilio integrations are disabled during tests.
- **Realistic Concurrency**: The test suite validates concurrent claims, edit-versus-claim collisions, pickup-versus-cancellation collisions, and refresh token replay attacks.

### Verification reports

See the [cumulative development report](docs/v2/DEVELOPMENT_PROGRESS.md) for the current results.

#### Historical results from 16 October 2026
As recorded in `docs/verification/results.json` and `docs/IMPLEMENTATION_REPORT.md`:

| Quality Check | Execution Command | Result | Details |
|---|---|---|---|
| **Backend Tests** | `npm test` | **71 / 71 Passed** | 5 suites (platform, auth, email safety, background jobs, configuration). |
| **Frontend Tests** | `npm run test:client` | **16 / 16 Passed** | 3 suites (route guards, auth context, claim & refresh workflows). |
| **Combined Tests**| `npm run test:all` | **87 / 87 Passed** | 100% test pass rate across all layers. |
| **Syntax Verification** | `npm run check:server` | **Passed** | Clean `node --check` syntax across all server and script files. |
| **Code Linting** | `npm run lint` | **Passed (0 warnings)** | ESLint passes with zero warnings or errors. |
| **Production Build** | `CI=true npm run build` | **Passed** | Successfully compiled bundle (~338.77 kB gzipped JavaScript). |
| **Docker Build** | `docker build -t foodshare:local .` | **Passed** | Multi-stage image built successfully with non-root runtime. |
| **Runtime Audit** | `npm audit --omit=dev` | **0 Vulnerabilities** | Zero known vulnerabilities across both backend and client runtime dependencies. |



---

## API Reference

All API routes are served under the `/api` prefix. Authenticated endpoints require a Bearer token in the `Authorization` header:
`Authorization: Bearer <access_token>`

### System Health & Public Telemetry
- `GET /api/health` — Database readiness probe. Returns `200 {"status":"OK","database":"connected"}` or `503 {"status":"degraded","database":"unavailable"}`.
- `GET /api/live` — Process liveness probe. Returns `200 {"status":"OK"}`.
- `GET /api/stats/public` — Aggregated public metrics (active donors, active recipients, total donations, completed count, success rate).

### Authentication (`/api/auth`)
- Browser authentication POST and DELETE requests require an approved `Origin` and `X-FoodShare-CSRF: 1`.
- `POST /api/auth/register` — Submit donor or recipient registration. Returns a generic 202 and requires email verification.
- `POST /api/auth/{verify-email,resend-verification,forgot-password,reset-password}` — Email verification and recovery. The verify and reset endpoints consume a one-time token and accept the new password.
- `POST /api/auth/login` — Sign in with verified email and password. Administrators also send an authenticator `code`.
- `POST /api/auth/refresh` — Rotate the HttpOnly refresh cookie and issue a new access token.
- `POST /api/auth/logout` — Revoke the cookie's device session.
- `GET /api/auth/sessions`, `DELETE /api/auth/sessions/:id`, `POST /api/auth/logout-all` — List or revoke owned devices using bearer authentication.

### Donations (`/api/donations`)
- `GET /api/donations` — List donations with query filters (`page`, `limit`, `foodType`, `status`, `search`, `latitude`, `longitude`, `maxDistance` in miles).
- `POST /api/donations` — Create a new donation listing (*Donor or Admin*). Validates cross-field dates and units.
- `POST /api/donations/upload` — Upload a donation photo (*Donor or Admin*). Validates image file signatures and size.
- `GET /api/donations/:id` — Retrieve donation details. Public views show an approximate location. The donor, claimant and administrator can see the exact pickup information.
- `PUT /api/donations/:id` — Update an available listing (*Owner*).
- `DELETE /api/donations/:id` — Delete an eligible unclaimed or cancelled listing (*Owner*). Administrators have a separate moderation endpoint.
- `POST /api/donations/:id/claim` — Atomically claim an available donation (*Recipient or Admin*).
- `POST /api/donations/:id/pickup` — Mark a donation as picked up (*Claimant*). Requires the active pickup window and unexpired food.
- `POST /api/donations/:id/complete` — Confirm final distribution completion (*Claimant*).
- `POST /api/donations/:id/cancel` — Cancel an available or claimed listing (*Owner*) before physical pickup.

### User Profiles & Management (`/api/users`)
- `GET /api/users/profile` — Get authenticated user profile.
- `PUT /api/users/profile` — Update user profile details (whitelisted fields).
- `PUT /api/users/password` — Change password. Increments session version and revokes other active sessions.
- `GET /api/users/summary` — Full-history account metrics and six-month completion trends.
- `GET /api/users/pickups` — Paginated pickup coordination board for the user's active claims.
- `GET /api/users/donations` — Paginated history of donations created by the authenticated donor.
- `GET /api/users/claimed-donations` — Paginated history of donations claimed by the authenticated recipient.
- `GET /api/users/nearby-recipients` — Geospatial proximity query for recipients within radius (*Donor or Admin*).

### Community Requests (`/api/requests`)
- `GET /api/requests` — Paginated community food requests with optional `request` ID filter (*Authenticated*).
- `POST /api/requests` — Create a food request (*Recipient or Admin*).
- `POST /api/requests/:id/commit` — Atomically commit supplies to fulfill a request (*Donor or Admin*).
- `POST /api/requests/:id/reopen` — Reopen a committed request (*Request owner or current committer*).
- `PATCH /api/requests/:id/status` — Confirm receipt or cancel request (*Request owner*).

### Notifications (`/api/notifications`)
- `GET /api/notifications` — Retrieve owned notifications by `page` and `limit` (default 100), with the total unread count across pages.
- `PATCH /api/notifications/read-all` — Mark all owned notifications as read.
- `PATCH /api/notifications/:id/read` — Mark a single notification as read.
- `DELETE /api/notifications/:id` — Delete an owned notification.

### Administration (`/api/admin`)
- `GET /api/admin/stats` — Platform-wide telemetry, completion rates, and active user metrics (*Admin only*).
- `GET /api/admin/users` — Paginated user directory with role and status filters (*Admin only*).
- `GET /api/admin/users/:id` — Detailed user history and activity log (*Admin only*).
- `PATCH /api/admin/users/:id/status` — Activate or deactivate user account with session revocation (*Admin only*).
- `GET /api/admin/donations` — Paginated list of all platform donations (*Admin only*).
- `GET /api/admin/donations/:id` — Unabridged donation details (*Admin only*).
- `DELETE /api/admin/donations/:id` — Remove donation and notify participants (*Admin only*).
- `POST /api/admin/reminders/pickup` — Manually trigger pickup window reminders (*Admin only*).
- `POST /api/admin/reminders/inactive-users` — Returns `501 Not Implemented` (*Admin only*).

---

## Security & Hardening

FoodShare combines per-device JWT sessions, rotating HttpOnly refresh cookies, verified email, administrator TOTP, origin checks, owned resource permissions and upload ownership. API responses minimize private data. Uploads are decoded and re-encoded, and authenticated WebSocket connections receive only server-assigned notifications.

Phase 3 changes the sign-in and deployment requirements for existing accounts. Follow the [security rollout](docs/v2/03_SECURITY_HARDENING.md) and [deployment runbook](docs/DEPLOYMENT.md).

---

## Docker & Production Deployment

### Docker Containerization
The repository includes a production-ready, multi-stage `Dockerfile`:
- **Stage 1 (client-build)**: Compiles the React frontend using `node:22-bookworm-slim`.
- **Stage 2 (runtime)**: Copies compiled assets, installs production-only backend dependencies (`--omit=dev`), runs as an unprivileged `node` user, and includes a built-in container health check.

```bash
# 1. Build the production image locally
docker build -t foodshare:local .

# 2. Run the container with persistent uploads and environment variables
docker run -d \
  --name foodshare-app \
  -p 5000:5000 \
  --env-file .env \
  -v foodshare-uploads:/app/server/uploads \
  foodshare:local
```

### Production Deployment Checklist
Before taking the platform live, consult [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) and ensure:
- [ ] **Database**: An authenticated, managed MongoDB cluster (e.g. MongoDB Atlas) configured with network access controls, automated backups, and TLS.
- [ ] **Cryptographic Secrets**: Independent, cryptographically generated secrets of at least 32 characters for `JWT_SECRET` and `JWT_REFRESH_SECRET`.
- [ ] **CORS & Origins**: Explicit HTTPS URLs configured in `CLIENT_URL` (no wildcards).
- [ ] **Reverse Proxy**: A TLS-terminating reverse proxy (Nginx, Traefik, Caddy, or Cloudflare) configured to forward WebSocket upgrades (`Upgrade: websocket`) to port 5000.
- [ ] **Persistent Storage**: Persistent volume mounted at `/app/server/uploads` or configured via `UPLOAD_DIR`.
- [ ] **Reverse Proxy Hops**: Set `TRUST_PROXY_HOPS` to the exact integer number of proxy hops if running behind a trusted load balancer.
- [ ] **Administrator Seed**: Run `npm run admin:create` once to configure the primary platform administrator.

---

## Known Limitations

For complete architectural details, review the [Implementation Report](docs/IMPLEMENTATION_REPORT.md):
- **Delivery operations.** Volunteer fulfillment requires a MongoDB replica set or sharded cluster. Road overlays require a trusted OSRM endpoint and stored address coordinates. Direct pickup is available on standalone MongoDB.
- **Delivery durability.** MongoDB transactions commit delivery state and its in-app notices together. The background queue retries supported provider work.
- **Single-Process State**: In-memory rate limiting and Socket.IO rooms operate per Node.js process. Multi-instance horizontal scaling requires a Redis adapter for Socket.IO and a shared rate-limiting store.
- **Browser compatibility.** Cross-site cookie deployments depend on browser policy. Same-site HTTPS is the default topology.
- **Geocoding Fallback**: In the absence of a configured `GOOGLE_MAPS_API_KEY`, unknown addresses remain unmapped rather than receiving synthetic coordinates.

---

## Contributing

Contributions, bug reports, and pull requests are welcome. To contribute:

1. **Fork the Repository** on GitHub.
2. **Create a Feature Branch**:
   ```bash
   git checkout -b feature/your-feature-name
   ```
3. **Implement Changes**: Adhere to existing code conventions, preserve error-handling patterns, and keep modules focused.
4. **Execute Verification Checks**:
   ```bash
   # Run server syntax check
   npm run check:server

   # Run frontend linter (zero warnings required)
   npm run lint

   # Run backend integration tests
   npm test

   # Run frontend tests
   npm run test:client

   # Verify production bundle compilation
   npm run build
   ```
5. **Commit Your Changes**: Write concise, descriptive commit messages.
6. **Push and Open a Pull Request**: Submit your pull request against the `main` branch with a clear description of the problem solved.

---

## License & Acknowledgments

### License
This project is licensed under the **MIT License** — see the [LICENSE](LICENSE) file for complete terms and copyright details.

### Acknowledgments
- [Material-UI (MUI)](https://mui.com/) for theme baselines, icons, and accessible date pickers.
- [Tailwind CSS](https://tailwindcss.com/) for responsive utility layouts and styling.
- [React](https://react.dev/) & [Express](https://expressjs.com/) communities for robust full-stack ecosystems.
- [Leaflet](https://leafletjs.com/) & [OpenStreetMap](https://www.openstreetmap.org/) for open-source mapping.
- [Framer Motion](https://www.framer.com/motion/) for declarative animations.

### Matching, workspace and operational reporting

Recipients can save private receiving requirements and obtain explainable, travel-checked food matches; donors can request suggestions for opted-in verified organizations. Manual claims and direct pickup remain supported. Volunteer route suggestions and remaining-stop plans require the configured approved road provider; missing provider data is shown as unavailable. Public maps use coarse pins, bounds, distance filters and clusters.

The role workspace includes safety/verification, deliveries, inbox, profile/security and **Impact**. Impact reports use scoped stored records, bounded UTC dates, separate measurement units, CSV export and conditional baseline forecasts. The public-only offline fallback never confirms a claim or caches private API responses. Light mode and table-density preferences are implemented; full dark mode and push subscriptions are deferred.

See [matching](docs/v2/09_IMPLEMENTATION_REPORT.md), [frontend](docs/v2/10_FRONTEND_REDESIGN.md), [analytics](docs/v2/11_ANALYTICS_AND_ML.md) and [combined verification](docs/v2/09_10_11_TEST_REPORT.md). Startup creates additive collections/indexes; [migration and replay notes](docs/v2/11_DATA_ENGINEERING.md) describe rollout without a legacy data rewrite. Use a MongoDB replica set for transactional logistics and domain facts.

Additional local checks after `npm ci` and `npm ci --prefix client`:

```bash
npm run build
npm run test:browser
node scripts/evaluate-forecasts.js
```

Browser verification needs Linux Chrome (`/usr/bin/google-chrome`), OpenSSL, and permission for isolated loopback HTTPS/MongoDB. It uses temporary credentials, mocked/blocked third-party requests and synthetic accounts, saves real screenshots in `docs/v2/screenshots/`, and never deploys. The forecast command is explicitly synthetic and never supplies production forecasts. It needs no provider credentials.
