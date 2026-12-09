# Pennywise Expense Tracker

A daily income, expense, savings, and pending-income tracker backed by a Node.js/Express API and MySQL database.

## Requirements

- Node.js 20 or newer
- MySQL 8.0 or newer

## Set up MySQL

1. Copy `.env.example` to `.env` and set `DB_USER` and `DB_PASSWORD` to a MySQL account that can create/use the `expense_tracker` database. Keep `.env` private; it is ignored by Git.
2. Run `backend/database/schema.sql` in MySQL Workbench, or execute it with the MySQL command-line client:

   ```text
   mysql -u your_mysql_user -p < backend/database/schema.sql
   ```

The schema creates the `expense_tracker` database and its `transactions` and `pending_income` tables.

## Install and run

From this directory, run:

```text
npm install
npm start
```

Open `http://127.0.0.1:3000`. The server binds to localhost by default and serves both the app and its API. Do not expose this personal, unauthenticated app to a public network.

## Data behavior

- Transactions and pending income are stored in MySQL.
- Pending income is excluded from budget and savings totals until marked received. Marking it received atomically removes the pending item and adds an income transaction.
- If existing browser-local entries are found, the app imports them into MySQL (skipping duplicate IDs). The browser copy is removed only after the server confirms the import.
- If you previously opened the app directly as a `file://` page, export the old browser data from its connection notice, then choose **Import browser backup** after opening the server version.
- Amounts are stored as `DECIMAL(12,2)` and displayed in INR.

## Features

- Add, filter, and delete income and expense transactions with optional time.
- Track expected income by amount, source, and optional expected date.
- Review monthly income, expenses, and savings.
- See a daily expense chart for the last seven days.

## Project layout

- `frontend/` contains the HTML, CSS, and browser JavaScript.
- `backend/` contains the Express API and the MySQL schema under `backend/database/`.
- The root contains npm scripts, dependencies, and local environment configuration.
