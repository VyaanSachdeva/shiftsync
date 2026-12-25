# ShiftSync

Shift scheduling and attendance management for **The Big W Company Pvt. Ltd.** (Kirti Nagar, New
Delhi). It replaces the shared Excel roster: rule-driven weekly rosters, same-team swaps with
approval, leave, Zoom Workplace-based attendance, payroll export, notifications and an audit log.
Agents use it on their phones; admins use it on a desktop.

![Admin dashboard](docs/screenshots/admin-dashboard.png)

## Features

| | Agents (User) | Admins |
|---|---|---|
| Roster | Full team roster grid, filters, own shifts with IST + UK + Spain times (DST-aware) | Generate draft → review rule check → edit → publish |
| Rules | — | Vouchers = Morning only · Ticketing never on nights · one timing all week · every weekday · ≥ 40h · leave clashes · min coverage — with plain-language reasons |
| Weekend | See own weekend duty | Fair rotation (fewest recent weekends first) + fairness chart |
| Preferences | Choose UK + IST or Spanish + IST for upcoming weeks | Priority rule: seniority / rotation / first-come |
| Swaps | Request (same team only), accept/decline | Approve/reject (re-validated) |
| Leave | Request, cancel, track | Approve with coverage/40h impact, record on behalf |
| Attendance | Own attendance & hours | Zoom API sync (cron + "Sync now"), CSV fallback, corrections with reason |
| Reports | — | Monthly hours, lates, absences, weekends → Excel |
| Other | Email + in-app notifications | Users, teams, shift templates, settings, audit log |

## Quick start (local, Windows/macOS/Linux)

Requirements: **Node.js 20+**. No Docker or PostgreSQL install needed.

```bash
npm install
cp .env.example .env              # random secrets are fine for local use
npm run db:local                  # terminal 1 — embedded PostgreSQL on port 5433 (keep it open)
npx prisma migrate deploy         # terminal 2 — create tables
npm run db:seed                   # demo data: 30 agents, 5 weeks of history (wipes the local DB)
npm run dev                       # http://localhost:3000
```

### Demo logins

| Role | Email | Password |
|------|-------|----------|
| Admin | `admin@bigw.example` | `Admin@123` |
| Agent (Ticketing) | `riya.malhotra@bigw.example` | `Agent@123` |
| Agent (Vouchers) | `aarav.sharma@bigw.example` | `Agent@123` |

All 30 agents use `Agent@123`; emails are `first.last@bigw.example`.

The seed publishes the last 4 weeks and the current week with demo attendance (`ZOOM_MOCK=true`),
leaves **next week** ungenerated so you can demo *Generate → Review → Publish*, and creates two
pending leave requests and a swap waiting for admin approval.

## Scripts

| Command | What it does |
|---------|--------------|
| `npm run dev` / `build` / `start` | Next.js |
| `npm run db:local` | Embedded PostgreSQL for development |
| `npm run db:migrate` | Create a new migration after editing `schema.prisma` |
| `npm run db:seed` | Reset local DB with demo data |
| `npm run setup:prod -- --email … --name … --password …` | Production bootstrap (teams, templates, first admin) |
| `npm test` | 79 Jest unit tests (rule engine, generator, attendance, CSV, time zones, reports) |
| `npm run test:e2e` | 22 Playwright end-to-end tests (run `npm run build` first; reseeds the DB) |
| `npm run lint` / `typecheck` | ESLint / TypeScript |

## Tech stack

Next.js 16 (App Router, Server Actions, React 19) · TypeScript · Tailwind CSS 4 · PostgreSQL ·
Prisma 7 (pg driver adapter) · JWT sessions (jose) + bcrypt · zod · Luxon (time zones) ·
Zoom REST API (Server-to-Server OAuth) · SheetJS (xlsx) · Nodemailer · Jest · Playwright ·
GitHub Actions · Vercel (+ Cron).

## Documentation

| Document | Contents |
|----------|----------|
| [docs/01-SRS.md](docs/01-SRS.md) | Software Requirements Specification (FR1–FR13, NFRs, interfaces) |
| [docs/02-diagrams.md](docs/02-diagrams.md) | Use-case, ER, architecture, sequence and state diagrams (Mermaid) |
| [docs/03-test-cases.md](docs/03-test-cases.md) | Test cases traced to requirements + manual checklist |
| [docs/04-deployment.md](docs/04-deployment.md) | Neon + Vercel + Zoom + cron + SMTP deployment |
| [docs/05-assumptions.md](docs/05-assumptions.md) | **Client rules to confirm** (shift times, coverage, grace, leave types, …) |
| [docs/06-architecture.md](docs/06-architecture.md) | Folder structure, layering, design decisions, action/API list |

## Build phases → where to find them

| Phase | Delivered in |
|-------|--------------|
| 1 Setup, schema, seed, auth | `prisma/`, `src/server/auth/`, `src/proxy.ts`, `src/app/login/` |
| 2 Roster views | `src/components/roster-grid.tsx`, `src/app/(app)/roster`, `my-shifts` |
| 3 Rule engine + tests | `src/lib/rules/engine.ts`, `tests/unit/rules.test.ts` |
| 4 Generator, review, publish | `src/lib/roster/generator.ts`, `src/server/services/roster.ts`, `src/app/(app)/admin/roster` |
| 5 Swaps and leave | `src/server/services/swaps.ts`, `leave.ts`, pages `swaps`, `leave`, `admin/swaps`, `admin/leave` |
| 6 Zoom attendance + dashboard | `src/server/services/zoom.ts`, `attendance.ts`, `src/lib/attendance/`, `admin/attendance`, `admin` |
| 7 Reports, notifications, audit | `src/server/services/reports.ts`, `core.ts`, `admin/reports`, `admin/audit`, `/api/reports/monthly` |
| 8 E2E, polish, deployment | `tests/e2e/`, `.github/workflows/`, `vercel.json`, `docs/04-deployment.md` |
