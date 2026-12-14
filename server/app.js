import express from 'express';
import cors from 'cors';
import crypto from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  classifyReport,
  findDuplicateIssue,
  scoreAnswer,
  simulateSourceBuddyAnswer
} from './ai.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function uid(prefix) {
  return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
}

export function createApp(db) {
  const app = express();
  app.use(cors());
  app.use(express.json());

  // ── Health ──────────────────────────────────────────────────────────────────
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'sourcebuddy-qa-console' });
  });

  // ── Dashboard ───────────────────────────────────────────────────────────────
  app.get('/api/dashboard', (_req, res) => {
    const categories = [
      'Content gap',
      'Retrieval miss',
      'Hallucination',
      'Outdated source',
      'Technical or UI bug'
    ];
    const statuses = ['New', 'Confirmed', 'Fixing', 'Verified', 'Closed'];

    const catRows = db
      .prepare('SELECT category, COUNT(*) as count FROM issues GROUP BY category')
      .all();
    const catMap = Object.fromEntries(catRows.map((r) => [r.category, r.count]));
    const issuesByCategory = categories.map((c) => ({ category: c, count: catMap[c] || 0 }));

    const statusRows = db
      .prepare('SELECT status, COUNT(*) as count FROM issues GROUP BY status')
      .all();
    const statusMap = Object.fromEntries(statusRows.map((r) => [r.status, r.count]));
    const issuesByStatus = statuses.map((s) => ({ status: s, count: statusMap[s] || 0 }));

    const traceStats = db
      .prepare(
        `SELECT COUNT(*) as total,
                SUM(is_refusal) as refusals,
                AVG(response_time_ms) as avg_ms
         FROM traces`
      )
      .get();

    const latencies = db
      .prepare('SELECT response_time_ms FROM traces ORDER BY response_time_ms ASC')
      .all()
      .map((r) => r.response_time_ms);
    const p95Index = latencies.length > 0 ? Math.min(latencies.length - 1, Math.floor(latencies.length * 0.95)) : 0;
    const p95ResponseTimeMs = latencies.length > 0 ? latencies[p95Index] : 0;

    const openHighSeverityIssues = db
      .prepare(
        `SELECT i.*, COUNT(r.id) as report_count
         FROM issues i
         LEFT JOIN reports r ON r.issue_id = i.id
         WHERE i.status != 'Closed' AND i.severity IN ('Critical', 'High')
         GROUP BY i.id
         ORDER BY CASE i.severity WHEN 'Critical' THEN 1 ELSE 2 END, i.updated_at DESC`
      )
      .all();

    const totalReports = db.prepare('SELECT COUNT(*) as c FROM reports').get().c;
    const unreviewedReports = db.prepare('SELECT COUNT(*) as c FROM reports WHERE reviewed = 0').get().c;
    const totalTestCases = db.prepare('SELECT COUNT(*) as c FROM test_cases').get().c;
    const latestRun = db
      .prepare('SELECT * FROM test_runs ORDER BY created_at DESC LIMIT 1')
      .get() || null;

    res.json({
      issuesByCategory,
      issuesByStatus,
      totalTraces: traceStats.total || 0,
      refusalCount: traceStats.refusals || 0,
      refusalRate: traceStats.total ? Number(((traceStats.refusals / traceStats.total) * 100).toFixed(1)) : 0,
      avgResponseTimeMs: Math.round(traceStats.avg_ms || 0),
      p95ResponseTimeMs,
      openHighSeverityIssues,
      totalReports,
      unreviewedReports,
      totalTestCases,
      latestRun
    });
  });

  // ── SourceBuddy Simulator (Ask + Log Trace) ─────────────────────────────────
  app.post('/api/chat/ask', (req, res) => {
    const { question, userName = 'Student User', botVersion = 'v2.4.0' } = req.body || {};
    if (!question || !String(question).trim()) {
      return res.status(400).json({ error: 'question is required' });
    }

    const now = new Date().toISOString();
    const convId = uid('conv');
    const traceId = uid('tr');
    const sim = simulateSourceBuddyAnswer(db, String(question).trim(), botVersion);

    db.prepare(
      `INSERT INTO conversations (id, user_id, user_name, channel, bot_version, started_at)
       VALUES (?, ?, ?, 'web', ?, ?)`
    ).run(convId, uid('stu'), userName, sim.botVersion, now);

    db.prepare(
      `INSERT INTO traces (id, conversation_id, question, retrieved_chunks, prompt, answer, response_time_ms, is_refusal, error_message, bot_version, model_name, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      traceId,
      convId,
      sim.question,
      JSON.stringify(sim.retrievedChunks),
      sim.prompt,
      sim.answer,
      sim.responseTimeMs,
      sim.isRefusal,
      sim.errorMessage,
      sim.botVersion,
      sim.modelName,
      now
    );

    const trace = db.prepare('SELECT * FROM traces WHERE id = ?').get(traceId);
    res.status(201).json({
      ...trace,
      retrieved_chunks: JSON.parse(trace.retrieved_chunks)
    });
  });

  // ── Reports (Flag Answer + AI Classify + Auto-Group) ────────────────────────
  app.get('/api/reports', (_req, res) => {
    const rows = db
      .prepare(
        `SELECT r.*, t.question, t.answer, t.bot_version, t.response_time_ms,
                i.title as issue_title, i.status as issue_status
         FROM reports r
         JOIN traces t ON t.id = r.trace_id
         LEFT JOIN issues i ON i.id = r.issue_id
         ORDER BY r.created_at DESC`
      )
      .all();
    res.json(rows);
  });

  app.post('/api/reports', (req, res) => {
    const {
      traceId,
      reporterName = 'Anonymous Student',
      comment = '',
      autoGroup = true
    } = req.body || {};

    if (!traceId) {
      return res.status(400).json({ error: 'traceId is required' });
    }
    const trace = db.prepare('SELECT * FROM traces WHERE id = ?').get(traceId);
    if (!trace) {
      return res.status(404).json({ error: 'Trace not found' });
    }

    const chunks = JSON.parse(trace.retrieved_chunks || '[]');
    const classification = classifyReport({
      question: trace.question,
      answer: trace.answer,
      chunks,
      responseTimeMs: trace.response_time_ms,
      errorMessage: trace.error_message,
      comment
    });

    const dup = findDuplicateIssue(db, {
      question: trace.question,
      comment,
      category: classification.category
    });

    const now = new Date().toISOString();
    let issueId = autoGroup && dup.matchedIssueId ? dup.matchedIssueId : null;

    if (!issueId) {
      issueId = uid('ISS');
      const shortTitle =
        trace.question.length > 72 ? `${trace.question.slice(0, 69)}...` : trace.question;
      db.prepare(
        `INSERT INTO issues (id, title, description, category, severity, status, owner, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'New', 'Unassigned', ?, ?)`
      ).run(
        issueId,
        shortTitle,
        comment || `Reported from trace ${trace.id}: ${trace.question}`,
        classification.category,
        classification.severity,
        now,
        now
      );
    } else {
      db.prepare('UPDATE issues SET updated_at = ? WHERE id = ?').run(now, issueId);
    }

    const reportId = uid('REP');
    db.prepare(
      `INSERT INTO reports (id, trace_id, issue_id, reporter_name, comment, ai_suggested_category, ai_suggested_severity, ai_confidence, ai_rationale, reviewed, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`
    ).run(
      reportId,
      trace.id,
      issueId,
      reporterName,
      comment,
      classification.category,
      classification.severity,
      classification.confidence,
      classification.rationale,
      now
    );

    const report = db.prepare('SELECT * FROM reports WHERE id = ?').get(reportId);
    const issue = db.prepare('SELECT * FROM issues WHERE id = ?').get(issueId);

    res.status(201).json({
      report,
      issue,
      classification,
      duplicateMatch: dup
    });
  });

  app.patch('/api/reports/:id/review', (req, res) => {
    const { id } = req.params;
    const { confirmedCategory, confirmedSeverity, issueId } = req.body || {};

    const report = db.prepare('SELECT * FROM reports WHERE id = ?').get(id);
    if (!report) return res.status(404).json({ error: 'Report not found' });

    const nextCategory = confirmedCategory || report.ai_suggested_category;
    const nextSeverity = confirmedSeverity || report.ai_suggested_severity;
    const nextIssueId = issueId !== undefined ? issueId : report.issue_id;
    const now = new Date().toISOString();

    db.prepare(
      `UPDATE reports
       SET confirmed_category = ?, confirmed_severity = ?, issue_id = ?, reviewed = 1
       WHERE id = ?`
    ).run(nextCategory, nextSeverity, nextIssueId, id);

    if (nextIssueId) {
      db.prepare(
        `UPDATE issues
         SET category = ?, severity = ?, updated_at = ?,
             status = CASE WHEN status = 'New' THEN 'Confirmed' ELSE status END
         WHERE id = ?`
      ).run(nextCategory, nextSeverity, now, nextIssueId);
    }

    const updated = db.prepare('SELECT * FROM reports WHERE id = ?').get(id);
    res.json(updated);
  });

  // ── Traces ──────────────────────────────────────────────────────────────────
  app.get('/api/traces', (_req, res) => {
    const rows = db
      .prepare(
        `SELECT t.*, c.user_name, c.channel,
                COUNT(r.id) as report_count,
                MAX(r.issue_id) as issue_id
         FROM traces t
         JOIN conversations c ON c.id = t.conversation_id
         LEFT JOIN reports r ON r.trace_id = t.id
         GROUP BY t.id
         ORDER BY t.created_at DESC`
      )
      .all()
      .map((r) => ({ ...r, retrieved_chunks: JSON.parse(r.retrieved_chunks || '[]') }));
    res.json(rows);
  });

  app.get('/api/traces/:id', (req, res) => {
    const trace = db
      .prepare(
        `SELECT t.*, c.user_name, c.user_id, c.channel, c.started_at
         FROM traces t
         JOIN conversations c ON c.id = t.conversation_id
         WHERE t.id = ?`
      )
      .get(req.params.id);

    if (!trace) return res.status(404).json({ error: 'Trace not found' });

    const reports = db
      .prepare(
        `SELECT r.*, i.title as issue_title, i.status as issue_status
         FROM reports r
         LEFT JOIN issues i ON i.id = r.issue_id
         WHERE r.trace_id = ?
         ORDER BY r.created_at DESC`
      )
      .all(trace.id);

    const dupCandidates = findDuplicateIssue(db, {
      question: trace.question,
      comment: reports[0]?.comment || '',
      category: reports[0]?.confirmed_category || reports[0]?.ai_suggested_category
    });

    res.json({
      ...trace,
      retrieved_chunks: JSON.parse(trace.retrieved_chunks || '[]'),
      reports,
      duplicateCandidates: dupCandidates.candidates
    });
  });

  // ── Issues (Triage Board) ───────────────────────────────────────────────────
  app.get('/api/issues', (req, res) => {
    const { status, category, severity, search } = req.query;
    const conditions = [];
    const params = [];

    if (status && status !== 'All') {
      conditions.push('i.status = ?');
      params.push(status);
    }
    if (category && category !== 'All') {
      conditions.push('i.category = ?');
      params.push(category);
    }
    if (severity && severity !== 'All') {
      conditions.push('i.severity = ?');
      params.push(severity);
    }
    if (search) {
      conditions.push('(i.title LIKE ? OR i.description LIKE ? OR i.id LIKE ?)');
      const like = `%${search}%`;
      params.push(like, like, like);
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const rows = db
      .prepare(
        `SELECT i.*,
                COUNT(DISTINCT r.id) as report_count,
                MAX(r.trace_id) as latest_trace_id,
                MAX(t.question) as latest_question
         FROM issues i
         LEFT JOIN reports r ON r.issue_id = i.id
         LEFT JOIN traces t ON t.id = r.trace_id
         ${where}
         GROUP BY i.id
         ORDER BY i.updated_at DESC`
      )
      .all(...params);

    res.json(rows);
  });

  app.get('/api/issues/:id', (req, res) => {
    const issue = db.prepare('SELECT * FROM issues WHERE id = ?').get(req.params.id);
    if (!issue) return res.status(404).json({ error: 'Issue not found' });

    const reports = db
      .prepare(
        `SELECT r.*, t.question, t.answer, t.response_time_ms, t.bot_version
         FROM reports r
         JOIN traces t ON t.id = r.trace_id
         WHERE r.issue_id = ?
         ORDER BY r.created_at DESC`
      )
      .all(issue.id);

    const testCases = db
      .prepare('SELECT * FROM test_cases WHERE source_issue_id = ?')
      .all(issue.id);

    res.json({ ...issue, reports, testCases });
  });

  app.patch('/api/issues/:id', (req, res) => {
    const { id } = req.params;
    const existing = db.prepare('SELECT * FROM issues WHERE id = ?').get(id);
    if (!existing) return res.status(404).json({ error: 'Issue not found' });

    const {
      title = existing.title,
      description = existing.description,
      category = existing.category,
      severity = existing.severity,
      status = existing.status,
      owner = existing.owner,
      fixType = existing.fix_type,
      fixNotes = existing.fix_notes,
      botVersionFixed = existing.bot_version_fixed
    } = req.body || {};

    const now = new Date().toISOString();
    db.prepare(
      `UPDATE issues
       SET title = ?, description = ?, category = ?, severity = ?, status = ?,
           owner = ?, fix_type = ?, fix_notes = ?, bot_version_fixed = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      title,
      description,
      category,
      severity,
      status,
      owner,
      fixType,
      fixNotes,
      botVersionFixed,
      now,
      id
    );

    res.json(db.prepare('SELECT * FROM issues WHERE id = ?').get(id));
  });

  app.post('/api/issues/:id/merge', (req, res) => {
    const { id } = req.params;
    const { targetIssueId } = req.body || {};
    if (!targetIssueId || targetIssueId === id) {
      return res.status(400).json({ error: 'Valid targetIssueId is required' });
    }

    const source = db.prepare('SELECT * FROM issues WHERE id = ?').get(id);
    const target = db.prepare('SELECT * FROM issues WHERE id = ?').get(targetIssueId);
    if (!source || !target) return res.status(404).json({ error: 'Issue not found' });

    const now = new Date().toISOString();
    db.prepare('UPDATE reports SET issue_id = ? WHERE issue_id = ?').run(targetIssueId, id);
    db.prepare(
      `UPDATE issues SET status = 'Closed', fix_notes = ?, updated_at = ? WHERE id = ?`
    ).run(`Merged into ${targetIssueId}`, now, id);
    db.prepare('UPDATE issues SET updated_at = ? WHERE id = ?').run(now, targetIssueId);

    res.json({ mergedFrom: id, targetIssueId });
  });

  // ── Test Cases & Regression Runs ────────────────────────────────────────────
  app.get('/api/test-cases', (_req, res) => {
    const rows = db
      .prepare('SELECT * FROM test_cases ORDER BY created_at DESC')
      .all()
      .map((r) => ({ ...r, expected_keywords: JSON.parse(r.expected_keywords || '[]') }));
    res.json(rows);
  });

  app.post('/api/test-cases', (req, res) => {
    const {
      title,
      question,
      expectedAnswer,
      expectedKeywords = [],
      expectedSource = null,
      category = 'Content gap',
      sourceIssueId = null
    } = req.body || {};

    if (!title || !question || !expectedAnswer) {
      return res.status(400).json({ error: 'title, question, and expectedAnswer are required' });
    }

    const id = uid('TC');
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO test_cases (id, title, question, expected_answer, expected_keywords, expected_source, category, source_issue_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      title,
      question,
      expectedAnswer,
      JSON.stringify(expectedKeywords),
      expectedSource,
      category,
      sourceIssueId,
      now
    );

    const created = db.prepare('SELECT * FROM test_cases WHERE id = ?').get(id);
    res.status(201).json({
      ...created,
      expected_keywords: JSON.parse(created.expected_keywords || '[]')
    });
  });

  app.delete('/api/test-cases/:id', (req, res) => {
    db.prepare('DELETE FROM test_cases WHERE id = ?').run(req.params.id);
    res.json({ deleted: true });
  });

  app.get('/api/test-runs', (_req, res) => {
    const runs = db.prepare('SELECT * FROM test_runs ORDER BY created_at DESC').all();
    res.json(runs);
  });

  app.get('/api/test-runs/compare', (req, res) => {
    const { base, target } = req.query;
    const runs = db.prepare('SELECT * FROM test_runs ORDER BY created_at DESC').all();
    if (runs.length === 0) {
      return res.json({ baseRun: null, targetRun: null, comparisons: [], summary: {} });
    }

    const targetRun = target
      ? db.prepare('SELECT * FROM test_runs WHERE id = ?').get(target)
      : runs[0];
    const baseRun = base
      ? db.prepare('SELECT * FROM test_runs WHERE id = ?').get(base)
      : runs[1] || runs[0];

    if (!baseRun || !targetRun) {
      return res.status(404).json({ error: 'One or both test runs not found' });
    }

    const cases = db.prepare('SELECT * FROM test_cases ORDER BY id ASC').all();
    const baseResults = Object.fromEntries(
      db
        .prepare('SELECT * FROM test_run_results WHERE test_run_id = ?')
        .all(baseRun.id)
        .map((r) => [r.test_case_id, r])
    );
    const targetResults = Object.fromEntries(
      db
        .prepare('SELECT * FROM test_run_results WHERE test_run_id = ?')
        .all(targetRun.id)
        .map((r) => [r.test_case_id, r])
    );

    const summary = {
      newly_broken: 0,
      fixed: 0,
      still_failing: 0,
      still_passing: 0,
      new_case: 0
    };

    const comparisons = cases.map((tc) => {
      const b = baseResults[tc.id] || null;
      const t = targetResults[tc.id] || null;

      let diffStatus = 'new_case';
      if (b && t) {
        if (b.passed && !t.passed) diffStatus = 'newly_broken';
        else if (!b.passed && t.passed) diffStatus = 'fixed';
        else if (!b.passed && !t.passed) diffStatus = 'still_failing';
        else diffStatus = 'still_passing';
      }
      summary[diffStatus]++;

      return {
        testCase: {
          ...tc,
          expected_keywords: JSON.parse(tc.expected_keywords || '[]')
        },
        baseResult: b,
        targetResult: t,
        diffStatus
      };
    });

    res.json({ baseRun, targetRun, comparisons, summary });
  });

  app.post('/api/test-runs', (req, res) => {
    const { botVersion = 'v2.4.0', notes = '' } = req.body || {};
    const cases = db.prepare('SELECT * FROM test_cases').all();
    if (cases.length === 0) {
      return res.status(400).json({ error: 'No test cases available to run' });
    }

    const runId = uid('RUN');
    const now = new Date().toISOString();
    let passedCount = 0;
    let totalScore = 0;
    let totalLatency = 0;

    const results = [];
    for (const tc of cases) {
      const sim = simulateSourceBuddyAnswer(db, tc.question, botVersion);
      const keywords = JSON.parse(tc.expected_keywords || '[]');
      const evalRes = scoreAnswer({
        expectedAnswer: tc.expected_answer,
        expectedKeywords: keywords,
        actualAnswer: sim.answer,
        errorMessage: sim.errorMessage
      });

      if (evalRes.passed) passedCount++;
      totalScore += evalRes.score;
      totalLatency += sim.responseTimeMs;

      results.push({
        id: uid('RR'),
        test_run_id: runId,
        test_case_id: tc.id,
        actual_answer: sim.answer,
        retrieved_chunks: JSON.stringify(sim.retrievedChunks),
        score: evalRes.score,
        passed: evalRes.passed ? 1 : 0,
        response_time_ms: sim.responseTimeMs,
        failure_reason: evalRes.failureReason,
        created_at: now
      });
    }

    const avgScore = Number((totalScore / cases.length).toFixed(3));
    const avgLatency = Math.round(totalLatency / cases.length);

    db.prepare(
      `INSERT INTO test_runs (id, bot_version, notes, total_cases, passed_cases, failed_cases, avg_score, avg_latency_ms, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      runId,
      botVersion,
      notes || `Automated regression suite against ${botVersion}`,
      cases.length,
      passedCount,
      cases.length - passedCount,
      avgScore,
      avgLatency,
      now
    );

    const insertResult = db.prepare(
      `INSERT INTO test_run_results (id, test_run_id, test_case_id, actual_answer, retrieved_chunks, score, passed, response_time_ms, failure_reason, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const r of results) {
      insertResult.run(
        r.id,
        r.test_run_id,
        r.test_case_id,
        r.actual_answer,
        r.retrieved_chunks,
        r.score,
        r.passed,
        r.response_time_ms,
        r.failure_reason,
        r.created_at
      );
    }

    res.status(201).json(db.prepare('SELECT * FROM test_runs WHERE id = ?').get(runId));
  });

  // ── Knowledge Docs & Bot Configs (Fix Workbench) ────────────────────────────
  app.get('/api/knowledge', (_req, res) => {
    const docs = db.prepare('SELECT * FROM knowledge_docs ORDER BY updated_at DESC').all();
    const configs = db.prepare('SELECT * FROM bot_configs ORDER BY updated_at DESC').all();
    res.json({ docs, configs });
  });

  app.post('/api/knowledge/docs', (req, res) => {
    const { title, category = 'General', content } = req.body || {};
    if (!title || !content) {
      return res.status(400).json({ error: 'title and content are required' });
    }
    const id = uid('doc');
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO knowledge_docs (id, title, category, content, version, updated_at)
       VALUES (?, ?, ?, ?, '1.0', ?)`
    ).run(id, title, category, content, now);
    res.status(201).json(db.prepare('SELECT * FROM knowledge_docs WHERE id = ?').get(id));
  });

  app.patch('/api/knowledge/docs/:id', (req, res) => {
    const existing = db.prepare('SELECT * FROM knowledge_docs WHERE id = ?').get(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Document not found' });

    const {
      title = existing.title,
      category = existing.category,
      content = existing.content,
      version = existing.version
    } = req.body || {};
    const now = new Date().toISOString();

    db.prepare(
      `UPDATE knowledge_docs SET title = ?, category = ?, content = ?, version = ?, updated_at = ? WHERE id = ?`
    ).run(title, category, content, version, now, req.params.id);

    res.json(db.prepare('SELECT * FROM knowledge_docs WHERE id = ?').get(req.params.id));
  });

  app.put('/api/knowledge/configs/:version', (req, res) => {
    const { version } = req.params;
    const {
      systemPrompt = 'You are SourceBuddy, the university student assistant. Answer strictly from retrieved sources.',
      topK = 3,
      minScoreThreshold = 0.45,
      modelName = 'gemini-2.5-flash'
    } = req.body || {};
    const now = new Date().toISOString();

    db.prepare(
      `INSERT INTO bot_configs (version, system_prompt, top_k, min_score_threshold, model_name, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(version) DO UPDATE SET
         system_prompt = excluded.system_prompt,
         top_k = excluded.top_k,
         min_score_threshold = excluded.min_score_threshold,
         model_name = excluded.model_name,
         updated_at = excluded.updated_at`
    ).run(version, systemPrompt, Number(topK), Number(minScoreThreshold), modelName, now);

    res.json(db.prepare('SELECT * FROM bot_configs WHERE version = ?').get(version));
  });

  // Serve built frontend in production if client/dist exists
  const clientDist = path.join(__dirname, '..', 'client', 'dist');
  if (fs.existsSync(clientDist)) {
    app.use(express.static(clientDist));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api')) return next();
      res.sendFile(path.join(clientDist, 'index.html'));
    });
  }

  return app;
}
