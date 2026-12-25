# Assumptions to confirm with the client

Every rule that the client interview did not settle is listed here, with where it lives in the code
and how to change it. Items marked **(setting)** can be changed by an admin in the app without code
changes.

| # | Assumption | Current value | Where / how to change |
|---|------------|---------------|------------------------|
| A1 | Morning (Vouchers) shift times | 07:00–16:00 IST, 60 min unpaid break (8h paid) | Admin → Teams & shifts **(setting)** |
| A2 | UK + IST shift times | 12:30–21:30 IST (07:00–16:00 GMT / 08:00–17:00 BST) | Admin → Teams & shifts **(setting)** |
| A3 | Spanish + IST shift times | 11:30–20:30 IST (07:00–16:00 CET / 08:00–17:00 CEST) | Admin → Teams & shifts **(setting)** |
| A4 | A night template ("UK Night", 22:00–07:00) exists only to demonstrate the "Ticketing never on nights" rule; nobody is scheduled on it | Active, unused | Deactivate or delete in Teams & shifts |
| A5 | Shift hours count the template length minus the unpaid break | 9h shift − 1h break = 8h | `templatePaidMinutes()` in `src/lib/domain/time.ts` |
| A6 | Minimum staff per shift template per day | Weekday 3, weekend 2 | Admin → Settings **(setting)** |
| A7 | Coverage shortfalls are **warnings** (admin can accept), every other rule is an **error** that blocks publishing | — | `validateWeek()` severity in `src/lib/rules/engine.ts` |
| A8 | Weekend duty = both Saturday **and** Sunday, on the agent's weekly timing | — | `generateRoster()` in `src/lib/roster/generator.ts` |
| A9 | Number of weekend-duty agents per timing = weekend minimum coverage | 2 per timing → Vouchers 2, Ticketing 4 per weekend | Settings → "Min agents per shift, weekend" |
| A10 | Weekend work is **extra** to the 5 weekdays (no compensatory day off) | 56h on weekend weeks | Client said "every agent works every weekday" |
| A11 | Weekend fairness = fewest weekends in the last N weeks, tie → longest since last weekend → most junior | N = 12 weeks **(setting)** | `weekendOrder()` |
| A12 | Ticketing is split **evenly** between UK + IST and Spanish + IST (capacity ⌈n/2⌉ each) | 10 / 10 | `allocateTimings()` |
| A13 | Agents without a preference keep last week's timing when possible | — | `allocateTimings()` pass 2 |
| A14 | ROTATION priority rule: agents whose preference was not honoured last week go first; ties → junior first | — | `orderByPriority()` |
| A15 | Lateness grace period | 10 min **(setting)** | Settings |
| A16 | No activity by start + 120 min ⇒ Absent; first activity later than that ⇒ Absent | 120 min **(setting)** | Settings |
| A17 | Early leave = last activity more than 15 min before shift end | 15 min **(setting)** | Settings |
| A18 | LATE takes precedence over EARLY_LEAVE (both minute counts are still recorded) | — | `computeAttendance()` |
| A19 | Zoom activity within 3h before start / 3h after end counts toward that shift | 180 min | `ACTIVITY_WINDOW_MINUTES` |
| A20 | "Worked hours" = last activity − first activity (no break deducted) | — | `computeAttendance()` |
| A21 | Leave types | Casual, Sick, Earned, Unpaid | `LeaveType` enum (schema) |
| A22 | Leave and the 40h rule: paid leave credits 8h/day; unpaid leave reduces the minimum pro rata. Alternative policy: all leave reduces the minimum | COUNT **(setting)** | Settings → "Approved leave and the 40h minimum" |
| A23 | Leave may be back-dated up to 30 days (e.g. sick leave), max 31 days per request | — | `src/server/services/leave.ts` |
| A24 | Approving leave removes the agent's shifts on those days (it never auto-assigns a replacement; the admin sees coverage warnings first) | — | `decideLeave()` |
| A25 | Day swaps only within one roster week; whole-week timing swaps only before either agent has started a shift that week | — | `createSwap()` |
| A26 | Because "every agent works every weekday", a single weekday can't be given away; in practice day swaps are for weekend duty, and weekday changes use a whole-week timing swap | Enforced by the rule engine | — |
| A27 | Zoom CSV timestamps without an offset are IST | — | `parseTimestamp()` |
| A28 | A CSV upload updates only agents present in the file unless the admin ticks "covers all agents" | — | `uploadCsvAction()` |
| A29 | Zoom user email = login email unless a separate Zoom email is set on the user | — | Admin → Users |
| A30 | Roster published "Monday morning" is done by the admin pressing Publish (no auto-publish) | — | Could add a cron later |
| A31 | Admins are not scheduled and have no team | — | Admin → Users |
| A32 | Sessions last 12 hours | `SESSION_HOURS=12` | Environment variable |
