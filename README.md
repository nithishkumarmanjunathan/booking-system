# Smart Appointment Booking System — GlowCare Studio

A beginner-friendly **Smart Appointment Booking System** built for a fictional salon (**GlowCare Studio**). Customers can book, reschedule, and cancel appointments through a chat-style React interface, while the business owner can track and manage all bookings in an Admin Dashboard.

---

## Project Structure (Only 6 Core Files!)

```text
booking-system/
├── package.json        # Dependencies and npm run scripts
├── server.js           # Node.js + Express API, IST booking rules, chat parser & SQLite DB
├── index.html          # Main HTML page + responsive CSS
├── src/
│   ├── App.jsx         # Top bar switching between Customer Chat & Admin Dashboard
│   ├── Customer.jsx    # Customer chat UI, slot grid, confirm, reschedule & cancel
│   └── Admin.jsx       # Owner dashboard (stats, search, filters, status updates)
└── README.md           # Setup instructions, test guide, AI note & learnings
```

*(When you run the app, SQLite automatically creates `bookings.db` in this folder.)*

---

## Prerequisites & How to Run

- **Node.js 22.5+** (uses Node's built-in `node:sqlite`, so no native database compilation is required)

1. **Install packages:**
   ```bash
   npm install
   ```
   *(On Windows PowerShell, if `npm` gives a script-execution policy error, run `npm.cmd install` and `npm.cmd run dev` instead.)*

2. **Start both Backend (`:3001`) and Frontend (`:5173`):**
   ```bash
   npm run dev
   ```

3. Open the local URL shown in your terminal (usually `http://localhost:5173`).

---

## Deploying from GitHub (Free Hosting on Render)

> **Why GitHub Pages won't work:** GitHub Pages only hosts static HTML pages and cannot run Node.js (`server.js`) or SQLite. Instead, connect your GitHub repo to **Render.com** (free):

1. Push this repo to GitHub.
2. Go to [render.com](https://render.com) → **New +** → **Web Service** → select your GitHub repository.
3. Use these settings:
   - **Build Command:** `npm install && npm run build`
   - **Start Command:** `npm start`
   - **Environment Variable:** `NODE_VERSION` = `22` (or higher)
4. Click **Deploy Web Service** — Render gives you a live `https://...onrender.com` link serving both the React UI and the backend API!

---

## Accessing the Admin Dashboard (Secret Owner Entry)

To keep the customer booking page clean, the **Owner Desk (Admin Dashboard)** is hidden from regular customers:
1. Click **`Book Appointment`** (or the **`GlowCare Studio`** title) **5 times** quickly.
2. Enter the secret password: **`admin123`** (configurable via `ADMIN_PASSWORD` at the top of `server.js`).
3. Click **Exit to Booking** anytime to lock and return to the customer screen.

---

## Booking Rules Implemented (Backend Validated in IST)

- **Working days:** Monday–Saturday (Sundays blocked)
- **Working hours:** 9:00 AM – 5:00 PM IST, 30-minute slots (`09:00` to `16:30`)
- **Blocked automatically:** Past dates/times, Sundays, outside working hours, and duplicate slots
- **Smart alternatives:** Offers up to 5 nearby open slots when the requested time is unavailable
- **Safe reschedule & cancel:** Cancelling releases the slot immediately; rescheduling keeps the original booking untouched if the new slot is unavailable
- **Persistence:** All bookings and statuses are stored in `bookings.db` (SQLite) across refreshes

---

## 5 Manual Test Scenarios (For Demo & Verification)

1. **Successful Booking**
   - Enter your name, select `Haircut`, type `"Book tomorrow at 4 PM"` in chat, click **Confirm**.
   - **Expected:** Booking saves to `bookings.db` and displays a unique reference like `BK-1001`. Refreshing the page keeps it visible in Admin Dashboard.
2. **Duplicate Booking**
   - Try booking the exact same date & `4:00 PM` slot again with another customer name.
   - **Expected:** Backend returns `409`, blocks the double-booking, and suggests alternative available slots.
3. **Invalid Date / Time**
   - Try `"Sunday at 11 AM"`, a past date, or `6:00 PM`.
   - **Expected:** Rejected with a clear explanation (Sunday closed / past date / outside 9 AM–5 PM IST) plus alternative open slots.
4. **Cancellation**
   - Look up `BK-1001` under **Reschedule or Cancel Booking** (or in **Admin Dashboard**) and click **Cancel**.
   - **Expected:** Status changes to `Cancelled`, the `Cancelled` stat increases, and `4:00 PM` becomes available again for booking.
5. **Rescheduling**
   - Book two slots (e.g., `11:00 AM` and `4:00 PM`). Try rescheduling the `11:00 AM` booking to `4:00 PM`.
   - **Expected:** Blocked with alternative slots, and the original `11:00 AM` booking stays intact. Rescheduling to a free slot (`11:30 AM`) succeeds and updates the database.

---

## Quick Interview Reference (Making Live Changes)

At the top of `server.js`:
- To add a new service, edit the `SERVICES` array.
- To change opening or closing hours, edit `OPEN_HOUR` or `CLOSE_HOUR`.

---

## AI Tools Used & What I Learned

- **AI tools used:** Used an AI coding assistant to understand project architecture, plan a minimal React + Node.js + SQLite structure, build the UI/API, and document test cases.
- **What I learned:**
  - How a **Frontend (React)** talks to a **Backend API (Express)** via `fetch` (`GET`, `POST`, `PATCH`).
  - Why **backend validation** matters so invalid dates, Sundays, and double-bookings are blocked even at the database level (`SQLite` unique index).
  - How **rescheduling safely** means validating the new slot *before* updating the existing booking.
  - How **IST timezone** handling ensures "today", "tomorrow", and past-slot checks stay accurate.
