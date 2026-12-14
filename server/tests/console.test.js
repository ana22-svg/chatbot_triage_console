import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createDb } from '../db.js';
import { seedIfEmpty } from '../seed.js';
import { createApp } from '../app.js';
import { classifyReport, findDuplicateIssue, scoreAnswer } from '../ai.js';

function startTestServer() {
  const db = createDb(':memory:');
  seedIfEmpty(db);
  const app = createApp(db);
  const server = http.createServer(app);
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({
        db,
        server,
        baseUrl: `http://127.0.0.1:${port}`
      });
    });
  });
}

async function reqJson(baseUrl, path, opts = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    headers: { 'Content-Type': 'application/json' },
    ...opts
  });
  const body = await res.json();
  return { status: res.status, body };
}

test('AI classification detects all 5 categories accurately', () => {
  const tech = classifyReport({
    question: 'Can I split tuition?',
    answer: 'Error 504',
    chunks: [],
    responseTimeMs: 9200,
    errorMessage: 'Gateway 504 Timeout',
    comment: 'Timed out'
  });
  assert.equal(tech.category, 'Technical or UI bug');
  assert.equal(tech.severity, 'Critical');

  const outdated = classifyReport({
    question: 'What is the Fall F-1 visa deadline?',
    answer: 'July 15, 2024',
    chunks: [{ title: 'Visa', content: 'Deadline is July 15, 2024.', score: 0.9 }],
    responseTimeMs: 600,
    comment: 'This is an outdated 2024 deadline!'
  });
  assert.equal(outdated.category, 'Outdated source');

  const gap = classifyReport({
    question: 'How do I waive graduate dental insurance?',
    answer: "I don't have information on that.",
    chunks: [],
    responseTimeMs: 500,
    comment: 'Missing from docs'
  });
  assert.equal(gap.category, 'Content gap');

  const miss = classifyReport({
    question: 'How do I apply for emergency housing grant?',
    answer: "I don't have enough info.",
    chunks: [{ title: 'Orientation', content: 'August 24', score: 0.31 }],
    responseTimeMs: 700,
    comment: 'This page exists in the handbook!'
  });
  assert.equal(miss.category, 'Retrieval miss');

  const hallucination = classifyReport({
    question: 'Is the library open 24 hours?',
    answer: 'Yes, open 24/7!',
    chunks: [{ title: 'Library', content: 'Closes at 2am.', score: 0.88 }],
    responseTimeMs: 600,
    comment: 'It was locked at 3am'
  });
  assert.equal(hallucination.category, 'Hallucination');
});

test('AI answer scoring evaluates factual keywords and refusals', () => {
  const passRes = scoreAnswer({
    expectedAnswer: 'Fall F-1 visa deadline is June 30, 2026.',
    expectedKeywords: ['June 30', '2026', 'F-1'],
    actualAnswer: 'The Fall F-1 visa document submission deadline is June 30, 2026.'
  });
  assert.equal(passRes.passed, true);
  assert.ok(passRes.score >= 0.7);

  const failRes = scoreAnswer({
    expectedAnswer: 'Fall F-1 visa deadline is June 30, 2026.',
    expectedKeywords: ['June 30', '2026', 'F-1'],
    actualAnswer: 'The Fall F-1 visa deadline is July 15, 2024.'
  });
  assert.equal(failRes.passed, false);
  assert.match(failRes.failureReason, /June 30/);
});

test('End-to-end API: dashboard, trace, report auto-grouping, review, merge, fix & retest', async () => {
  const { server, baseUrl, db } = await startTestServer();
  try {
    // 1. Dashboard KPIs
    const dash = await reqJson(baseUrl, '/api/dashboard');
    assert.equal(dash.status, 200);
    assert.equal(dash.body.issuesByCategory.length, 5);
    assert.ok(dash.body.totalTraces >= 8);
    assert.ok(dash.body.openHighSeverityIssues.length >= 1);

    // 2. Ask SourceBuddy (creates conversation + trace)
    const ask = await reqJson(baseUrl, '/api/chat/ask', {
      method: 'POST',
      body: JSON.stringify({
        question: 'When is the Fall F-1 visa document submission deadline?',
        userName: 'Test Student',
        botVersion: 'v2.4.0'
      })
    });
    assert.equal(ask.status, 201);
    assert.ok(ask.body.id.startsWith('tr-'));
    assert.ok(ask.body.retrieved_chunks.length >= 1);

    // 3. Report bad answer -> auto-groups into ISS-101
    const rep = await reqJson(baseUrl, '/api/reports', {
      method: 'POST',
      body: JSON.stringify({
        traceId: ask.body.id,
        reporterName: 'Test Student',
        comment: 'Outdated 2024 F-1 visa deadline again!'
      })
    });
    assert.equal(rep.status, 201);
    assert.equal(rep.body.issue.id, 'ISS-101');

    // 4. Reviewer confirms/corrects classification
    const rev = await reqJson(baseUrl, `/api/reports/${rep.body.report.id}/review`, {
      method: 'PATCH',
      body: JSON.stringify({
        confirmedCategory: 'Outdated source',
        confirmedSeverity: 'Critical'
      })
    });
    assert.equal(rev.status, 200);
    assert.equal(rev.body.reviewed, 1);

    // 5. Fix knowledge doc + create v2.5.0 config + run regression suite
    const fixDoc = await reqJson(baseUrl, '/api/knowledge/docs/doc-visa-2024', {
      method: 'PATCH',
      body: JSON.stringify({
        content:
          'Fall semester F-1 visa document submission deadline is June 30, 2026. OPT STEM extension applications must be received by USCIS before your current post-completion OPT end date.',
        version: '2.0'
      })
    });
    assert.equal(fixDoc.status, 200);

    const cfg = await reqJson(baseUrl, '/api/knowledge/configs/v2.5.0', {
      method: 'PUT',
      body: JSON.stringify({
        systemPrompt: 'You are SourceBuddy. Answer strictly from retrieved sources.',
        topK: 3,
        minScoreThreshold: 0.45,
        modelName: 'gemini-2.5-flash'
      })
    });
    assert.equal(cfg.status, 200);

    const run = await reqJson(baseUrl, '/api/test-runs', {
      method: 'POST',
      body: JSON.stringify({ botVersion: 'v2.5.0', notes: 'After visa doc & threshold fix' })
    });
    assert.equal(run.status, 201);
    assert.equal(run.body.bot_version, 'v2.5.0');

    // 6. Side-by-side comparison shows TC-001 & TC-002 fixed in v2.5.0 vs v2.4.0
    const cmp = await reqJson(
      baseUrl,
      `/api/test-runs/compare?base=RUN-240&target=${encodeURIComponent(run.body.id)}`
    );
    assert.equal(cmp.status, 200);
    assert.ok(cmp.body.summary.fixed >= 1);

    // 7. Duplicate detector sanity check
    const dup = findDuplicateIssue(db, {
      question: 'Library open 24 hours during finals?',
      comment: 'Hallucinated 24/7 hours',
      category: 'Hallucination'
    });
    assert.ok(dup.candidates.length >= 1);
  } finally {
    server.close();
  }
});
