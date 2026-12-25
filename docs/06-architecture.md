# Architecture and design decisions

## Folder structure

```
shiftsync/
├─ prisma/
│  ├─ schema.prisma            data model (UTC instants, IST calendar dates)
│  ├─ migrations/              SQL migrations
│  └─ seed.ts                  demo data via the real services
├─ prisma.config.ts            Prisma 7 config (datasource URL, seed command)
├─ scripts/
│  ├─ local-db.mjs             embedded PostgreSQL for local dev
│  └─ setup-production.ts      teams, templates, first admin
├─ src/
│  ├─ lib/                     PURE business logic — no database, no Next.js
│  │  ├─ domain/types.ts       domain types (mirror Prisma enums)
│  │  ├─ domain/time.ts        IST/UK/Spain conversion, week maths
│  │  ├─ rules/engine.ts       rule engine (FR7)
│  │  ├─ roster/generator.ts   weekly roster generator (FR4/FR5)
│  │  ├─ attendance/status.ts  status calculation (FR9)
│  │  ├─ attendance/csv.ts     Zoom CSV parsing
│  │  ├─ attendance/mock.ts    deterministic demo activity
│  │  └─ reports/monthly.ts    monthly aggregation (FR11)
│  ├─ server/                  server-only code
│  │  ├─ db.ts                 Prisma client (pg driver adapter)
│  │  ├─ auth/jwt.ts           sign/verify JWT (jose)
│  │  ├─ auth/dal.ts           requireUser / requireAdmin, login, sessions
│  │  ├─ queries.ts            shared read queries
│  │  └─ services/             roster, swaps, leave, attendance, zoom, reports, core
│  ├─ app/
│  │  ├─ actions/              Server Actions (validation + auth + service call)
│  │  ├─ (app)/                authenticated pages (agent + admin)
│  │  ├─ login/                sign-in page
│  │  └─ api/                  cron, Excel export, health
│  ├─ components/              UI building blocks, roster grid, nav, toasts
│  └─ proxy.ts                 optimistic auth redirects (Next 16 "middleware")
├─ tests/unit/                 Jest
├─ tests/e2e/                  Playwright
└─ docs/                       SE documentation
```

## Layering

```
UI (pages, client components)
   ↓ form submit
Server Actions / Route Handlers   ← validate input (zod), check role (DAL)
   ↓
Services                          ← load/save data, transactions, notifications, audit
   ↓
Pure domain modules               ← rule engine, generator, attendance, reports
```

The pure modules are the heart of the system: they take plain objects and return plain objects,
which is why they can be tested exhaustively without a database.

## Key decisions

| Decision | Why |
|----------|-----|
| One rule engine for generation, edits, swaps and leave | A rule is defined once and enforced identically everywhere. Changes are validated by diffing violations before/after, so pre-existing warnings don't block unrelated edits. |
| Errors vs warnings | Client rules (team shifts, fixed timing, weekdays, 40h, leave, one shift/day) are errors and block. Coverage is a warning the admin can consciously accept, because real operations sometimes run short. |
| Deterministic generator | Same input → same roster; easy to test, explain and debug. |
| Weekly timing table + per-day assignments | Keeps "one timing per week" explicit, while days stay editable (leave, swaps). |
| Assignment stores UTC start/end | Attendance and DST conversion work from real instants; templates stay in IST as the client thinks of them. |
| Custom JWT (jose) instead of NextAuth | Only email/password + two roles were needed; a ~100-line DAL is easier to explain and audit. Role is re-read from the DB on each request. |
| Server Actions for mutations | Less boilerplate than a REST layer; each action is still a POST endpoint with its own validation and authorisation. Route Handlers are used where an external caller needs a URL (cron, file download, health). |
| Classic dynamic rendering (`cacheComponents: false`) | Every page depends on the signed-in user and live data; correctness over caching for 30 users. |
| Manual attendance corrections lock the record | Automated syncs must never silently undo an admin's decision. |
| Mock Zoom source | The app is fully demonstrable without Zoom credentials; mock records are labelled `MOCK`, never confused with real data. |
| Embedded Postgres for local dev | No Docker or installer needed on student laptops. |

## Server Actions and API

| Action / route | Role | Purpose |
|----------------|------|---------|
| `loginAction`, `logoutAction` | public / any | Sessions |
| `requestSwapAction`, `respondSwapAction`, `cancelSwapAction` | USER | Swaps |
| `requestLeaveAction`, `cancelLeaveAction` | USER | Leave |
| `setPreferenceAction` | USER | Timing preference |
| `markNotificationsReadAction` | any | Notifications |
| `generateRosterAction`, `publishRosterAction`, `unpublishRosterAction`, `editAssignmentAction` | ADMIN | Roster |
| `decideSwapAction`, `decideLeaveAction`, `recordLeaveAction` | ADMIN | Approvals |
| `syncNowAction`, `uploadCsvAction`, `correctAttendanceAction`, `releaseCorrectionAction` | ADMIN | Attendance |
| `saveUserAction`, `saveTeamAction`, `saveTemplateAction`, `saveSettingsAction` | ADMIN | Configuration |
| `GET /api/cron/zoom-sync` | Bearer `CRON_SECRET` | Scheduled sync |
| `GET /api/reports/monthly?month=YYYY-MM` | ADMIN session | Excel export |
| `GET /api/health` | public | Uptime check |
