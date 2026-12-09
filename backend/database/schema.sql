CREATE DATABASE IF NOT EXISTS expense_tracker
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_0900_ai_ci;

USE expense_tracker;

CREATE TABLE IF NOT EXISTS transactions (
  id VARCHAR(64) NOT NULL PRIMARY KEY,
  type ENUM('income', 'expense') NOT NULL,
  amount DECIMAL(12, 2) NOT NULL,
  category VARCHAR(80) NOT NULL,
  transaction_date DATE NOT NULL,
  transaction_time TIME NULL,
  description VARCHAR(80) NOT NULL DEFAULT '',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_transactions_date (transaction_date, created_at)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS pending_income (
  id VARCHAR(64) NOT NULL PRIMARY KEY,
  person VARCHAR(80) NOT NULL,
  amount DECIMAL(12, 2) NOT NULL,
  expected_date DATE NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_pending_income_expected_date (expected_date, created_at)
) ENGINE=InnoDB;
