# Attendance Website

A simple attendance app: the admin logs in with a password, then marks a
pre-imported roster present one by one. The app records it under today's date
automatically.

## Features

- **Admin password login** — the password is hashed with bcrypt and stored in the
  database (SQLite). The first time you open the app it asks you to set a password;
  you can change it later under **Settings**.
- **Roster management** — bulk import (one name per line, or paste CSV and the first
  column is used; you can also load a .txt/.csv file), add a single person, remove
  (history kept) or delete permanently.
- **Today's attendance** — today's date is detected automatically; each person has a
  Present/Absent button, tap to toggle. A date picker lets you view / back-fill other days.
- **History** — see how many were present on each day; click in to keep editing.
- **CSV export** — exports a people × dates matrix of who was present, opens cleanly in
  Excel/Sheets (includes a UTF-8 BOM).

## Run

Requires Node.js 18+ (tested on Node 22).

```bash
npm install      # install dependencies (once)
npm start        # start the server
```

Then open http://localhost:3000

- First launch: you'll be asked to set the admin password.
- Change the port: `PORT=8080 npm start`
- Data lives in `data/attendance.db` (git-ignored). Back up that file to back up everything.

## Reset password / data

- **Forgot the password:** delete `data/attendance.db` (this wipes all data); on restart
  you'll go through first-time setup again.
- To start completely fresh: delete the whole `data/` folder.

## Deploy to the public internet (optional)

By default the app listens on localhost. To let others reach it:

1. Put it on a server, set `PORT`, and front it with an HTTPS reverse proxy (Nginx / Caddy).
2. In production, always use HTTPS and turn on the session cookie's `secure` flag
   (see the `cookieSession` config in `server.js`).

## Stack

Express · EJS · SQLite (better-sqlite3) · cookie-session · bcryptjs
