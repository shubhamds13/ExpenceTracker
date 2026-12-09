"use strict";

const STORAGE_KEY = "pennywise.transactions.v1";
const PENDING_INCOME_STORAGE_KEY = "pennywise.pending-income.v1";
const currency = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 2,
});
const dateFormatter = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "short",
  year: "numeric",
});
const iconByCategory = {
  "Food & dining": "⌂",
  Transport: "↗",
  Shopping: "◇",
  "Room Rent": "⌂",
  "Bills & utilities": "▤",
  Health: "＋",
  Entertainment: "♫",
  Salary: "↗",
  Freelance: "✳",
  Other: "·",
};

const summaryElements = {
  savings: document.querySelector("#savings-total"),
  income: document.querySelector("#income-total"),
  expenses: document.querySelector("#expense-total"),
};
const transactionList = document.querySelector("#transaction-list");
const emptyState = document.querySelector("#empty-state");
const filterSelect = document.querySelector("#transaction-filter");
const dialog = document.querySelector("#transaction-dialog");
const form = document.querySelector("#transaction-form");
const formError = document.querySelector("#form-error");
const toast = document.querySelector("#toast");
let transactions = [];
let pendingIncome = [];
let toastTimeout;
const connectionStatus = document.querySelector("#connection-status");
const connectionMessage = document.querySelector("#connection-message");
const exportLocalDataButton = document.querySelector("#export-local-data-button");
const importLocalDataButton = document.querySelector("#import-local-data-button");
const localDataFile = document.querySelector("#local-data-file");
const mutationButtons = document.querySelectorAll(
  "#add-expense-button, #empty-add-button, #add-pending-income-button",
);
let legacyBackup = null;

function setAppReady(ready, message = "") {
  mutationButtons.forEach((button) => {
    button.disabled = !ready;
  });
  importLocalDataButton.disabled = !ready;
  connectionStatus.hidden = ready;
  connectionMessage.textContent = message;
}

async function apiRequest(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...options.headers,
    },
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(result.error || `Request failed (${response.status}).`);
  }
  return result;
}

function localDateKey(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function loadTransactions() {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
    if (!Array.isArray(stored)) {
      throw new Error("Saved transactions are not in the expected format.");
    }
    return stored.filter((item) =>
      item &&
      typeof item.id === "string" &&
      (item.type === "income" || item.type === "expense") &&
      typeof item.amount === "number" &&
      Number.isFinite(item.amount) &&
      item.amount > 0 &&
      typeof item.category === "string" &&
      typeof item.date === "string",
    );
  } catch (error) {
    console.error("Could not read legacy local transactions.", error);
    return [];
  }
}

function loadPendingIncome() {
  try {
    const stored = JSON.parse(localStorage.getItem(PENDING_INCOME_STORAGE_KEY) || "[]");
    if (!Array.isArray(stored)) {
      throw new Error("Saved pending income is not in the expected format.");
    }
    return stored.filter((item) =>
      item &&
      typeof item.id === "string" &&
      typeof item.person === "string" &&
      typeof item.amount === "number" &&
      Number.isFinite(item.amount) &&
      item.amount > 0 &&
      (item.expectedDate === undefined || typeof item.expectedDate === "string"),
    ).map((item) => ({
      ...item,
      expectedDate: item.expectedDate || "",
    }));
  } catch (error) {
    console.error("Could not read legacy pending income.", error);
    return [];
  }
}

function showToast(message) {
  toast.textContent = message;
  toast.classList.add("visible");
  window.clearTimeout(toastTimeout);
  toastTimeout = window.setTimeout(() => toast.classList.remove("visible"), 3000);
}

function getMonthTransactions(date) {
  const month = date.getMonth();
  const year = date.getFullYear();
  return transactions.filter((item) => {
    const transactionDate = new Date(`${item.date}T00:00:00`);
    return transactionDate.getMonth() === month && transactionDate.getFullYear() === year;
  });
}

function renderSummary() {
  const now = new Date();
  const currentMonth = getMonthTransactions(now);
  const income = currentMonth.reduce((sum, item) => sum + (item.type === "income" ? item.amount : 0), 0);
  const expenses = currentMonth.reduce((sum, item) => sum + (item.type === "expense" ? item.amount : 0), 0);
  summaryElements.income.textContent = currency.format(income);
  summaryElements.expenses.textContent = currency.format(expenses);
  summaryElements.savings.textContent = currency.format(income - expenses);
}

function renderTransactions() {
  const filter = filterSelect.value;
  const visible = transactions
    .filter((item) => filter === "all" || item.type === filter)
    .sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id))
    .slice(0, 8);

  transactionList.replaceChildren();
  for (const transaction of visible) {
    const row = document.createElement("tr");
    const nameCell = document.createElement("td");
    const amountCell = document.createElement("td");
    const dateCell = document.createElement("td");
    const actionCell = document.createElement("td");
    const name = document.createElement("div");
    const icon = document.createElement("span");
    const details = document.createElement("div");
    const title = document.createElement("div");
    const category = document.createElement("div");
    const deleteButton = document.createElement("button");

    name.className = "transaction-name";
    icon.className = `transaction-icon ${transaction.type}`;
    icon.setAttribute("aria-hidden", "true");
    icon.textContent = iconByCategory[transaction.category] || "·";
    details.className = "transaction-details";
    title.className = "transaction-title";
    title.textContent = transaction.description || transaction.category;
    category.className = "transaction-category";
    category.textContent = transaction.category;
    name.append(icon, details);
    details.append(title, category);
    nameCell.append(name);

    const date = new Date(`${transaction.date}T00:00:00`);
    const dateLabel = document.createElement("div");
    dateLabel.className = "transaction-date";
    dateLabel.textContent = Number.isNaN(date.getTime()) ? transaction.date : dateFormatter.format(date);
    dateCell.append(dateLabel);
    if (typeof transaction.time === "string" && /^\d{2}:\d{2}$/.test(transaction.time)) {
      const [hours, minutes] = transaction.time.split(":").map(Number);
      if (hours <= 23 && minutes <= 59) {
        const timeLabel = document.createElement("div");
        timeLabel.className = "transaction-time";
        timeLabel.textContent = `${hours % 12 || 12}:${String(minutes).padStart(2, "0")} ${hours < 12 ? "AM" : "PM"}`;
        dateCell.append(timeLabel);
      }
    }
    amountCell.className = `amount ${transaction.type}`;
    amountCell.textContent = `${transaction.type === "income" ? "+" : "−"}${currency.format(transaction.amount)}`;
    deleteButton.className = "delete-button";
    deleteButton.type = "button";
    deleteButton.textContent = "Delete";
    deleteButton.setAttribute("aria-label", `Delete ${transaction.type}: ${title.textContent}`);
    deleteButton.addEventListener("click", () => deleteTransaction(transaction.id));
    actionCell.append(deleteButton);
    row.append(nameCell, dateCell, amountCell, actionCell);
    transactionList.append(row);
  }

  emptyState.hidden = visible.length > 0;
}

function renderPendingIncome() {
  const list = document.querySelector("#pending-income-list");
  const emptyState = document.querySelector("#pending-empty-state");
  list.replaceChildren();

  for (const item of pendingIncome) {
    const row = document.createElement("div");
    const person = document.createElement("div");
    const name = document.createElement("strong");
    const expectedDate = document.createElement("span");
    const amount = document.createElement("strong");
    const actions = document.createElement("div");
    const receivedButton = document.createElement("button");
    const deleteButton = document.createElement("button");

    row.className = "pending-income-row";
    person.className = "pending-income-person";
    name.textContent = item.person;
    expectedDate.className = "pending-income-date";
    if (item.expectedDate) {
      const date = new Date(`${item.expectedDate}T00:00:00`);
      expectedDate.textContent = Number.isNaN(date.getTime())
        ? `Expected ${item.expectedDate}`
        : `Expected ${dateFormatter.format(date)}`;
    } else {
      expectedDate.textContent = "Date not set";
    }
    person.append(name, expectedDate);
    amount.className = "pending-income-amount";
    amount.textContent = currency.format(item.amount);
    actions.className = "pending-income-actions";
    receivedButton.className = "pending-receive-button";
    receivedButton.type = "button";
    receivedButton.textContent = "Mark received";
    receivedButton.setAttribute("aria-label", `Mark income from ${item.person} received`);
    receivedButton.addEventListener("click", () => markPendingIncomeReceived(item.id));
    deleteButton.className = "delete-button";
    deleteButton.type = "button";
    deleteButton.textContent = "Delete";
    deleteButton.setAttribute("aria-label", `Delete pending income from ${item.person}`);
    deleteButton.addEventListener("click", () => deletePendingIncome(item.id));
    actions.append(receivedButton, deleteButton);
    row.append(person, amount, actions);
    list.append(row);
  }

  emptyState.hidden = pendingIncome.length > 0;
}

function renderWeeklyChart() {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const days = [];
  for (let offset = 6; offset >= 0; offset -= 1) {
    const day = new Date(today);
    day.setDate(today.getDate() - offset);
    days.push(day);
  }

  const totals = days.map((day) => {
    const key = localDateKey(day);
    return transactions
      .filter((item) => item.type === "expense" && item.date === key)
      .reduce((sum, item) => sum + item.amount, 0);
  });
  const maxAmount = Math.max(...totals, 1);
  const chart = document.querySelector("#weekly-chart");
  chart.replaceChildren();
  days.forEach((day, index) => {
    const column = document.createElement("div");
    const track = document.createElement("div");
    const bar = document.createElement("div");
    const label = document.createElement("span");
    const isToday = index === days.length - 1;
    column.className = `chart-day${isToday ? " today" : ""}`;
    track.className = "chart-bar-track";
    bar.className = "chart-bar";
    bar.style.height = `${totals[index] === 0 ? 0 : Math.max(5, (totals[index] / maxAmount) * 100)}%`;
    label.className = "chart-day-label";
    label.textContent = new Intl.DateTimeFormat("en", { weekday: "short" }).format(day);
    column.title = `${dateFormatter.format(day)}: ${currency.format(totals[index])}`;
    track.append(bar);
    column.append(track, label);
    chart.append(column);
  });

  const start = days[0];
  const end = days[days.length - 1];
  document.querySelector("#week-total").textContent = currency.format(totals.reduce((sum, amount) => sum + amount, 0));
  document.querySelector("#chart-range").textContent = `${start.getDate()} – ${end.getDate()} ${new Intl.DateTimeFormat("en", { month: "short" }).format(end)}`;
}

function render() {
  renderSummary();
  renderTransactions();
  renderPendingIncome();
  renderWeeklyChart();
}

function openDialog() {
  form.reset();
  document.querySelector("#date").value = localDateKey(new Date());
  formError.textContent = "";
  dialog.showModal();
  document.querySelector("#amount").focus();
}

async function deleteTransaction(id) {
  try {
    await apiRequest(`/api/transactions/${encodeURIComponent(id)}`, { method: "DELETE" });
    transactions = transactions.filter((item) => item.id !== id);
    render();
    showToast("Transaction deleted.");
  } catch (error) {
    console.error("Could not delete transaction.", error);
    showToast(error.message);
  }
}

async function deletePendingIncome(id) {
  try {
    await apiRequest(`/api/pending-income/${encodeURIComponent(id)}`, { method: "DELETE" });
    pendingIncome = pendingIncome.filter((item) => item.id !== id);
    renderPendingIncome();
    showToast("Pending income deleted.");
  } catch (error) {
    console.error("Could not delete pending income.", error);
    showToast(error.message);
  }
}

async function markPendingIncomeReceived(id) {
  try {
    const transaction = await apiRequest(
      `/api/pending-income/${encodeURIComponent(id)}/receive`,
      {
        method: "POST",
        body: JSON.stringify({ date: localDateKey(new Date()) }),
      },
    );
    transactions = [transaction, ...transactions];
    pendingIncome = pendingIncome.filter((item) => item.id !== id);
    render();
    showToast("Income marked received and added to transactions.");
  } catch (error) {
    console.error("Could not mark pending income as received.", error);
    showToast(error.message);
  }
}

const pendingIncomeDialog = document.querySelector("#pending-income-dialog");
const pendingIncomeForm = document.querySelector("#pending-income-form");
const pendingFormError = document.querySelector("#pending-form-error");

function openPendingIncomeDialog() {
  pendingIncomeForm.reset();
  pendingFormError.textContent = "";
  pendingIncomeDialog.showModal();
  document.querySelector("#pending-amount").focus();
}

async function initializeApp() {
  setAppReady(false, "Connecting to the database…");
  try {
    let data = await apiRequest("/api/bootstrap");
    const legacyTransactions = loadTransactions();
    const legacyPendingIncome = loadPendingIncome();
    if (legacyTransactions.length > 0 || legacyPendingIncome.length > 0) {
      data = await apiRequest("/api/migrate-local", {
        method: "POST",
        body: JSON.stringify({
          transactions: legacyTransactions,
          pendingIncome: legacyPendingIncome,
        }),
      });
      if (data.migrated) {
        try {
          localStorage.removeItem(STORAGE_KEY);
          localStorage.removeItem(PENDING_INCOME_STORAGE_KEY);
        } catch (error) {
          console.error("Imported data, but could not remove the old local copy.", error);
          showToast("Data imported; the old browser copy could not be removed.");
        }
      }
    }

    transactions = data.transactions;
    pendingIncome = data.pendingIncome;
    render();
    setAppReady(true);
  } catch (error) {
    console.error("Could not initialize the expense tracker.", error);
    if (location.protocol === "file:") {
      legacyBackup = {
        transactions: loadTransactions(),
        pendingIncome: loadPendingIncome(),
      };
      exportLocalDataButton.hidden =
        legacyBackup.transactions.length === 0 && legacyBackup.pendingIncome.length === 0;
    }
    setAppReady(false, `Database connection failed: ${error.message}`);
  }
}

document.querySelector("#today-label").textContent = new Intl.DateTimeFormat("en-IN", {
  weekday: "short",
  day: "numeric",
  month: "short",
  year: "numeric",
}).format(new Date());

document.querySelector("#add-expense-button").addEventListener("click", openDialog);
document.querySelector("#empty-add-button").addEventListener("click", openDialog);
document.querySelector("#close-dialog").addEventListener("click", () => dialog.close());
filterSelect.addEventListener("change", renderTransactions);
document.querySelector("#add-pending-income-button").addEventListener("click", openPendingIncomeDialog);
document.querySelector("#close-pending-dialog").addEventListener("click", () => pendingIncomeDialog.close());
importLocalDataButton.addEventListener("click", () => localDataFile.click());

exportLocalDataButton.addEventListener("click", () => {
  if (!legacyBackup) {
    return;
  }
  const backup = new Blob([JSON.stringify(legacyBackup, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(backup);
  const link = document.createElement("a");
  link.href = url;
  link.download = "pennywise-browser-backup.json";
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
});

localDataFile.addEventListener("change", async () => {
  const file = localDataFile.files[0];
  if (!file) {
    return;
  }
  try {
    const backup = JSON.parse(await file.text());
    if (!backup || !Array.isArray(backup.transactions) || !Array.isArray(backup.pendingIncome)) {
      throw new Error("Choose a valid Pennywise JSON backup.");
    }
    const data = await apiRequest("/api/migrate-local", {
      method: "POST",
      body: JSON.stringify(backup),
    });
    transactions = data.transactions;
    pendingIncome = data.pendingIncome;
    render();
    showToast("Browser backup imported into MySQL.");
  } catch (error) {
    console.error("Could not import browser backup.", error);
    showToast(error.message);
  } finally {
    localDataFile.value = "";
  }
});

form.addEventListener("submit", (event) => {
  event.preventDefault();
  const data = new FormData(form);
  const amount = Number(data.get("amount"));
  const date = String(data.get("date"));
  if (!Number.isFinite(amount) || amount <= 0) {
    formError.textContent = "Enter an amount greater than zero.";
    return;
  }
  if (!date || Number.isNaN(new Date(`${date}T00:00:00`).getTime())) {
    formError.textContent = "Choose a valid transaction date.";
    return;
  }

  const transaction = {
    type: String(data.get("type")),
    amount,
    category: String(data.get("category")),
    date,
    time: String(data.get("time")),
    description: String(data.get("description")).trim(),
  };
  const submitButton = form.querySelector('button[type="submit"]');
  submitButton.disabled = true;
  apiRequest("/api/transactions", {
    method: "POST",
    body: JSON.stringify(transaction),
  }).then((savedTransaction) => {
    transactions = [savedTransaction, ...transactions];
    render();
    dialog.close();
    showToast(`${savedTransaction.type === "income" ? "Income" : "Expense"} added.`);
  }).catch((error) => {
    console.error("Could not save transaction.", error);
    formError.textContent = error.message;
  }).finally(() => {
    submitButton.disabled = false;
  });
});

pendingIncomeForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const data = new FormData(pendingIncomeForm);
  const amount = Number(data.get("amount"));
  const person = String(data.get("person")).trim();
  const expectedDate = String(data.get("expectedDate"));
  if (!Number.isFinite(amount) || amount <= 0) {
    pendingFormError.textContent = "Enter an amount greater than zero.";
    return;
  }
  if (!person) {
    pendingFormError.textContent = "Enter who the money is expected from.";
    return;
  }
  if (expectedDate && Number.isNaN(new Date(`${expectedDate}T00:00:00`).getTime())) {
    pendingFormError.textContent = "Choose a valid expected date.";
    return;
  }

  const item = {
    person,
    amount,
    expectedDate,
  };
  const submitButton = pendingIncomeForm.querySelector('button[type="submit"]');
  submitButton.disabled = true;
  apiRequest("/api/pending-income", {
    method: "POST",
    body: JSON.stringify(item),
  }).then((savedItem) => {
    pendingIncome = [savedItem, ...pendingIncome];
    renderPendingIncome();
    pendingIncomeDialog.close();
    showToast("Pending income added.");
  }).catch((error) => {
    console.error("Could not save pending income.", error);
    pendingFormError.textContent = error.message;
  }).finally(() => {
    submitButton.disabled = false;
  });
});

initializeApp();
