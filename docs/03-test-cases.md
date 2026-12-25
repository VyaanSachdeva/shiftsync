# Test cases

Automated tests: **79 Jest unit tests** (`tests/unit`, pure business logic) and **22 Playwright E2E
tests** (`tests/e2e`, real browser + database). Run with `npm test` and `npm run test:e2e`.

Legend — **U** = unit test, **E** = end-to-end test, **M** = manual check.

## Rule engine and generator (FR4, FR7)

| ID | Requirement | Test | Steps / input | Expected | Type |
|----|-------------|------|---------------|----------|------|
| TC-01 | Vouchers = Morning only | `rules.test.ts` R1 | Vouchers agent on UK + IST | Error "can only work Morning shifts" | U, E |
| TC-02 | Ticketing never on nights | R1 | Ticketing agent on UK Night | Error "can't be scheduled on night shifts" | U, E |
| TC-03 | Ticketing not on Morning | R1 | Ticketing agent on Morning | TEAM_SHIFT error | U |
| TC-04 | Fixed timing per week | R2 | Wednesday changed to Spanish | Error "must keep one shift timing all week" | U, E |
| TC-05 | 40h minimum | R3 | 45h contract, 40h scheduled | MIN_HOURS error | U |
| TC-06 | Weekend adds hours | R3 | Mon–Sun on 8h shifts | 56h | U |
| TC-07 | Paid leave credits hours (COUNT) | R3 | 1 sick day + 4 shifts | 40h incl. 8h leave, no error | U |
| TC-08 | Unpaid leave excuses hours | R3 | 1 unpaid day + 4 shifts | Required 32h, OK | U |
| TC-09 | EXCUSE policy | R3 | 2 days leave + 3 shifts | Required 24h, OK | U |
| TC-10 | No clash with leave | R4 | Shift on approved leave day | LEAVE_CLASH error | U |
| TC-11 | Minimum coverage | R5 | 1 agent, min 2 | 5 warnings, no errors | U |
| TC-12 | Weekend coverage uses weekend minimum | R5 | 2 weekday agents, weekend min 1 | Warnings for Sat, Sun only | U |
| TC-13 | Every weekday worked | R6 | Friday missing | WEEKDAYS error | U |
| TC-14 | One shift per day | R8 | Two shifts on Monday | DOUBLE_BOOKING | U |
| TC-15 | Edit diff | manual edits | Change one day | Only FIXED_TIMING reported | U |
| TC-16 | Generator: client constraints | `generator.test.ts` | 10 Vouchers + 20 Ticketing | No violations; Vouchers all Morning; Ticketing 10 UK / 10 ES; nobody on night | U, E |
| TC-17 | Generator: weekdays & fixed timing | generator | same | Every agent Mon–Fri, one template | U |
| TC-18 | Weekend duty | generator | min weekend 2 | 6 agents, Sat + Sun each | U |
| TC-19 | Deterministic | generator | run twice | identical output | U |
| TC-20 | Priority SENIORITY | generator | 4 agents want UK, capacity 2 | 2 most senior get UK, 2 notes | U, E |
| TC-21 | Priority FIRST_COME | generator | same | earliest requests win | U |
| TC-22 | Priority ROTATION | generator | t1,t2 honoured last week | t3,t4 first | U |
| TC-23 | Invalid preference ignored | generator | Vouchers prefers UK | stays Morning | U |
| TC-24 | Stable timings | generator | previous template set | kept | U |
| TC-25 | Weekend fairness order | generator | counts 2/1/1/0 | fewest + longest-ago picked | U |
| TC-26 | Fair over time | generator | 10 weeks, 10 agents, 2/weekend | each exactly 2 weekends | U |
| TC-27 | Leave respected | generator | leave Wednesday | no Wednesday shift, no violation | U |
| TC-28 | Weekend leave | generator | leave Saturday | not picked for weekend | U |

## Swaps and leave (FR6, FR8)

| ID | Test | Steps | Expected | Type |
|----|------|-------|----------|------|
| TC-30 | Cross-team blocked | Riya (Ticketing) → Aarav (Vouchers) | "Swaps are only allowed within the same team: …" | U, E |
| TC-31 | Weekend cover OK | Same timing coworker covers Saturday | No violations | U |
| TC-32 | Cover breaks fixed timing | Spanish coworker covers UK Saturday | FIXED_TIMING | U |
| TC-33 | Weekday give-away rejected | Give away Tuesday | WEEKDAYS + DOUBLE_BOOKING | U, E |
| TC-34 | Week timing swap | UK ↔ Spanish agents | Valid | U |
| TC-35 | Same-timing week swap | UK ↔ UK | "nothing to swap" | U |
| TC-36 | Offer someone else's shift | | "You can only offer your own shift." | U |
| TC-37 | Admin approves swap | Admin → Swaps → Approve | "Swap approved and roster updated."; roster shows ↺ | E |
| TC-38 | Leave coverage warning | 2 agents, min 2, approve 1 day | COVERAGE warning | U |
| TC-39 | Request + approve leave | Agent requests; admin approves | "Leave requested" → "Leave approved" | E |
| TC-40 | Leave on published week | Approve Diya's 2-day leave | "2 shift(s) removed"; roster shows Leave | E |
| TC-41 | Preference saved | Riya picks Spanish for a future week | "Preference saved" | E |

## Attendance, dashboard, reports (FR9–FR13)

| ID | Test | Input | Expected | Type |
|----|------|-------|----------|------|
| TC-50 | Present | on time, stays | PRESENT | U |
| TC-51 | Grace | 10 min late, grace 10 | PRESENT | U |
| TC-52 | Late | 25 min late | LATE, 25 min | U |
| TC-53 | Early leave | leaves 60 min early | EARLY_LEAVE 60 | U |
| TC-54 | Late + early | | LATE (both recorded) | U |
| TC-55 | Absent | no activity after threshold | ABSENT | U |
| TC-56 | Pending | no activity before threshold | PENDING | U |
| TC-57 | Very late | 150 min late | ABSENT | U |
| TC-58 | Leave | onLeave | ON_LEAVE | U |
| TC-59 | Shift running | left 2h in, shift not over | not EARLY_LEAVE | U |
| TC-60 | Activity window | events across days, case-insensitive email | correct first/last | U |
| TC-61 | CSV formats | event / date+time / summary layouts, quotes, BOM | parsed | U |
| TC-62 | CSV errors | missing Email column, bad time | helpful row errors | U |
| TC-63 | CSV import | upload 2 rows for Riya | "Imported 2 activity rows"; Riya Present | E |
| TC-64 | Correction | Admin sets Absent with reason | "Attendance corrected."; audit entry with reason | E |
| TC-65 | Sync now | Dashboard button | "Synced N shift(s)" | E |
| TC-66 | Dashboard | Admin home | 4 cards visible | E |
| TC-67 | Monthly aggregation | fixture month | hours/lates/absences/leave/weekends correct | U |
| TC-68 | Excel export | Reports → Export | `shiftsync-YYYY-MM.xlsx`, valid zip | E |
| TC-69 | Notifications | After publish, Aarav opens Notifications | "Roster published…" | E |

## Time zones (NFR2)

| ID | Test | Expected | Type |
|----|------|----------|------|
| TC-70 | IST → UTC | 12:30 IST = 07:00Z | U |
| TC-71 | Overnight | 22:00–07:00 ends next day | U |
| TC-72 | DST winter | UK 07:00 GMT, Spain 08:00 CET | U |
| TC-73 | DST summer | UK 08:00 BST, Spain 09:00 CEST | U |
| TC-74 | Server TZ independence | CI runs everything with `TZ=UTC` | M/CI |

## Security (FR1, NFR3)

| ID | Test | Expected | Type |
|----|------|----------|------|
| TC-80 | Wrong password | generic error, no user enumeration | E |
| TC-81 | Anonymous → /admin | redirect to /login?next=/admin | E |
| TC-82 | Agent → /admin/users | redirect to /my-shifts | E |
| TC-83 | Agent → admin API | 403 | E |
| TC-84 | Cron without secret | 401 | E |
| TC-85 | Deactivated user | can't sign in; existing session rejected on next request | M |

## Manual test checklist (per phase)

1. **Login** as admin and as an agent (credentials in README). Sign out.
2. **Roster** — open Team roster, filter by team/day/shift; on a phone, check the day view.
3. **Generate** next week → read Rule check & notes → edit one shift with a reason → Publish.
4. **Agent** sees the new week in My shifts with UK and Spain times; notification arrives.
5. **Swap** — request a weekend cover with a same-timing coworker; log in as the coworker, accept;
   approve as admin; check ↺ in the roster and the audit log.
6. **Leave** — request leave; approve as admin (accept coverage warnings if shown); check the roster.
7. **Attendance** — Sync now; correct a record; upload a CSV; check the agent's My attendance.
8. **Reports** — export the month and open it in Excel.
9. **Settings** — change the grace period; Sync now; statuses update.
