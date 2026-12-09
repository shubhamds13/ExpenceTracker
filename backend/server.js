"use strict";

const crypto = require("node:crypto");
const path = require("node:path");
require("dotenv").config({ path: path.join(__dirname, "..", ".env") });

const express = require("express");
const mysql = require("mysql2/promise");

const app = express();
const port = Number(process.env.PORT || 3000);
const host = process.env.HOST || "127.0.0.1";
const pool = mysql.createPool({
  host: process.env.DB_HOST || "127.0.0.1",
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME || "expense_tracker",
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
  dateStrings: true,
  decimalNumbers: true,
});

app.use(express.json({ limit: "1mb" }));

function httpError(status, message) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function isValidDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function normalizeAmount(value) {
  const amount = Number(value);
  if (
    !Number.isFinite(amount) ||
    amount <= 0 ||
    amount > 9999999999.99 ||
    Math.abs(amount * 100 - Math.round(amount * 100)) > 1e-8
  ) {
    throw httpError(400, "Amount must be positive and have no more than two decimal places.");
  }
  return amount;
}

function normalizeId(value) {
  if (typeof value !== "string" || !/^[A-Za-z0-9._-]{1,64}$/.test(value)) {
    throw httpError(400, "A valid transaction ID is required.");
  }
  return value;
}

function normalizeTransaction(value, includeId = false) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw httpError(400, "A transaction object is required.");
  }
  if (value.type !== "income" && value.type !== "expense") {
    throw httpError(400, "Transaction type must be income or expense.");
  }
  if (typeof value.category !== "string" || !value.category.trim() || value.category.trim().length > 80) {
    throw httpError(400, "A category of up to 80 characters is required.");
  }
  if (!isValidDate(value.date)) {
    throw httpError(400, "A valid transaction date is required.");
  }

  let time = null;
  if (value.time !== undefined && value.time !== null && value.time !== "") {
    if (typeof value.time !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value.time)) {
      throw httpError(400, "Transaction time must use HH:mm format.");
    }
    time = `${value.time}:00`;
  }

  const description = typeof value.description === "string" ? value.description.trim() : "";
  if (description.length > 80) {
    throw httpError(400, "Description must be 80 characters or fewer.");
  }

  return {
    id: includeId ? normalizeId(value.id) : crypto.randomUUID(),
    type: value.type,
    amount: normalizeAmount(value.amount),
    category: value.category.trim(),
    date: value.date,
    time,
    description,
  };
}

function normalizePendingIncome(value, includeId = false) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw httpError(400, "A pending income object is required.");
  }
  const person = typeof value.person === "string" ? value.person.trim() : "";
  if (!person || person.length > 80) {
    throw httpError(400, "A source name of up to 80 characters is required.");
  }
  const expectedDate =
    value.expectedDate === undefined || value.expectedDate === null || value.expectedDate === ""
      ? null
      : value.expectedDate;
  if (expectedDate !== null && !isValidDate(expectedDate)) {
    throw httpError(400, "Expected date must be a valid date.");
  }
  return {
    id: includeId ? normalizeId(value.id) : crypto.randomUUID(),
    person,
    amount: normalizeAmount(value.amount),
    expectedDate,
  };
}

function mapTransaction(row) {
  return {
    id: row.id,
    type: row.type,
    amount: Number(row.amount),
    category: row.category,
    date: row.date,
    time: row.time || "",
    description: row.description || "",
  };
}

function mapPendingIncome(row) {
  return {
    id: row.id,
    person: row.person,
    amount: Number(row.amount),
    expectedDate: row.expectedDate || "",
  };
}

async function getAppData(executor = pool) {
  const [transactionRows] = await executor.execute(
    `SELECT id, type, amount, category,
            DATE_FORMAT(transaction_date, '%Y-%m-%d') AS date,
            TIME_FORMAT(transaction_time, '%H:%i') AS time,
            description
       FROM transactions
      ORDER BY transaction_date DESC, COALESCE(transaction_time, '00:00:00') DESC, created_at DESC`,
  );
  const [pendingRows] = await executor.execute(
    `SELECT id, person, amount,
            DATE_FORMAT(expected_date, '%Y-%m-%d') AS expectedDate
       FROM pending_income
      ORDER BY expected_date IS NULL, expected_date ASC, created_at ASC`,
  );
  return {
    transactions: transactionRows.map(mapTransaction),
    pendingIncome: pendingRows.map(mapPendingIncome),
  };
}

async function insertTransaction(executor, transaction) {
  await executor.execute(
    `INSERT INTO transactions
      (id, type, amount, category, transaction_date, transaction_time, description)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      transaction.id,
      transaction.type,
      transaction.amount,
      transaction.category,
      transaction.date,
      transaction.time,
      transaction.description,
    ],
  );
}

async function insertPendingIncome(executor, item) {
  await executor.execute(
    `INSERT INTO pending_income (id, person, amount, expected_date)
     VALUES (?, ?, ?, ?)`,
    [item.id, item.person, item.amount, item.expectedDate],
  );
}

app.get("/api/health", async (request, response) => {
  await pool.query("SELECT 1");
  response.json({ status: "ok", database: "connected" });
});

app.get("/api/bootstrap", async (request, response) => {
  response.json(await getAppData());
});

app.get("/api/transactions", async (request, response) => {
  const data = await getAppData();
  response.json(data.transactions);
});

app.post("/api/transactions", async (request, response) => {
  const transaction = normalizeTransaction(request.body);
  await insertTransaction(pool, transaction);
  response.status(201).json(transaction);
});

app.delete("/api/transactions/:id", async (request, response) => {
  const id = normalizeId(request.params.id);
  const [result] = await pool.execute("DELETE FROM transactions WHERE id = ?", [id]);
  if (result.affectedRows === 0) {
    throw httpError(404, "Transaction not found.");
  }
  response.json({ deleted: true });
});

app.get("/api/pending-income", async (request, response) => {
  const data = await getAppData();
  response.json(data.pendingIncome);
});

app.post("/api/pending-income", async (request, response) => {
  const item = normalizePendingIncome(request.body);
  await insertPendingIncome(pool, item);
  response.status(201).json(item);
});

app.delete("/api/pending-income/:id", async (request, response) => {
  const id = normalizeId(request.params.id);
  const [result] = await pool.execute("DELETE FROM pending_income WHERE id = ?", [id]);
  if (result.affectedRows === 0) {
    throw httpError(404, "Pending income not found.");
  }
  response.json({ deleted: true });
});

app.post("/api/pending-income/:id/receive", async (request, response) => {
  const id = normalizeId(request.params.id);
  const date = request.body && request.body.date;
  if (!isValidDate(date)) {
    throw httpError(400, "A valid received date is required.");
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [rows] = await connection.execute(
      `SELECT id, person, amount
         FROM pending_income
        WHERE id = ?
        FOR UPDATE`,
      [id],
    );
    if (rows.length === 0) {
      throw httpError(404, "Pending income not found.");
    }

    const pending = rows[0];
    const transaction = {
      id: crypto.randomUUID(),
      type: "income",
      amount: Number(pending.amount),
      category: "Other",
      date,
      time: null,
      description: `From ${pending.person}`,
    };
    await insertTransaction(connection, transaction);
    await connection.execute("DELETE FROM pending_income WHERE id = ?", [id]);
    await connection.commit();
    response.json({ ...transaction, time: "" });
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
});

app.post("/api/migrate-local", async (request, response) => {
  const { transactions, pendingIncome } = request.body || {};
  if (!Array.isArray(transactions) || !Array.isArray(pendingIncome)) {
    throw httpError(400, "Transactions and pending income arrays are required.");
  }
  if (transactions.length + pendingIncome.length > 5000) {
    throw httpError(400, "At most 5,000 local records can be imported at once.");
  }
  const normalizedTransactions = transactions.map((item) => normalizeTransaction(item, true));
  const normalizedPendingIncome = pendingIncome.map((item) => normalizePendingIncome(item, true));

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    for (const transaction of normalizedTransactions) {
      await connection.execute(
        `INSERT IGNORE INTO transactions
          (id, type, amount, category, transaction_date, transaction_time, description)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          transaction.id,
          transaction.type,
          transaction.amount,
          transaction.category,
          transaction.date,
          transaction.time,
          transaction.description,
        ],
      );
    }
    for (const item of normalizedPendingIncome) {
      await connection.execute(
        `INSERT IGNORE INTO pending_income (id, person, amount, expected_date)
         VALUES (?, ?, ?, ?)`,
        [item.id, item.person, item.amount, item.expectedDate],
      );
    }
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }

  response.json({ ...(await getAppData()), migrated: true });
});

app.get("/", (request, response) => {
  response.sendFile(path.join(__dirname, "..", "frontend", "index.html"));
});
app.get("/app.js", (request, response) => {
  response.sendFile(path.join(__dirname, "..", "frontend", "app.js"));
});
app.get("/styles.css", (request, response) => {
  response.sendFile(path.join(__dirname, "..", "frontend", "styles.css"));
});

app.use((error, request, response, next) => {
  console.error("Request failed:", error);
  if (response.headersSent) {
    next(error);
    return;
  }
  const status = Number.isInteger(error.status) ? error.status : 500;
  response.status(status).json({
    error: status === 500 ? "The server could not complete the request." : error.message,
  });
});

async function start() {
  if (!process.env.DB_USER) {
    throw new Error("Set DB_USER in your .env file before starting the server.");
  }
  await getAppData();
  app.listen(port, host, () => {
    console.log(`Pennywise is running at http://${host}:${port}`);
  });
}

start().catch((error) => {
  console.error("Could not start Pennywise:", error.message);
  process.exitCode = 1;
});
