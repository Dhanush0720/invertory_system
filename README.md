# Nirvahana: College Inventory and Hostel Mess Management

Nirvahana runs a college's store room and hostel kitchen in one app: stock, daily usage, supplier orders, staff attendance and alerts. It works as a website and as an installable phone app, in English and Telugu.

Kitchen staff don't need to read or type. They can tap pictures or speak in Telugu, and the app reads the result back to them. Staff and suppliers can also use plain WhatsApp messages.

**Contents:**
[Features](#features) ·
[Architecture](#architecture) ·
[Tech stack](#tech-stack) ·
[User roles](#user-roles) ·
[Workflows](#workflows) ·
[Data model](#data-model) ·
[API reference](#api-reference) ·
[Getting started](#getting-started) ·
[Environment variables](#environment-variables) ·
[Testing](#testing) ·
[Deployment](#deployment) ·
[Security](#security) ·
[Project structure](#project-structure) ·
[Known limits](#known-limits)

---

## Features

**Hostel mess**
- Stock catalog with Telugu names, extra spellings, units, prices and suppliers
- Quick Entry: log what was cooked by voice or by typing
- Order for tomorrow: kitchen staff send a list, and the manager checks and approves it
- Stock Count: enter what is really on the shelf; every difference is recorded
- Weekly menu, demand forecast, purchases, food served, and vegetable and grocery logs
- Excel import, with Excel and PDF export

**College inventory**
- Items with bills, warranty and maintenance dates, and documents
- Distribution to departments, returns, and department budgets
- Analytics dashboard, invoice photo reading, and a question box ("Ask Nirvahana")
- Audit log of item changes

**Operations**
- Today page and a daily WhatsApp summary for the manager
- Staff list, attendance, leave requests and no-show alerts
- Low-stock alerts that open and close by themselves
- Works offline for kitchen entries, which are sent when the connection returns

---

## Architecture

```mermaid
flowchart LR
    subgraph People
        K[Kitchen staff]
        M[Manager / Admin]
        S[Suppliers]
    end

    subgraph Phone["Browser or installed app"]
        UI[React app]
        SW[Service worker<br/>app files only]
        Q[(IndexedDB<br/>unsent entries)]
    end

    subgraph Server["Node.js + Express API"]
        R[Routes<br/>sign-in, roles, validation]
        SV[Services<br/>stock, orders, alerts, parser]
        J[Scheduler<br/>runs every 5 minutes]
    end

    DB[(MongoDB)]
    G[Google Gemini<br/>speech, photos, text]
    W[WhatsApp<br/>OpenWA, Cloud API or CallMeBot]

    K --> UI
    M --> UI
    UI --- SW
    UI --- Q
    UI -->|HTTPS + JWT| R
    R --> SV
    J --> SV
    SV --> DB
    SV --> G
    SV <--> W
    W <--> K
    W <--> M
    W <--> S
```

### Main design decisions

| Decision | Reason |
|---|---|
| All mess usage goes through `services/consumption.js` | The app and WhatsApp follow the same stock rules |
| Stock is reduced only if enough is left, in a single database operation | Two people saving at once cannot push stock below zero |
| Every phone entry carries its own ID | An entry sent twice after a lost connection is counted once |
| The AI only suggests; a person confirms in the app | Voice results are shown and read back before anything is saved |
| Fixed rules decide stock alerts, not AI | Alerts are predictable and not repeated |
| Job state is kept in the database | Jobs survive restarts and don't run twice |
| Nothing reaches a supplier without approval | The manager stays in control of spending |

Typed usage sent by **WhatsApp** has no confirm screen. It is logged straight away, and the reply offers `UNDO` for 30 minutes.

---

## Tech stack

| Layer | Technology |
|---|---|
| Frontend | React 18, React Router 7, Axios, Recharts |
| Phone app | Web manifest, service worker, IndexedDB, MediaRecorder, Web Speech |
| Files | jsPDF, SheetJS (xlsx) |
| Backend | Node.js, Express 4, Multer, node `fetch` |
| Database | MongoDB with Mongoose 9 |
| AI | Google Gemini; optional local Ollama for some college inventory features |
| WhatsApp | OpenWA gateway, Meta Cloud API, CallMeBot |
| Security | JWT, bcryptjs, Helmet, express-rate-limit, express-mongo-sanitize |
| Hosting | Vercel (frontend), Render (backend) |

---

## User roles

| Role | Who | Main screens |
|---|---|---|
| `admin` | Administrator | Everything, including Users, Master Data and Audit Logs |
| `mess` | Mess manager | Today, Staff, Orders, Inbox, Quick Entry, Order for tomorrow, Mess, Stock Count |
| `mess_staff` | Kitchen staff | Quick Entry, Order for tomorrow, Stock Count |
| `staff` | Estate manager | Today, Staff, Orders, Inbox, Quick Entry, Mess, Inventory, Distributions, Analytics, Alerts |
| `viewer` | Read only | Same screens as `staff`, except Quick Entry |

The server checks the role on every request, not only in the menu. Only `admin` and `mess` can add, edit or delete mess stock items. Kitchen staff never receive prices or supplier contacts, even from the API.

New sign-ups become an inactive `viewer` until an admin approves them.

---

## Workflows

### 1. Log kitchen usage by voice

```mermaid
sequenceDiagram
    actor C as Cook
    participant A as Phone app
    participant B as Server
    participant G as Gemini
    participant D as MongoDB

    C->>A: Taps the mic and speaks in Telugu
    A->>B: POST /api/ops/voice-usage (sound)
    B->>D: Read the stock list
    B->>G: Sound + stock list (25 s limit)
    G-->>B: Item IDs and amounts
    B->>B: Check IDs, limits and units
    B-->>A: Items found + unclear words
    A-->>C: Shows pictures and reads them aloud
    C->>A: Corrects if needed, taps Save
    A->>B: POST /api/mess/consumption
    B->>D: Reduce stock, save the entry
    B->>B: Re-check low-stock alerts
```

What happens when something goes wrong:

| Situation | Result |
|---|---|
| Phone is offline | The recording is kept on the phone and sent later |
| Server or Gemini is too slow | The recording is kept and tried again |
| Gemini key is missing, refused or over its limit | The app switches to the phone's own speech recognition, if it has one |
| Not enough stock | Nothing is saved, and the message says what is available |

Typed text is read by a local parser first. Gemini is used only when that parser cannot read everything.

### 2. Order for tomorrow

```mermaid
stateDiagram-v2
    [*] --> pending_approval: Staff list or forecast
    pending_approval --> pending_approval: Manager edits
    pending_approval --> sent: Manager approves
    sent --> confirmed: Supplier replies yes
    sent --> received: All goods arrive
    confirmed --> received: All goods arrive
    sent --> confirmed: Part of the goods arrive
    pending_approval --> cancelled
    sent --> cancelled
    confirmed --> cancelled
    received --> [*]
    cancelled --> [*]
```

1. Kitchen staff send a list by tapping pictures, speaking, or using WhatsApp (a typed list or a photo of the paper).
2. The server makes one order per supplier. Items without a supplier go into their own order.
3. The manager is told on WhatsApp straight away.
4. The manager corrects quantities or the supplier, then approves.
5. The supplier gets the order on WhatsApp. If WhatsApp fails, the order stays pending, and the manager can send it by hand.
6. When goods arrive, stock goes up and a purchase is recorded for each item.

WhatsApp order lists accept vegetables and dairy only.

### 3. Offline entries

1. If a request gets no answer, the app stores the entry in IndexedDB on the phone.
2. It tries again every 30 seconds while the app is open, when the internet returns, and when the app is reopened.
3. A saved **recording** still needs the person to check the result before it is logged.
4. A **confirmed** entry is sent by itself, and the server ignores a second copy.

The service worker stores only the app's own files and fonts. College data from the API is never cached.

### 4. WhatsApp messages

| Sender | Message | What happens |
|---|---|---|
| Staff | `in`, `present` or `హాజరు` | Attendance is marked present, or late after 10 minutes |
| Staff | `rice 40kg, oil 5L` | Usage is logged and the remaining stock is sent back |
| Staff | `ORDER tomato 10kg, milk 20L` or a photo of a list | A supplier order waits for approval |
| Staff | `stock rice` | Replies with the current stock |
| Staff | `leave tomorrow fever` | A leave request goes to the manager |
| Staff | `UNDO` | Cancels their last WhatsApp entry (30 minutes) |
| Staff | A message with `urgent`, `emergency`, `fire` or similar | The manager is alerted at any hour |
| Manager | `APPROVE ORD-…`, `REJECT ORD-…` or `CANCEL ORD-…` | Sends or cancels the order |
| Manager | `DIGEST` | Sends the daily summary now |
| Supplier | A "yes" reply | Confirms their latest order |
| Unknown number | Anything | Kept in the Inbox; they are asked to contact the manager |

Voice notes are turned into text first, then handled the same way.

**Sending order:** OpenWA first, then Meta Cloud API, then CallMeBot (manager's number only). If none is set up, the message is only written to the server log.

**Quiet hours:** outside work hours, normal messages to the manager wait in the Inbox for the daily summary. Urgent ones are sent at once.

### 5. Alerts and scheduled jobs

| Job | When | What it does |
|---|---|---|
| No-show check | Every 5 minutes | Marks staff absent after shift start plus their grace time, and suggests who can cover |
| Stock check | About every hour | Opens new alerts and closes ones that are no longer true |
| Daily summary | Once a day, after `DIGEST_TIME` | Drafts orders from the menu, checks stock, and sends the summary |

**Low-stock level for mess items:**

```
reorder point = average daily use (last 14 days) × lead time in days
```

The fixed `threshold` (5 by default) is used when the item is set to manual, or when there are fewer than 3 days of usage.

If the host sleeps when idle, have an external timer call `POST /api/jobs/tick` every 5 minutes with the `x-api-key` header.

### 6. Demand forecast

```
needed   = grams per student × number of students ÷ 1000
shortage = needed − in stock − already ordered
```

The number of students comes from the request, then the last 14 days of served meals, then `DEFAULT_HEADCOUNT`. Items counted in packs, bags or pieces need "kg per unit" filled in.

### 7. Distribute college items

1. An admin or estate manager picks an item, a quantity and a department.
2. The server checks the date and reduces the remaining stock, only if enough is left.
3. The distribution and an audit entry are saved.
4. Returned items go back into stock.

### 8. Reset a password

1. The user enters their email or WhatsApp number.
2. If the account has a number, a 6-digit code is sent by WhatsApp. It lasts 10 minutes and allows 5 tries.
3. If it has no number, or WhatsApp fails, the manager is told so that an admin can set a new password.
4. After a reset, all earlier sign-ins stop working.

---

## Data model

```mermaid
erDiagram
    VENDOR ||--o{ MESS_ITEM : supplies
    VENDOR ||--o{ SUPPLIER_ORDER : receives
    MESS_ITEM ||--o{ MESS_CONSUMPTION : "used in"
    MESS_ITEM ||--o{ MESS_PURCHASE : "bought as"
    MESS_ITEM ||--o{ STOCK_ADJUSTMENT : "counted in"
    MESS_ITEM ||--o{ SUPPLIER_ORDER : "ordered in"
    USER ||--o{ MESS_CONSUMPTION : records
    USER ||--o{ SUPPLIER_ORDER : approves
    ITEM ||--o{ DISTRIBUTION : "given out as"
    ITEM ||--o{ AUDIT_LOG : "tracked by"
    LOCATION ||--o{ ITEM : holds
    STAFF ||--o{ ATTENDANCE : has
    STAFF ||--o{ LEAVE_REQUEST : asks
```

| Area | Models |
|---|---|
| Mess | `MessItem`, `MessConsumption`, `MessPurchase`, `MessMenu`, `MessServedLog`, `MessVegetableLog`, `DailyGroceriesSupply`, `StockAdjustment` |
| Orders | `SupplierOrder`, `Vendor` |
| College inventory | `Item`, `Distribution`, `Location`, `Department`, `Particular`, `AuditLog` |
| People | `User` (app sign-in), `Staff` (WhatsApp and attendance), `Attendance`, `LeaveRequest` |
| System | `Alert`, `InboxMessage`, `JobRun` |

Stock is held directly in `MessItem.quantity` and `Item.quantityRemaining`.

---

## API reference

The base path is `/api`. Send `Authorization: Bearer <token>` unless the notes say otherwise.

| Path | Purpose | Notes |
|---|---|---|
| `/auth` | `login`, `register`, `me`, `forgot-password`, `reset-password` | Public, except `me` |
| `/users` | Manage accounts | Admin only |
| `/items` | College items, bulk import, bulk delete, bulk distribute | Deleting is admin only |
| `/distributions` | Give out and return items | Deleting is admin only |
| `/locations` | Buildings, floors and rooms | |
| `/master/:type` | Vendors, departments and particulars | Changes are admin only |
| `/uploads` | Item documents: PDF, JPEG, PNG, WEBP up to 10 MB | |
| `/audit` | Item change history | Admin only |
| `/dashboard/stats` | Dashboard numbers | |
| `/alerts` | List, resolve, and `ask` a question | |
| `/agents` | `vision` (invoice photo) and `forecast` (spending) | |
| `/mess` | Items, counts, usage, menu, purchases, served meals, logs, imports | See below |
| `/orders` | Supplier orders | See below |
| `/ops` | Today, inbox, voice, forecast, summary | See below |
| `/staff` | Staff, attendance and leaves | |
| `/whatsapp` | `webhook` (Meta) and `openwa` | Checked by signature, not by sign-in |
| `/jobs` | `tick` and `trigger-agent` | Needs the `x-api-key` header |

`GET /healthz` (without `/api`) returns the server status.

<details>
<summary><b>Mess, orders and operations endpoints</b></summary>

| Method | Path | Purpose |
|---|---|---|
| GET, POST | `/mess/items` | List or add stock items |
| PUT, DELETE | `/mess/items/:id` | Edit or delete an item |
| POST | `/mess/items/:id/count` | Save a physical count |
| GET | `/mess/items/:id/history` | Item history |
| GET | `/mess/adjustments` | Count differences |
| GET, POST | `/mess/consumption` | List or log usage |
| GET | `/mess/menu` | Weekly menu |
| PUT | `/mess/menu/:day` | Change one day's menu |
| GET | `/mess/forecast` | Ingredient demand |
| GET, POST | `/mess/purchases`, `/mess/served-logs`, `/mess/vegetable-logs`, `/mess/groceries-supplies` | List or add records |
| DELETE | The same four paths with `/:id` | Delete a record |
| POST | `/mess/bulk-import-items`, `-purchases`, `-consumption`, `-served-logs` | Excel imports |
| POST | `/mess/groceries-supplies/bulk-import` | Excel import |
| GET, POST | `/orders` | List or create orders |
| GET | `/orders/suggest` | Suggested quantities |
| POST | `/orders/request` | Staff list for tomorrow |
| POST | `/orders/draft-from-forecast` | Draft orders from the menu |
| PUT | `/orders/:id` | Edit a pending order |
| POST | `/orders/:id/approve`, `/confirm`, `/cancel`, `/receive` | Move an order forward |
| GET | `/ops/today` | Today page |
| GET | `/ops/inbox` | Inbox messages |
| POST | `/ops/inbox/:id/handled`, `/ops/inbox/handled-all` | Mark as handled |
| GET | `/ops/stock-status` | Reorder point and days left |
| GET | `/ops/forecast` | Ingredient demand |
| POST | `/ops/parse-usage` | Read typed text |
| POST | `/ops/voice-usage` | Read a voice recording (up to 3 MB) |
| POST | `/ops/digest/send` | Send the summary now |
| POST | `/ops/agent/run` | Run the stock check now |

</details>

---

## Getting started

**You need:** Node.js 20.19 to 24, and MongoDB (local or Atlas).

**1. Get the code**

```bash
git clone https://github.com/Dhanush0720/invertory_system.git
cd invertory_system
```

**2. Start the backend**

```bash
cd backend
npm install
cp .env.example .env
npm run dev
```

Before `npm run dev`, set at least these values in `backend/.env`:

```bash
NODE_ENV=development
MONGODB_URI=mongodb://127.0.0.1:27017/college_inventory
JWT_SECRET=<a long random value>
```

Create the random value with:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

**3. Create the first admin (local only)**

Set these in `backend/.env`, start the server once, then set the first one back to `false`:

```bash
ALLOW_DEFAULT_ADMIN_SEED=true
DEFAULT_ADMIN_EMAIL=you@example.com
DEFAULT_ADMIN_PASSWORD=<at least 10 characters>
```

This is ignored when `NODE_ENV=production`.

**4. Start the frontend** in a second terminal

```bash
cd frontend
npm install
npm start
```

Open http://localhost:3000. Requests to `/api` go to the backend on port 5000.

**Just looking?** Choose **Try the demo** on the sign-in page. It uses sample data in your browser and needs no backend. Voice needs a real server.

---

## Environment variables

Every backend setting is listed in [`backend/.env.example`](backend/.env.example). Never commit a real `.env` file.

| Variable | Needed for | Default |
|---|---|---|
| `MONGODB_URI` | **Required** | |
| `JWT_SECRET` | **Required**, 32 characters or more | |
| `JWT_EXPIRE` | How long a sign-in lasts | `8h` |
| `NODE_ENV` | Set to `development` on your own computer. Anything else runs in production mode, and Render always does | `production` |
| `PORT` | Server port | `5000` |
| `FRONTEND_URL` | Websites allowed to call the API, separated by commas | `http://localhost:3000` |
| `TRUST_PROXY` | Set to `true` behind Render or another proxy | `false` |
| `GEMINI_API_KEY` | Voice, photos and AI answers | |
| `GEMINI_MODEL` | Model for voice, photos of lists and messages | `gemini-3.6-flash` |
| `GEMINI_TIMEOUT_MS` | Longest wait for voice and order lists | `25000` |
| `MANAGER_PHONE` | Who gets messages; several numbers separated by commas | `WHATSAPP_NUMBER` |
| `OPENWA_URL`, `OPENWA_API_KEY`, `OPENWA_SESSION_ID` | Sending through OpenWA | |
| `OPENWA_WEBHOOK_SECRET` | Receiving through OpenWA | |
| `WA_TOKEN`, `WA_PHONE_ID` | Sending through Meta Cloud API | |
| `WA_APP_SECRET`, `WA_VERIFY_TOKEN` | Receiving through Meta Cloud API | |
| `WA_TEMPLATE_NOTIFY`, `WA_TEMPLATE_LANG` | Messages outside Meta's 24-hour window | |
| `WHATSAPP_NUMBER`, `WHATSAPP_API_KEY` | CallMeBot | |
| `WA_DRY_RUN` | `true` records messages instead of sending them | `true` in the example file |
| `ENABLE_SCHEDULER` | Built-in timer | on |
| `DIGEST_TIME` | Daily summary time | `07:00` |
| `JOBS_API_KEY` | External timer, 16 characters or more | |
| `COLLEGE_NAME`, `TZ_NAME`, `TZ_OFFSET` | Name and time zone | India time |
| `WORK_START`, `WORK_END` | Work hours for messages | `09:00`, `18:00` |
| `DEFAULT_COUNTRY_CODE`, `DEFAULT_HEADCOUNT` | Phone numbers and forecasts | `91`, `100` |
| `API_RATE_LIMIT_MAX`, `AUTH_RATE_LIMIT_MAX`, `AI_RATE_LIMIT_MAX` | Request limits | `300`, `10`, `60` |

The frontend has one setting: `REACT_APP_API_URL`, the backend address without `/api`. It is read when the app is built.

---

## Testing

Unit tests need no database:

```bash
cd backend
node --test src/tests/matcher.test.js src/tests/orderList.test.js src/tests/openwaInbound.test.js
```

> [!WARNING]
> The integration test **erases the whole database** it connects to. Use an empty local database, never your real one.

```bash
cd backend
MONGODB_URI=mongodb://127.0.0.1:27017/test_inv node src/tests/integration.manual.js
```

In PowerShell:

```powershell
$env:MONGODB_URI='mongodb://127.0.0.1:27017/test_inv'; node src/tests/integration.manual.js
```

The security test attacks a running copy of the server. It also erases its database, so it only accepts a local one whose name starts with `test_`:

```bash
cd backend
MONGODB_URI=mongodb://127.0.0.1:27017/test_sec node src/tests/security.manual.js
```

Frontend build check:

```bash
cd frontend
npm run build
```

---

## Deployment

```mermaid
flowchart LR
    P[Push to main] --> V[Vercel builds the frontend]
    P --> N[Render restarts the backend]
    V --> U[Users]
    U --> N
    N --> D[(MongoDB)]
```

**Backend on Render**

| Setting | Value |
|---|---|
| Root directory | `backend` |
| Build command | `npm install` |
| Start command | `npm start` |
| Environment | `NODE_ENV=production`, `TRUST_PROXY=true`, `FRONTEND_URL=<your Vercel address>`, and the variables above |

Set `WA_DRY_RUN=false` when real WhatsApp messages should go out.

**Frontend on Vercel**

| Setting | Value |
|---|---|
| Root directory | `frontend` |
| Build command | `npm run build` |
| Output directory | `build` |
| Environment | `REACT_APP_API_URL=<your Render address>` |

`frontend/vercel.json` handles page links and security headers. Its content policy allows API calls to this project's Render address only, so change it if the backend moves. The website address is also listed as `LIVE_SITE` in `backend/src/server.js`.

**WhatsApp webhooks**

| Provider | Address |
|---|---|
| OpenWA | `https://<backend>/api/whatsapp/openwa` |
| Meta Cloud API | `https://<backend>/api/whatsapp/webhook` |

A hosted backend cannot reach OpenWA on `localhost`. Give OpenWA a public address, for example through a tunnel.

---

## Security

- Passwords are hashed with bcrypt. New ones need 10 characters with upper case, lower case, a number and a symbol.
- Sign-in tokens last 8 hours by default and stop working after a password reset.
- The sign-in reply is the same for a wrong password and an unknown email.
- Limits per address: 300 requests per 15 minutes, 10 sign-in attempts per 15 minutes, and 60 AI requests per hour.
- WhatsApp webhooks must have a valid signature. Without the secret, they are refused in production.
- AI answers are treated as untrusted: item IDs, amounts and units are checked again.
- Uploaded files are checked by their content, not only by the type the browser reports.
- Development shortcuts are ignored on Render, whatever its settings say.
- Helmet, a strict content policy, allowed-website checks and database query cleaning are switched on.
- The server refuses to start in production with a weak `JWT_SECRET`.

---

## Project structure

```
├── backend/
│   ├── .env.example
│   └── src/
│       ├── server.js          Starts the API, security and routes
│       ├── config/            Settings read from the environment
│       ├── middleware/        Sign-in and role checks
│       ├── routes/            API endpoints
│       ├── services/          Business rules
│       │   ├── consumption.js   Reduces mess stock
│       │   ├── parser.js        Reads voice, photos and text
│       │   ├── matcher.js       Matches names and units
│       │   ├── orders.js        Supplier orders
│       │   ├── orderList.js     WhatsApp order lists
│       │   ├── inbound.js       Handles WhatsApp messages
│       │   ├── whatsapp.js      Sends WhatsApp messages
│       │   ├── alertEngine.js   Low-stock rules
│       │   ├── forecast.js      Menu demand
│       │   ├── attendance.js    Check-in, leave and no-shows
│       │   └── digest.js        Daily summary
│       ├── jobs/              Scheduled work
│       ├── models/            Database models
│       ├── utils/             Validation and other AI helpers
│       └── tests/
└── frontend/
    ├── vercel.json            Hosting and security headers
    ├── public/                Icons, manifest and service worker
    └── src/
        ├── App.js             Page routes
        ├── i18n.js            English and Telugu text
        ├── api/               API calls and demo data
        ├── components/        Shared parts, including VoiceEntry
        ├── context/           Sign-in state
        ├── hooks/             Speaking, online status, phone size
        ├── pages/             One file per screen
        ├── utils/             Offline queue, exports, food pictures
        └── *.css              index, theme, then glass (loaded last)
```

---

## Known limits

- Uploaded documents are stored on the server's own disk. On a host without permanent storage they are lost on redeploy.
- Voice entry matches speech against the stock list, so it needs items (ideally with Telugu names) to exist first.
- A free host that sleeps can take up to a minute to answer the first request.
- Reading answers aloud needs a voice for that language on the phone.
- The audit log covers college items, not mess stock. Mess counts are kept in Stock Count differences.
- Ollama is only tried on the same machine as the backend, on port 11434.

---

## License

Proprietary. For internal college use only.
