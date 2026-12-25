# Software Requirements Specification — ShiftSync

**Client:** The Big W Company Pvt. Ltd., Kirti Nagar, New Delhi
**Product:** ShiftSync — Shift Scheduling and Attendance Management System
**Version:** 1.0 (course project)

---

## 1. Introduction

### 1.1 Purpose
This document specifies the requirements for ShiftSync, a responsive web application that replaces
the client's shared Excel sheet for weekly rosters, shift swaps, leave and attendance.

### 1.2 Scope
ShiftSync lets an admin generate a rule-compliant weekly roster for ~30 call-centre agents in two
teams, publish it every Monday, approve swaps and leave, and see attendance derived automatically
from agents' Zoom Workplace activity. Agents use it on their phones to see the roster and their own
shifts, request swaps and leave, set timing preferences and view their attendance.

Out of scope for v1: payroll calculation (only an export for payroll), GPS/IP attendance, mobile
native apps, multi-company tenancy.

### 1.3 Definitions
| Term | Meaning |
|------|---------|
| Agent / User | A call-centre employee (role USER) in the Vouchers or Ticketing team |
| Admin | Supervisor / operations manager (role ADMIN) |
| Shift template | A named shift timing fixed in IST, e.g. "UK + IST 12:30–21:30" |
| Weekly timing | The single template an agent works for a whole roster week |
| Weekend duty | Working Saturday and Sunday of a week |
| Rule engine | The shared module that validates rosters, edits, swaps and leave |
| IST / UK / CET | Asia/Kolkata; Europe/London (GMT/BST); Europe/Madrid (CET/CEST) |

### 1.4 References
Client interview notes; Zoom REST API documentation (Server-to-Server OAuth, Reports API);
`docs/05-assumptions.md` (open questions).

---

## 2. Overall description

### 2.1 Product perspective
A standalone web application (Next.js) with a PostgreSQL database. It integrates with Zoom
Workplace (read-only) for attendance and with an SMTP server for email.

### 2.2 Product functions (summary)
Authentication with two roles · roster grid for everyone · rule-driven weekly roster generation
with admin review and publishing · preference bidding · same-team swaps with two-step approval ·
leave requests and approval · Zoom-based attendance with CSV fallback · admin dashboard · monthly
Excel export · email and in-app notifications · audit log.

### 2.3 User classes
| Class | Description | Main device |
|-------|-------------|-------------|
| Agent (USER) | Non-technical, uses the app a few times a week | Phone |
| Admin (ADMIN) | Builds rosters, approves requests, monitors attendance | Desktop |

### 2.4 Operating environment
Modern browsers (Chrome, Edge, Safari, Firefox; Android/iOS). Hosted on Vercel (serverless Node.js),
database on Neon/Supabase PostgreSQL.

### 2.5 Constraints
- Near-zero hosting cost (free tiers of Vercel, Neon, GitHub Actions).
- Times stored in UTC; shift times are defined in IST; UK/Spain times shown with DST.
- Zoom credentials only in environment variables.

### 2.6 Assumptions and dependencies
See `05-assumptions.md` (A1–A32). Zoom attendance depends on the client creating a
Server-to-Server OAuth app with `report:read:admin` scope.

---

## 3. Functional requirements

Each requirement has acceptance criteria (AC) traced to tests in `03-test-cases.md`.

### FR1 Authentication and roles
- Email/password login; passwords hashed with bcrypt; session = signed JWT (HS256) in an
  `httpOnly`, `SameSite=Lax` cookie (12h).
- Roles USER and ADMIN; role checks run **server-side** on every page, Server Action and API route
  (`requireUser`/`requireAdmin`), re-reading the user from the database each request.
- AC: wrong password → generic error; anonymous → redirected to login; agent opening an admin
  page → redirected; agent calling an admin API → 403.

### FR2 Roster visibility
- All users see the full weekly roster of both teams in a grid; filters by team, day and shift.
- Only admins edit. Leave reasons and attendance flags are visible to admins only.
- Draft weeks are hidden from agents.

### FR3 Weekly cycle
- The admin generates, reviews and publishes the roster for a week (Monday–Sunday).
- Publishing notifies all agents (in-app + email). Publishing is blocked while any rule error exists.
- A published week can be unpublished with a reason (audited).

### FR4 Roster generation
- Vouchers agents: Morning only. Ticketing agents: UK + IST or Spanish + IST, never night.
- One fixed timing per agent per week. Every agent on every weekday (except approved leave).
- Weekend duty by fair rotation (fewest recent weekends first).
- 40-hour weekly minimum validated for every agent.
- The generator explains unmet preferences in notes; the admin can edit before publishing.

### FR5 Preference bidding
- Ticketing agents may choose UK + IST or Spanish + IST for upcoming (unpublished) weeks.
- When a timing is over-subscribed, the configured priority rule decides: SENIORITY, ROTATION or
  FIRST_COME.

### FR6 Shift swaps
- Agent requests a swap with a coworker → coworker accepts/declines → rule engine validates →
  admin approves/rejects. The rule engine re-validates at every step.
- Types: one shift (cover, or exchange for one of the coworker's shifts) or whole-week timing swap.
- Cross-team swaps are blocked with the message "Swaps are only allowed within the same team…".

### FR7 Rule engine
Pure, shared by generation, manual edits, swaps and leave. Rules: team/shift compatibility,
fixed weekly timing, ≥ contract minimum hours, no clash with approved leave, minimum coverage per
shift, every weekday worked, same-team swaps, one shift per day. Returns human-readable reasons.

### FR8 Leave
- Agents request leave (type, dates, reason); admins approve/reject with a note.
- Before approval the admin sees the coverage / hours impact; warnings must be explicitly accepted.
- On approval the agent's shifts on those days are removed; leave counts toward/excuses the 40h
  minimum according to the leave-hours policy setting.
- Admins can record leave on an agent's behalf.

### FR9 Attendance via Zoom Workplace
- Server-to-Server OAuth; `GET /v2/report/activities` (sign-in/sign-out), optionally Zoom Phone call
  logs, gives first and last activity per agent per shift.
- Zoom email → user matching (separate Zoom email supported).
- Status per shift: Present, Late, Early leave, Absent, On leave (Pending while undecided).
- Scheduled sync (Vercel Cron daily; optional GitHub Actions every 15 min) and a "Sync now" button.
- Fallback: admin uploads a Zoom CSV export.
- Admin corrections require a reason, are audited and are never overwritten by later syncs.

### FR10 Admin dashboard
Today's attendance by team, coverage per shift (present vs scheduled vs minimum), weekly hours per
agent with agents below the minimum highlighted, weekend-rotation fairness per team.

### FR11 Reports
Monthly report per agent: shifts, scheduled hours, worked hours, days present, lates (count and
minutes), early leaves, absences, leave days, weekends worked; export to `.xlsx` (Summary, Shifts,
Leave sheets).

### FR12 Notifications
Email + in-app notification for: roster published, roster changed by admin, swap requested /
accepted / declined / approved / rejected, swap awaiting admin, leave requested (admins),
leave approved / rejected.

### FR13 Audit log
Every manual change records actor, action, entity, before/after detail, reason and timestamp:
roster generate/publish/unpublish, manual assignment edits, swap and leave decisions, attendance
syncs, corrections and releases, user/team/template/settings changes, report exports.

---

## 4. Non-functional requirements

| ID | Requirement | How it is met |
|----|-------------|---------------|
| NFR1 Usability | Mobile-first, simple for non-technical staff | Bottom tab bar on phones, cards for "My shifts", plain-language rule messages |
| NFR2 Time zones | Store UTC, display IST, UK/Spain equivalents with DST | Luxon with IANA zones; unit tests for GMT/BST and CET/CEST; CI runs with `TZ=UTC` |
| NFR3 Security | Hashed passwords, validated inputs, server-side role checks, secrets in env | bcrypt; zod on every action; DAL checks; `httpOnly` cookies; security headers; constant-time cron secret check |
| NFR4 Integrity | Rules can't be bypassed | All mutations go through services that call the rule engine; DB unique constraints (one shift per agent per day) |
| NFR5 Auditability | Who/what/when/why for manual changes | AuditLog table, admin viewer |
| NFR6 Cost | Near-zero hosting | Vercel Hobby, Neon free tier, GitHub Actions |
| NFR7 Maintainability | Business rules testable in isolation | Pure modules in `src/lib`, 79 Jest tests |
| NFR8 Performance | Pages < 2s on 4G for 30 agents | Server-rendered pages, single queries per view |
| NFR9 Reliability | Email/Zoom failures don't break core actions | Email errors are logged; in-app notification still stored; sync errors surfaced to admin |

---

## 5. External interfaces

- **User interface:** responsive web UI (see screenshots in the README).
- **Zoom Workplace REST API:** `POST https://zoom.us/oauth/token?grant_type=account_credentials`,
  `GET https://api.zoom.us/v2/report/activities`, optional `GET /v2/phone/call_logs`.
- **Email:** SMTP via Nodemailer.
- **Cron:** `GET /api/cron/zoom-sync` with `Authorization: Bearer $CRON_SECRET`.
- **Export:** `GET /api/reports/monthly?month=YYYY-MM` (admin session) → `.xlsx`.

## 6. Data requirements
See the ER diagram in `02-diagrams.md` and `prisma/schema.prisma`.
