# Diagrams (Mermaid)

GitHub, VS Code (Markdown Preview Mermaid Support) and mermaid.live all render these.

## 1. Use-case diagram

Mermaid has no native use-case notation, so actors and use cases are drawn as a flowchart.

```mermaid
flowchart LR
  Agent([👤 Agent])
  Admin([👤 Admin])
  Zoom([⚙️ Zoom Workplace])
  Cron([⏰ Scheduler])

  subgraph ShiftSync
    UC1((Log in))
    UC2((View team roster))
    UC3((View my shifts))
    UC4((Set timing preference))
    UC5((Request swap))
    UC6((Accept / decline swap))
    UC7((Request leave))
    UC8((View my attendance))
    UC9((Generate weekly roster))
    UC10((Edit roster))
    UC11((Publish roster))
    UC12((Approve / reject swap))
    UC13((Approve / reject leave))
    UC14((View dashboard))
    UC15((Correct attendance))
    UC16((Upload Zoom CSV))
    UC17((Sync attendance))
    UC18((Export monthly report))
    UC19((Manage users, teams, templates))
    UC20((Configure settings))
    UC21((View audit log))
  end

  Agent --- UC1 & UC2 & UC3 & UC4 & UC5 & UC6 & UC7 & UC8
  Admin --- UC1 & UC2 & UC9 & UC10 & UC11 & UC12 & UC13 & UC14 & UC15 & UC16 & UC17 & UC18 & UC19 & UC20 & UC21
  Cron --- UC17
  UC17 --- Zoom
  UC9 -. includes .-> RE[[Rule engine]]
  UC10 -. includes .-> RE
  UC5 -. includes .-> RE
  UC12 -. includes .-> RE
  UC13 -. includes .-> RE
```

## 2. ER diagram

```mermaid
erDiagram
  TEAM ||--o{ USER : has
  TEAM ||--o{ WEEKEND_ROTATION : groups
  USER ||--o| WEEKEND_ROTATION : tracks
  USER ||--o{ WEEKLY_TIMING : "works one per week"
  USER ||--o{ ASSIGNMENT : works
  USER ||--o{ PREFERENCE : states
  USER ||--o{ LEAVE_REQUEST : requests
  USER ||--o{ SWAP_REQUEST : "sends (from)"
  USER ||--o{ SWAP_REQUEST : "receives (to)"
  USER ||--o{ NOTIFICATION : receives
  USER ||--o{ AUDIT_LOG : "acts in"
  WEEK ||--o{ WEEKLY_TIMING : contains
  WEEK ||--o{ ASSIGNMENT : contains
  WEEK ||--o{ PREFERENCE : "collects for"
  SHIFT_TEMPLATE ||--o{ WEEKLY_TIMING : "used by"
  SHIFT_TEMPLATE ||--o{ ASSIGNMENT : "used by"
  ASSIGNMENT ||--o| ATTENDANCE_LOG : "measured by"
  ASSIGNMENT ||--o{ SWAP_REQUEST : "offered in (from)"
  ASSIGNMENT ||--o{ SWAP_REQUEST : "taken in (to)"

  USER {
    string id PK
    string name
    string email UK
    string zoomEmail UK
    string passwordHash
    enum role "USER|ADMIN"
    string teamId FK
    date joinDate
    int contractMinHours
    bool active
  }
  TEAM {
    string id PK
    enum name UK "VOUCHERS|TICKETING"
    string displayName
    enum[] allowedPatterns
    bool allowNight
  }
  SHIFT_TEMPLATE {
    string id PK
    string name UK
    enum pattern "MORNING|UK_IST|SPANISH_IST"
    string startTimeIST
    string endTimeIST
    int breakMinutes
    bool isNight
    bool active
  }
  WEEK {
    string id PK
    date weekStart UK
    enum status "DRAFT|PUBLISHED"
    datetime publishedAt
    string[] notes
  }
  WEEKLY_TIMING {
    string id PK
    string weekId FK
    string userId FK
    string templateId FK
  }
  ASSIGNMENT {
    string id PK
    string weekId FK
    string userId FK
    date date
    string templateId FK
    datetime startUtc
    datetime endUtc
    bool isWeekend
    enum source "AUTO|MANUAL|SWAP"
  }
  WEEKEND_ROTATION {
    string id PK
    string userId FK
    string teamId FK
    int weekendsWorkedCount
    date lastWeekendDate
  }
  PREFERENCE {
    string id PK
    string weekId FK
    string userId FK
    enum preferredPattern
    datetime createdAt
  }
  SWAP_REQUEST {
    string id PK
    enum type "DAY|WEEK"
    string fromUserId FK
    string fromAssignmentId FK
    string toUserId FK
    string toAssignmentId FK
    enum status
    string reason
    string decisionNote
  }
  LEAVE_REQUEST {
    string id PK
    string userId FK
    date startDate
    date endDate
    enum type
    string reason
    enum status
    string decidedById FK
  }
  ATTENDANCE_LOG {
    string id PK
    string assignmentId FK
    datetime firstActivity
    datetime lastActivity
    enum status
    int lateMinutes
    int earlyLeaveMinutes
    int workedMinutes
    enum source "ZOOM_API|CSV|MANUAL|MOCK"
    bool manualOverride
  }
  AUDIT_LOG {
    string id PK
    string actorId FK
    string action
    string entity
    string entityId
    json change
    string reason
    datetime timestamp
  }
  NOTIFICATION {
    string id PK
    string userId FK
    string title
    string body
    datetime readAt
  }
  SETTINGS {
    string id PK "global"
    int graceMinutes
    int absentAfterMinutes
    int earlyLeaveMinutes
    int minCoverageWeekday
    int minCoverageWeekend
    enum priorityRule
    enum leaveHoursPolicy
    int weekendLookbackWeeks
    int zoomSyncInterval
  }
```

## 3. Architecture

```mermaid
flowchart TB
  subgraph Browser
    UI[Pages: React Server Components<br/>+ small client components]
  end
  subgraph Vercel["Vercel (Node.js serverless)"]
    Proxy[proxy.ts<br/>optimistic auth redirect]
    Pages[App Router pages]
    Actions[Server Actions<br/>zod validation + requireUser/requireAdmin]
    API[Route Handlers<br/>/api/cron, /api/reports, /api/health]
    Services[Services<br/>roster · swaps · leave · attendance · reports · core]
    subgraph Pure["Pure domain (no I/O, Jest-tested)"]
      Rules[Rule engine]
      Gen[Roster generator]
      Att[Attendance status + CSV parser]
      Rep[Report aggregation]
    end
  end
  DB[(PostgreSQL<br/>Neon / Supabase)]
  Zoom[Zoom REST API]
  SMTP[SMTP server]
  Cron[Vercel Cron / GitHub Actions]

  UI --> Proxy --> Pages
  UI --> Actions
  Pages --> Services
  Actions --> Services
  API --> Services
  Services --> Pure
  Services --> DB
  Services --> Zoom
  Services --> SMTP
  Cron --> API
```

## 4. Sequence — swap request to approval

```mermaid
sequenceDiagram
  actor A as Agent A
  actor B as Agent B (same team)
  actor Ad as Admin
  participant S as ShiftSync
  participant R as Rule engine
  participant DB as Database

  A->>S: Request swap (my Sat shift → B)
  S->>S: Same team? (else "Swaps are only allowed within the same team…")
  S->>R: validateSwap(week, proposal)
  R-->>S: [] or reasons
  S->>DB: SwapRequest PENDING_PEER
  S-->>B: Notification + email
  B->>S: Accept
  S->>R: validateSwap (state may have changed)
  S->>DB: status = PENDING_ADMIN
  S-->>Ad: Notification + email
  Ad->>S: Approve
  S->>R: validateSwap (final check)
  S->>DB: move/exchange assignments (source SWAP), APPROVED, AuditLog
  S-->>A: Notification "Swap approved"
  S-->>B: Notification "Swap approved"
```

## 5. Sequence — weekly roster

```mermaid
sequenceDiagram
  actor Ad as Admin
  participant S as Roster service
  participant G as Generator (pure)
  participant R as Rule engine (pure)
  participant DB as Database

  Ad->>S: Generate draft (week)
  S->>DB: agents, teams, templates, approved leave, preferences,<br/>last week's timings, weekend history
  S->>G: generateRoster(input)
  G->>G: weekly timing per agent (priority rule)
  G->>G: weekdays for everyone (minus leave)
  G->>G: weekend duty — fewest recent weekends
  G->>R: validateWeek()
  R-->>G: violations
  G-->>S: assignments, notes, violations
  S->>DB: replace draft, AuditLog
  Ad->>S: (optional) manual edits — each validated by R
  Ad->>S: Publish
  S->>R: validateWeek()
  alt errors
    S-->>Ad: blocked, list of reasons
  else ok
    S->>DB: PUBLISHED, recompute weekend rotation, AuditLog
    S-->>Ad: "Published, 30 agents notified"
  end
```

## 6. Sequence — Zoom attendance sync

```mermaid
sequenceDiagram
  participant C as Cron / "Sync now"
  participant S as Attendance service
  participant Z as Zoom API
  participant DB as Database

  C->>S: GET /api/cron/zoom-sync (Bearer CRON_SECRET)
  S->>DB: published shifts (yesterday + today) that have started
  S->>Z: POST /oauth/token (account_credentials)
  S->>Z: GET /report/activities?from&to (paged)
  Z-->>S: sign-in / sign-out events
  loop each shift
    S->>S: first/last activity in [start−3h, end+3h]
    S->>S: computeAttendance() → Present/Late/Early/Absent
    S->>DB: upsert AttendanceLog (skip manual corrections)
  end
  S->>DB: AuditLog ATTENDANCE_SYNC
```

## 7. State diagrams

```mermaid
stateDiagram-v2
  direction LR
  [*] --> PENDING_PEER: agent requests
  PENDING_PEER --> PENDING_ADMIN: coworker accepts (re-validated)
  PENDING_PEER --> DECLINED: coworker declines
  PENDING_PEER --> CANCELLED: requester cancels
  PENDING_ADMIN --> APPROVED: admin approves (re-validated, roster updated)
  PENDING_ADMIN --> REJECTED: admin rejects
  PENDING_ADMIN --> CANCELLED: requester cancels
  APPROVED --> [*]
  REJECTED --> [*]
  DECLINED --> [*]
  CANCELLED --> [*]
```

```mermaid
stateDiagram-v2
  direction LR
  [*] --> PENDING: agent requests
  PENDING --> APPROVED: admin approves (coverage/hours checked, shifts removed)
  PENDING --> REJECTED: admin rejects
  PENDING --> CANCELLED: agent cancels
  [*] --> APPROVED: admin records leave
```

```mermaid
stateDiagram-v2
  direction LR
  [*] --> DRAFT: generate
  DRAFT --> DRAFT: regenerate / edit
  DRAFT --> PUBLISHED: publish (no rule errors)
  PUBLISHED --> PUBLISHED: validated edits, approved swaps, approved leave
  PUBLISHED --> DRAFT: unpublish (reason)
```
