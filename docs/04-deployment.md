# Deployment guide (near-zero cost)

Stack: **Vercel Hobby** (app + daily cron) · **Neon free tier** (PostgreSQL) · **GitHub Actions**
(CI and optional 15-minute Zoom sync) · any SMTP (e.g. Gmail app password, Brevo/Mailjet free tier).

## 1. Database (Neon)

1. Create a project at neon.tech → region close to India (e.g. `ap-southeast-1` Singapore).
2. Copy the **pooled** connection string (host contains `-pooler`) and append `?sslmode=require`.
   This is `DATABASE_URL`.

(Supabase works the same way: use the "Transaction pooler" connection string.)

## 2. Zoom Workplace (Server-to-Server OAuth)

1. Zoom App Marketplace → *Develop* → *Build App* → **Server-to-Server OAuth**.
2. Scopes: `report:read:admin` (sign-in/sign-out activity report). Optional for call logs:
   `phone:read:admin`. (In the newer granular-scope UI pick the equivalents for *Reports → user
   activities* and *Phone → call logs*.)
3. Activate the app and copy **Account ID**, **Client ID**, **Client Secret** →
   `ZOOM_ACCOUNT_ID`, `ZOOM_CLIENT_ID`, `ZOOM_CLIENT_SECRET`. Set `ZOOM_MOCK=false`.
4. Make sure each agent's Zoom email matches their ShiftSync login email, or set a separate
   *Zoom email* in Admin → Users.
5. Optional: `ZOOM_INCLUDE_PHONE=true` also uses Zoom Phone call logs as activity
   (verify the call-log field names against your account first).

If API access isn't granted, leave the Zoom variables empty and use **Admin → Attendance → Upload
Zoom report (CSV)**.

## 3. Vercel

1. Push the repository to GitHub, then *Add New Project* in Vercel and import it.
2. Framework preset: Next.js. `vercel.json` sets the build command to `npm run vercel-build`
   (`prisma generate && prisma migrate deploy && next build`), so migrations run on each deploy.
3. Environment variables (Production):

| Variable | Value |
|----------|-------|
| `DATABASE_URL` | Neon pooled URL |
| `AUTH_SECRET` | 48+ random chars: `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"` |
| `SESSION_HOURS` | `12` |
| `APP_URL` | `https://<your-app>.vercel.app` |
| `CRON_SECRET` | random string (Vercel Cron sends it automatically as a Bearer token) |
| `ZOOM_ACCOUNT_ID` / `ZOOM_CLIENT_ID` / `ZOOM_CLIENT_SECRET` | from step 2 |
| `ZOOM_MOCK` | `false` in production |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASS` / `MAIL_FROM` | your SMTP provider |

4. Deploy.

## 4. First-time data (production)

Do **not** run the demo seed in production (it wipes data). Instead, from your machine with the
production `DATABASE_URL` in `.env`:

```bash
npm run setup:prod -- --email ops@bigw.in --name "Ops Admin" --password "a-long-password"
```

This creates the settings row, both teams, the three shift templates and the first admin. Then log
in and add agents in **Admin → Users** (set join dates for seniority).

## 5. Scheduled attendance sync

- `vercel.json` registers a Vercel Cron for `/api/cron/zoom-sync` at **18:30 UTC (00:00 IST)**.
  Vercel Hobby allows one run per day, which finalises the previous day.
- For near-real-time attendance (every 15 min) for free: in GitHub → *Settings → Secrets and
  variables → Actions* add secrets `APP_URL`, `CRON_SECRET` and a variable
  `ENABLE_ZOOM_SYNC=true`. The workflow `.github/workflows/zoom-sync.yml` then calls the endpoint
  every 15 minutes. (GitHub may delay scheduled runs by a few minutes.)
- Admins can always press **Sync now** on the dashboard.

## 6. CI

`.github/workflows/ci.yml` runs on every push/PR: lint → type-check → unit tests with coverage →
build → Playwright E2E against a PostgreSQL 17 service container (with `TZ=UTC` to prove the app
doesn't depend on the server time zone).

## 7. Operations checklist

- Monday morning: Admin → Rosters → next week → Generate → review → Publish.
- Backups: Neon keeps point-in-time history (7 days on free tier); export monthly reports.
- Rotate `AUTH_SECRET` to force everyone to log in again; rotate `CRON_SECRET` in Vercel + GitHub.
- Health check for uptime monitors: `GET /api/health`.

## 8. Local development

```bash
npm install
cp .env.example .env          # then edit secrets
npm run db:local              # terminal 1: embedded Postgres on :5433 (no Docker needed)
npx prisma migrate deploy     # terminal 2
npm run db:seed               # demo data (wipes the local DB)
npm run dev                   # http://localhost:3000
```
