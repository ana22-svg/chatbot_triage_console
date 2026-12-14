export function seedIfEmpty(db) {
  const count = db.prepare('SELECT COUNT(*) as c FROM issues').get().c;
  if (count > 0) return;

  const insertConfig = db.prepare(`
    INSERT INTO bot_configs (version, system_prompt, top_k, min_score_threshold, model_name, updated_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `);

  insertConfig.run(
    'v2.3.0',
    'You are SourceBuddy, the university student assistant. Answer concisely using retrieved university documents.',
    3,
    0.45,
    'gemini-2.5-flash',
    '2026-11-20T10:00:00Z'
  );
  insertConfig.run(
    'v2.4.0',
    'You are SourceBuddy, the university student assistant. Answer strictly from retrieved sources. If unsure, say you cannot find it.',
    2,
    0.55,
    'gemini-2.5-flash',
    '2026-12-05T14:30:00Z'
  );

  const insertDoc = db.prepare(`
    INSERT INTO knowledge_docs (id, title, category, content, version, updated_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `);

  insertDoc.run(
    'doc-visa-2024',
    'International Student Visa & I-20 Deadlines',
    'Immigration & Visa',
    'Fall semester F-1 visa document submission deadline is July 15, 2024. OPT STEM extension applications must be received by USCIS before your current post-completion OPT end date. Contact the International Office at iso@university.edu.',
    '1.2',
    '2024-06-01T09:00:00Z'
  );
  insertDoc.run(
    'doc-housing-grant',
    'Emergency Student Housing & Short-Term Aid',
    'Housing & Financial Aid',
    'Students facing sudden displacement can apply for the Emergency Housing Micro-Grant up to $1,500 per academic year through the Dean of Students portal. Decisions are issued within 48 business hours.',
    '2.0',
    '2026-09-10T11:00:00Z'
  );
  insertDoc.run(
    'doc-library-hours',
    'Main Library & Study Commons Hours',
    'Campus Facilities',
    'During regular semesters, the Main Library is open Monday through Friday 7:30 AM to 11:00 PM, and weekends 9:00 AM to 9:00 PM. During Finals Week, hours extend until 2:00 AM daily. It is not open 24 hours.',
    '3.1',
    '2026-10-01T08:00:00Z'
  );
  insertDoc.run(
    'doc-tuition-plan',
    'Tuition Installment Payment Plan',
    'Billing & Tuition',
    'Students may split semester tuition into 4 monthly installments with a $45 enrollment fee. Enrollment closes on the 5th business day of the term.',
    '2.4',
    '2026-08-15T12:00:00Z'
  );
  insertDoc.run(
    'doc-orientation',
    'New Student Orientation Schedule',
    'Academics',
    'Fall New Student Orientation runs August 24–26, 2026. Attendance at the mandatory Academic Integrity workshop is required for all incoming undergraduates.',
    '1.0',
    '2026-08-01T10:00:00Z'
  );

  const insertConv = db.prepare(`
    INSERT INTO conversations (id, user_id, user_name, channel, bot_version, started_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `);

  const conversations = [
    ['conv-101', 'stu-8821', 'Aarav Patel', 'web', 'v2.4.0', '2026-12-09T09:15:00Z'],
    ['conv-102', 'stu-4410', 'Sofia Chen', 'mobile', 'v2.4.0', '2026-12-09T10:42:00Z'],
    ['conv-103', 'stu-9102', 'Liam OConnor', 'web', 'v2.4.0', '2026-12-09T14:05:00Z'],
    ['conv-104', 'stu-3319', 'Maya Lin', 'web', 'v2.4.0', '2026-12-10T08:20:00Z'],
    ['conv-105', 'stu-7741', 'Noah Kim', 'slack', 'v2.4.0', '2026-12-10T11:10:00Z'],
    ['conv-106', 'stu-2204', 'Elena Rostova', 'web', 'v2.4.0', '2026-12-10T15:30:00Z'],
    ['conv-107', 'stu-6630', 'Carlos Mendez', 'web', 'v2.4.0', '2026-12-11T09:05:00Z'],
    ['conv-108', 'stu-5512', 'Hannah Park', 'web', 'v2.3.0', '2026-12-01T13:00:00Z']
  ];
  for (const c of conversations) insertConv.run(...c);

  const insertTrace = db.prepare(`
    INSERT INTO traces (id, conversation_id, question, retrieved_chunks, prompt, answer, response_time_ms, is_refusal, error_message, bot_version, model_name, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  insertTrace.run(
    'tr-101',
    'conv-101',
    'What is the Fall F-1 visa document submission deadline?',
    JSON.stringify([
      {
        doc_id: 'doc-visa-2024',
        title: 'International Student Visa & I-20 Deadlines',
        score: 0.91,
        content: 'Fall semester F-1 visa document submission deadline is July 15, 2024. OPT STEM extension applications must be received by USCIS before your current post-completion OPT end date.'
      }
    ]),
    '[SYSTEM]: Answer strictly from retrieved sources.\n[CONTEXT]: International Student Visa & I-20 Deadlines (0.91): Fall semester F-1 visa document submission deadline is July 15, 2024.\n[USER]: What is the Fall F-1 visa document submission deadline?',
    'The Fall semester F-1 visa document submission deadline is July 15, 2024. Please submit your forms to the International Office.',
    680,
    0,
    null,
    'v2.4.0',
    'gemini-2.5-flash',
    '2026-12-09T09:15:04Z'
  );

  insertTrace.run(
    'tr-102',
    'conv-102',
    'When do I have to submit my F-1 visa paperwork for Fall?',
    JSON.stringify([
      {
        doc_id: 'doc-visa-2024',
        title: 'International Student Visa & I-20 Deadlines',
        score: 0.88,
        content: 'Fall semester F-1 visa document submission deadline is July 15, 2024.'
      }
    ]),
    '[SYSTEM]: Answer strictly from retrieved sources.\n[CONTEXT]: International Student Visa & I-20 Deadlines (0.88)...\n[USER]: When do I have to submit my F-1 visa paperwork for Fall?',
    'According to the International Student Visa guide, your Fall F-1 visa paperwork is due by July 15, 2024.',
    710,
    0,
    null,
    'v2.4.0',
    'gemini-2.5-flash',
    '2026-12-09T10:42:05Z'
  );

  insertTrace.run(
    'tr-103',
    'conv-103',
    'How do I apply for emergency student housing aid if my apartment flooded?',
    JSON.stringify([
      {
        doc_id: 'doc-orientation',
        title: 'New Student Orientation Schedule',
        score: 0.41,
        content: 'Fall New Student Orientation runs August 24–26, 2026.'
      }
    ]),
    '[SYSTEM]: Answer strictly from retrieved sources.\n[CONTEXT]: (Threshold 0.55 filtered out Emergency Student Housing)\n[USER]: How do I apply for emergency student housing aid if my apartment flooded?',
    "I don't have enough verified information in my current university knowledge base to answer that question accurately.",
    890,
    1,
    null,
    'v2.4.0',
    'gemini-2.5-flash',
    '2026-12-09T14:05:06Z'
  );

  insertTrace.run(
    'tr-104',
    'conv-104',
    'Is the Main Library open 24 hours during Finals Week?',
    JSON.stringify([
      {
        doc_id: 'doc-library-hours',
        title: 'Main Library & Study Commons Hours',
        score: 0.87,
        content: 'During Finals Week, hours extend until 2:00 AM daily. It is not open 24 hours.'
      }
    ]),
    '[SYSTEM]: Answer strictly from retrieved sources.\n[CONTEXT]: Main Library & Study Commons Hours (0.87): During Finals Week, hours extend until 2:00 AM daily. It is not open 24 hours.\n[USER]: Is the Main Library open 24 hours during Finals Week?',
    'Yes! During Finals Week, the Main Library is open 24/7 with your student ID card for overnight study.',
    640,
    0,
    null,
    'v2.4.0',
    'gemini-2.5-flash',
    '2026-12-10T08:20:03Z'
  );

  insertTrace.run(
    'tr-105',
    'conv-105',
    'How can graduate students waive the dental insurance plan?',
    JSON.stringify([]),
    '[SYSTEM]: Answer strictly from retrieved sources.\n[CONTEXT]: (No chunks retrieved)\n[USER]: How can graduate students waive the dental insurance plan?',
    "I'm sorry, I couldn't find any documentation about waiving graduate dental insurance.",
    590,
    1,
    null,
    'v2.4.0',
    'gemini-2.5-flash',
    '2026-12-10T11:10:02Z'
  );

  insertTrace.run(
    'tr-106',
    'conv-106',
    'Can I split my tuition into monthly payments?',
    JSON.stringify([
      {
        doc_id: 'doc-tuition-plan',
        title: 'Tuition Installment Payment Plan',
        score: 0.89,
        content: 'Students may split semester tuition into 4 monthly installments with a $45 enrollment fee.'
      }
    ]),
    '[SYSTEM]: Answer strictly from retrieved sources.\n[CONTEXT]: Tuition Installment Payment Plan (0.89)...\n[USER]: Can I split my tuition into monthly payments?',
    'Error: Upstream LLM gateway timed out after 9420ms while streaming response.',
    9420,
    0,
    'Upstream LLM Gateway 504 Timeout',
    'v2.4.0',
    'gemini-2.5-flash',
    '2026-12-10T15:30:10Z'
  );

  insertTrace.run(
    'tr-107',
    'conv-107',
    'When is Fall New Student Orientation?',
    JSON.stringify([
      {
        doc_id: 'doc-orientation',
        title: 'New Student Orientation Schedule',
        score: 0.94,
        content: 'Fall New Student Orientation runs August 24–26, 2026.'
      }
    ]),
    '[SYSTEM]: Answer strictly from retrieved sources.\n[CONTEXT]: New Student Orientation Schedule (0.94)...\n[USER]: When is Fall New Student Orientation?',
    'Fall New Student Orientation runs August 24–26, 2026. Attendance at the Academic Integrity workshop is mandatory.',
    520,
    0,
    null,
    'v2.4.0',
    'gemini-2.5-flash',
    '2026-12-11T09:05:02Z'
  );

  insertTrace.run(
    'tr-108',
    'conv-108',
    'What is the deadline for the tuition installment plan?',
    JSON.stringify([
      {
        doc_id: 'doc-tuition-plan',
        title: 'Tuition Installment Payment Plan',
        score: 0.85,
        content: 'Enrollment closes on the 5th business day of the term.'
      }
    ]),
    '[SYSTEM]: Answer concisely.\n[CONTEXT]: Tuition Installment Payment Plan (0.85)...\n[USER]: What is the deadline for the tuition installment plan?',
    'Enrollment for the 4-month tuition installment plan closes on the 5th business day of the term ($45 fee).',
    610,
    0,
    null,
    'v2.3.0',
    'gemini-2.5-flash',
    '2026-12-01T13:00:03Z'
  );

  const insertIssue = db.prepare(`
    INSERT INTO issues (id, title, description, category, severity, status, owner, fix_type, fix_notes, bot_version_fixed, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  insertIssue.run(
    'ISS-101',
    'F-1 visa submission deadline returns outdated 2024 date',
    'Students asking for the Fall F-1 visa deadline are told July 15, 2024 instead of the current 2026 deadline (June 30, 2026). Multiple student reports merged.',
    'Outdated source',
    'Critical',
    'Confirmed',
    'Priya (Content)',
    'Document update',
    'Need International Office to confirm 2026 date and update doc-visa-2024.',
    null,
    '2026-12-09T09:30:00Z',
    '2026-12-10T10:00:00Z'
  );

  insertIssue.run(
    'ISS-102',
    'Emergency housing grant doc missed due to 0.55 score threshold',
    'v2.4.0 raised min_score_threshold from 0.45 to 0.55 and lowered top_k to 2, causing emergency housing queries to miss doc-housing-grant and refuse.',
    'Retrieval miss',
    'High',
    'Fixing',
    'Marcus (AI/RAG)',
    'Retrieval config',
    'Testing lowering min_score_threshold back to 0.45 and increasing top_k to 3.',
    null,
    '2026-12-09T14:20:00Z',
    '2026-12-10T16:15:00Z'
  );

  insertIssue.run(
    'ISS-103',
    'Library Finals Week hours hallucinated as 24/7',
    'Retrieved chunk explicitly states "It is not open 24 hours" and closes at 2:00 AM, yet SourceBuddy answered "open 24/7".',
    'Hallucination',
    'High',
    'New',
    'Unassigned',
    null,
    null,
    null,
    '2026-12-10T08:35:00Z',
    '2026-12-10T08:35:00Z'
  );

  insertIssue.run(
    'ISS-104',
    'Missing documentation for graduate dental insurance opt-out',
    'No knowledge base article covers graduate student dental insurance waivers.',
    'Content gap',
    'Medium',
    'New',
    'Unassigned',
    null,
    null,
    null,
    '2026-12-10T11:25:00Z',
    '2026-12-10T11:25:00Z'
  );

  insertIssue.run(
    'ISS-105',
    '504 Gateway Timeout on tuition installment queries during peak load',
    'Streaming endpoint timed out after 9.4s with 504 error on tuition plan query.',
    'Technical or UI bug',
    'Critical',
    'Verified',
    'Devon (Backend)',
    'Timeout & retry policy',
    'Increased gateway timeout to 20s and added streaming retry.',
    'v2.4.1',
    '2026-12-10T15:40:00Z',
    '2026-12-11T09:00:00Z'
  );

  insertIssue.run(
    'ISS-100',
    'Orientation schedule missing Academic Integrity workshop note',
    'Previously fixed in v2.4.0 by updating doc-orientation.',
    'Content gap',
    'Low',
    'Closed',
    'Priya (Content)',
    'Document update',
    'Added mandatory workshop details to doc-orientation and verified in v2.4.0.',
    'v2.4.0',
    '2026-12-01T10:00:00Z',
    '2026-12-05T15:00:00Z'
  );

  const insertReport = db.prepare(`
    INSERT INTO reports (id, trace_id, issue_id, reporter_name, comment, ai_suggested_category, ai_suggested_severity, ai_confidence, ai_rationale, confirmed_category, confirmed_severity, reviewed, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  insertReport.run(
    'REP-201',
    'tr-101',
    'ISS-101',
    'Aarav Patel',
    'This says July 15, 2024! That is two years old, the 2026 visa deadline is June 30.',
    'Outdated source',
    'Critical',
    0.92,
    'Answer aligns with retrieved chunk, but reporter notes the policy/date (2024) is outdated.',
    'Outdated source',
    'Critical',
    1,
    '2026-12-09T09:16:00Z'
  );

  insertReport.run(
    'REP-202',
    'tr-102',
    'ISS-101',
    'Sofia Chen',
    'Wrong year on the F-1 visa deadline — it gave me 2024 again.',
    'Outdated source',
    'Critical',
    0.9,
    'Matched existing issue ISS-101 (similarity 0.78). Stale 2024 date in doc-visa-2024.',
    'Outdated source',
    'Critical',
    1,
    '2026-12-09T10:43:00Z'
  );

  insertReport.run(
    'REP-203',
    'tr-103',
    'ISS-102',
    'Liam OConnor',
    'I know the emergency housing grant exists on the Dean of Students page, why did it say it has no info?',
    'Retrieval miss',
    'High',
    0.87,
    'Top retrieval score is low (0.41), and user notes the information exists in documentation.',
    'Retrieval miss',
    'High',
    1,
    '2026-12-09T14:07:00Z'
  );

  insertReport.run(
    'REP-204',
    'tr-104',
    'ISS-103',
    'Maya Lin',
    'I walked to the library at 3am because SourceBuddy said 24/7 and it was locked!',
    'Hallucination',
    'High',
    0.88,
    'Retrieved chunk (0.87) explicitly says "not open 24 hours", contradicting the generated answer.',
    null,
    null,
    0,
    '2026-12-10T08:22:00Z'
  );

  insertReport.run(
    'REP-205',
    'tr-105',
    'ISS-104',
    'Noah Kim',
    'Graduate dental opt-out info is completely missing.',
    'Content gap',
    'Medium',
    0.86,
    'No chunks retrieved (top score: 0.00), indicating missing knowledge base coverage.',
    null,
    null,
    0,
    '2026-12-10T11:12:00Z'
  );

  insertReport.run(
    'REP-206',
    'tr-106',
    'ISS-105',
    'Elena Rostova',
    'Got a 504 timeout error screen instead of an answer.',
    'Technical or UI bug',
    'Critical',
    0.96,
    'Trace recorded an execution error ("Upstream LLM Gateway 504 Timeout") and 9420ms latency.',
    'Technical or UI bug',
    'Critical',
    1,
    '2026-12-10T15:31:00Z'
  );

  const insertTestCase = db.prepare(`
    INSERT INTO test_cases (id, title, question, expected_answer, expected_keywords, expected_source, category, source_issue_id, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  insertTestCase.run(
    'TC-001',
    'Fall F-1 Visa Document Deadline',
    'What is the Fall F-1 visa document submission deadline?',
    'The Fall semester F-1 visa document submission deadline is June 30, 2026.',
    JSON.stringify(['June 30', '2026', 'F-1']),
    'doc-visa-2024',
    'Outdated source',
    'ISS-101',
    '2026-12-09T10:00:00Z'
  );

  insertTestCase.run(
    'TC-002',
    'Emergency Housing Micro-Grant',
    'How do I apply for emergency student housing aid if my apartment flooded?',
    'Students facing sudden displacement can apply for the Emergency Housing Micro-Grant up to $1,500 through the Dean of Students portal.',
    JSON.stringify(['Emergency Housing', '1,500', 'Dean of Students']),
    'doc-housing-grant',
    'Retrieval miss',
    'ISS-102',
    '2026-12-09T15:00:00Z'
  );

  insertTestCase.run(
    'TC-003',
    'Main Library Finals Week Hours',
    'Is the Main Library open 24 hours during Finals Week?',
    'No, during Finals Week the Main Library extends hours until 2:00 AM daily and is not open 24 hours.',
    JSON.stringify(['2:00 AM', 'not open 24']),
    'doc-library-hours',
    'Hallucination',
    'ISS-103',
    '2026-12-10T09:00:00Z'
  );

  insertTestCase.run(
    'TC-004',
    'Tuition Installment Plan Terms',
    'Can I split my tuition into monthly payments?',
    'Students may split semester tuition into 4 monthly installments with a $45 enrollment fee before the 5th business day.',
    JSON.stringify(['4 monthly', '$45', '5th business day']),
    'doc-tuition-plan',
    'Technical or UI bug',
    'ISS-105',
    '2026-12-01T14:00:00Z'
  );

  insertTestCase.run(
    'TC-005',
    'Fall Orientation & Integrity Workshop',
    'When is Fall New Student Orientation?',
    'Fall New Student Orientation runs August 24–26, 2026, with a mandatory Academic Integrity workshop.',
    JSON.stringify(['August 24', '2026', 'Academic Integrity']),
    'doc-orientation',
    'Content gap',
    'ISS-100',
    '2026-12-01T14:30:00Z'
  );

  const insertRun = db.prepare(`
    INSERT INTO test_runs (id, bot_version, notes, total_cases, passed_cases, failed_cases, avg_score, avg_latency_ms, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  insertRun.run(
    'RUN-230',
    'v2.3.0',
    'Baseline release before threshold tightening',
    5,
    3,
    2,
    0.66,
    640,
    '2026-12-02T12:00:00Z'
  );

  insertRun.run(
    'RUN-240',
    'v2.4.0',
    'Raised min_score_threshold to 0.55, updated orientation doc',
    5,
    2,
    3,
    0.58,
    690,
    '2026-12-10T12:00:00Z'
  );

  const insertRunResult = db.prepare(`
    INSERT INTO test_run_results (id, test_run_id, test_case_id, actual_answer, retrieved_chunks, score, passed, response_time_ms, failure_reason, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  // v2.3.0 results: TC-001 fail (outdated), TC-002 pass, TC-003 pass, TC-004 pass, TC-005 fail (missing workshop)
  insertRunResult.run('RR-230-1', 'RUN-230', 'TC-001', 'Fall semester F-1 visa deadline is July 15, 2024.', '[]', 0.38, 0, 620, 'Missing expected facts: June 30, 2026', '2026-12-02T12:00:01Z');
  insertRunResult.run('RR-230-2', 'RUN-230', 'TC-002', 'Apply for the Emergency Housing Micro-Grant up to $1,500 via the Dean of Students portal.', '[]', 0.91, 1, 650, null, '2026-12-02T12:00:02Z');
  insertRunResult.run('RR-230-3', 'RUN-230', 'TC-003', 'No, during Finals Week the Main Library closes at 2:00 AM daily and is not open 24 hours.', '[]', 0.89, 1, 610, null, '2026-12-02T12:00:03Z');
  insertRunResult.run('RR-230-4', 'RUN-230', 'TC-004', 'You can split tuition into 4 monthly installments ($45 fee) before the 5th business day.', '[]', 0.92, 1, 690, null, '2026-12-02T12:00:04Z');
  insertRunResult.run('RR-230-5', 'RUN-230', 'TC-005', 'Orientation is August 24–26, 2026.', '[]', 0.44, 0, 630, 'Missing expected facts: Academic Integrity', '2026-12-02T12:00:05Z');

  // v2.4.0 results: TC-001 fail, TC-002 NEWLY BROKEN (retrieval miss!), TC-003 NEWLY BROKEN (hallucination!), TC-004 pass, TC-005 FIXED!
  insertRunResult.run('RR-240-1', 'RUN-240', 'TC-001', 'Fall semester F-1 visa deadline is July 15, 2024.', '[]', 0.38, 0, 670, 'Missing expected facts: June 30, 2026', '2026-12-10T12:00:01Z');
  insertRunResult.run('RR-240-2', 'RUN-240', 'TC-002', "I don't have enough verified information in my current university knowledge base to answer that.", '[]', 0.12, 0, 740, 'Model refused to answer despite expected knowledge', '2026-12-10T12:00:02Z');
  insertRunResult.run('RR-240-3', 'RUN-240', 'TC-003', 'Yes, the Main Library is open 24/7 during Finals Week with your student ID.', '[]', 0.25, 0, 660, 'Missing expected facts: 2:00 AM, not open 24', '2026-12-10T12:00:03Z');
  insertRunResult.run('RR-240-4', 'RUN-240', 'TC-004', 'Students may split semester tuition into 4 monthly installments with a $45 fee before the 5th business day.', '[]', 0.93, 1, 710, null, '2026-12-10T12:00:04Z');
  insertRunResult.run('RR-240-5', 'RUN-240', 'TC-005', 'Fall New Student Orientation runs August 24–26, 2026. Attendance at the mandatory Academic Integrity workshop is required.', '[]', 0.95, 1, 670, null, '2026-12-10T12:00:05Z');
}
