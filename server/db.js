import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, 'data');

export function createDb(dbPath = path.join(DATA_DIR, 'sourcebuddy.db')) {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA foreign_keys = ON;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS conversations (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      user_name TEXT NOT NULL,
      channel TEXT NOT NULL DEFAULT 'web',
      bot_version TEXT NOT NULL,
      started_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS traces (
      id TEXT PRIMARY KEY,
      conversation_id TEXT NOT NULL,
      question TEXT NOT NULL,
      retrieved_chunks TEXT NOT NULL,
      prompt TEXT NOT NULL,
      answer TEXT NOT NULL,
      response_time_ms INTEGER NOT NULL,
      is_refusal INTEGER NOT NULL DEFAULT 0,
      error_message TEXT,
      bot_version TEXT NOT NULL,
      model_name TEXT NOT NULL DEFAULT 'gemini-2.5-flash',
      created_at TEXT NOT NULL,
      FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS issues (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      category TEXT NOT NULL CHECK (category IN (
        'Content gap',
        'Retrieval miss',
        'Hallucination',
        'Outdated source',
        'Technical or UI bug'
      )),
      severity TEXT NOT NULL CHECK (severity IN ('Low', 'Medium', 'High', 'Critical')),
      status TEXT NOT NULL DEFAULT 'New' CHECK (status IN (
        'New',
        'Confirmed',
        'Fixing',
        'Verified',
        'Closed'
      )),
      owner TEXT DEFAULT 'Unassigned',
      fix_type TEXT,
      fix_notes TEXT,
      bot_version_fixed TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS reports (
      id TEXT PRIMARY KEY,
      trace_id TEXT NOT NULL,
      issue_id TEXT,
      reporter_name TEXT NOT NULL,
      comment TEXT NOT NULL,
      ai_suggested_category TEXT NOT NULL,
      ai_suggested_severity TEXT NOT NULL,
      ai_confidence REAL NOT NULL,
      ai_rationale TEXT NOT NULL,
      confirmed_category TEXT,
      confirmed_severity TEXT,
      reviewed INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      FOREIGN KEY (trace_id) REFERENCES traces(id) ON DELETE CASCADE,
      FOREIGN KEY (issue_id) REFERENCES issues(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS test_cases (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      question TEXT NOT NULL,
      expected_answer TEXT NOT NULL,
      expected_keywords TEXT NOT NULL DEFAULT '[]',
      expected_source TEXT,
      category TEXT NOT NULL,
      source_issue_id TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (source_issue_id) REFERENCES issues(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS test_runs (
      id TEXT PRIMARY KEY,
      bot_version TEXT NOT NULL,
      notes TEXT,
      total_cases INTEGER NOT NULL,
      passed_cases INTEGER NOT NULL,
      failed_cases INTEGER NOT NULL,
      avg_score REAL NOT NULL,
      avg_latency_ms INTEGER NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS test_run_results (
      id TEXT PRIMARY KEY,
      test_run_id TEXT NOT NULL,
      test_case_id TEXT NOT NULL,
      actual_answer TEXT NOT NULL,
      retrieved_chunks TEXT NOT NULL,
      score REAL NOT NULL,
      passed INTEGER NOT NULL,
      response_time_ms INTEGER NOT NULL,
      failure_reason TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (test_run_id) REFERENCES test_runs(id) ON DELETE CASCADE,
      FOREIGN KEY (test_case_id) REFERENCES test_cases(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS knowledge_docs (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      category TEXT NOT NULL,
      content TEXT NOT NULL,
      version TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS bot_configs (
      version TEXT PRIMARY KEY,
      system_prompt TEXT NOT NULL,
      top_k INTEGER NOT NULL DEFAULT 3,
      min_score_threshold REAL NOT NULL DEFAULT 0.45,
      model_name TEXT NOT NULL DEFAULT 'gemini-2.5-flash',
      updated_at TEXT NOT NULL
    );
  `);

  return db;
}
