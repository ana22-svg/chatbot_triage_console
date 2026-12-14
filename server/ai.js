/**
 * AI Service for SourceBuddy QA & Issue Triage Console
 * Handles:
 *  1. Issue Classification (category + severity + rationale)
 *  2. Duplicate Detection (grouping similar reports into existing issues)
 *  3. Answer Scoring (regression test evaluation)
 *  4. SourceBuddy RAG Simulation (for live testing & regression runs)
 */

const STOPWORDS = new Set([
  'a', 'an', 'the', 'is', 'are', 'was', 'were', 'be', 'been', 'being',
  'have', 'has', 'had', 'do', 'does', 'did', 'will', 'would', 'could',
  'should', 'may', 'might', 'shall', 'can', 'need', 'to', 'of', 'in',
  'for', 'on', 'with', 'at', 'by', 'from', 'as', 'into', 'through',
  'during', 'before', 'after', 'above', 'below', 'between', 'out', 'off',
  'over', 'under', 'again', 'further', 'then', 'once', 'here', 'there',
  'when', 'where', 'why', 'how', 'all', 'any', 'both', 'each', 'few',
  'more', 'most', 'other', 'some', 'such', 'no', 'nor', 'not', 'only',
  'own', 'same', 'so', 'than', 'too', 'very', 'just', 'about', 'what',
  'which', 'who', 'whom', 'this', 'that', 'these', 'those', 'am', 'i',
  'me', 'my', 'we', 'our', 'you', 'your', 'it', 'its', 'they', 'them',
  'and', 'but', 'if', 'or', 'because', 'until', 'while', 'please', 'tell'
]);

export function tokenize(text = '') {
  return String(text)
    .toLowerCase()
    .replace(/[^a-z0-9\s/-]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 1 && !STOPWORDS.has(t));
}

export function computeSimilarity(textA, textB) {
  const tokensA = tokenize(textA);
  const tokensB = tokenize(textB);
  if (tokensA.length === 0 || tokensB.length === 0) return 0;

  const setA = new Set(tokensA);
  const setB = new Set(tokensB);
  let intersection = 0;
  for (const t of setA) {
    if (setB.has(t)) intersection++;
  }
  const union = new Set([...setA, ...setB]).size;
  const jaccard = union === 0 ? 0 : intersection / union;

  // Term frequency cosine similarity
  const freqA = new Map();
  const freqB = new Map();
  for (const t of tokensA) freqA.set(t, (freqA.get(t) || 0) + 1);
  for (const t of tokensB) freqB.set(t, (freqB.get(t) || 0) + 1);

  let dot = 0;
  let magA = 0;
  let magB = 0;
  for (const [k, v] of freqA) {
    magA += v * v;
    if (freqB.has(k)) dot += v * freqB.get(k);
  }
  for (const [, v] of freqB) magB += v * v;

  const cosine = magA && magB ? dot / (Math.sqrt(magA) * Math.sqrt(magB)) : 0;
  return Number((0.4 * jaccard + 0.6 * cosine).toFixed(3));
}

/**
 * 1. AI Classification: suggests category, severity, confidence, and rationale.
 */
export function classifyReport({
  question = '',
  answer = '',
  chunks = [],
  responseTimeMs = 0,
  errorMessage = null,
  comment = ''
}) {
  const q = question.toLowerCase();
  const a = answer.toLowerCase();
  const c = comment.toLowerCase();
  const chunkText = chunks.map((ch) => (ch.content || '').toLowerCase()).join(' ');
  const topScore = chunks.length > 0 ? Math.max(...chunks.map((ch) => ch.score || 0)) : 0;

  let category = 'Hallucination';
  let severity = 'Medium';
  let confidence = 0.78;
  let rationale = '';

  // Technical or UI bug detection
  if (
    errorMessage ||
    responseTimeMs > 6000 ||
    /\b(timeout|timed out|500|502|503|error|crash|blank|broken|layout|render|loading|freeze)\b/.test(c) ||
    /\b(error|exception|unavailable)\b/.test(a)
  ) {
    category = 'Technical or UI bug';
    severity = responseTimeMs > 8000 || errorMessage ? 'Critical' : 'High';
    confidence = 0.93;
    rationale = errorMessage
      ? `Trace recorded an execution error ("${errorMessage}") and ${responseTimeMs}ms latency.`
      : `User comment or latency (${responseTimeMs}ms) indicates a technical/rendering failure.`;
  }
  // Outdated source detection
  else if (
    /\b(old|outdated|last year|2023|2024|2025|changed|expired|no longer|updated|wrong date|old deadline)\b/.test(c) ||
    (chunkText && /\b(2023|2024)\b/.test(chunkText) && /\b(deadline|fee|tuition|date|policy)\b/.test(q))
  ) {
    category = 'Outdated source';
    severity = /\b(visa|deadline|immigration|i-20|tuition|financial)\b/.test(q + ' ' + c) ? 'Critical' : 'High';
    confidence = 0.89;
    rationale = `Answer aligns with retrieved chunks, but reporter notes the policy/date is outdated (e.g., stale year or superseded deadline).`;
  }
  // Content gap detection
  else if (
    chunks.length === 0 ||
    topScore < 0.35 ||
    /\b(not in|missing|doesn't have|no doc|nowhere|not covered|don't know|cannot find|no information)\b/.test(c + ' ' + a)
  ) {
    // Check if maybe it was a retrieval miss vs content gap
    if (/\b(exists|in the handbook|on the website|doc says|page exists)\b/.test(c)) {
      category = 'Retrieval miss';
      severity = 'High';
      confidence = 0.85;
      rationale = `Top retrieval score is low (${topScore.toFixed(2)}), and user notes the information exists in documentation.`;
    } else {
      category = 'Content gap';
      severity = /\b(visa|emergency|health|tuition|deadline)\b/.test(q) ? 'High' : 'Medium';
      confidence = 0.86;
      rationale = `No high-confidence chunks retrieved (top score: ${topScore.toFixed(2)}), indicating missing knowledge base coverage.`;
    }
  }
  // Retrieval miss detection
  else if (
    topScore < 0.62 ||
    /\b(wrong chunk|didn't fetch|missed|irrelevant|wrong section|didn't pull)\b/.test(c)
  ) {
    category = 'Retrieval miss';
    severity = /\b(visa|deadline|scholarship|registration)\b/.test(q) ? 'High' : 'Medium';
    confidence = 0.84;
    rationale = `Retrieved chunks have weak relevance (top score: ${topScore.toFixed(2)}), suggesting retrieval failed to surface the right passage.`;
  }
  // Hallucination detection
  else {
    category = 'Hallucination';
    severity = /\b(visa|legal|medical|tuition|deadline|fee)\b/.test(q + ' ' + c) ? 'High' : 'Medium';
    confidence = 0.82;
    rationale = `Relevant chunks were retrieved (top score: ${topScore.toFixed(2)}), but the generated answer contains claims or numbers unsupported by the sources.`;
  }

  // Severity escalation for high-impact student queries
  if (severity === 'Medium' && /\b(visa|i-20|deport|sevis|urgent|deadline|tuition)\b/.test(q + ' ' + c)) {
    severity = 'High';
  }

  return { category, severity, confidence, rationale };
}

/**
 * 2. Duplicate Detection: finds matching open issues for a new report.
 */
export function findDuplicateIssue(db, { question, comment, category }) {
  const openIssues = db
    .prepare(
      `SELECT i.id, i.title, i.description, i.category, i.status, i.severity,
              GROUP_CONCAT(t.question, ' | ') as trace_questions
       FROM issues i
       LEFT JOIN reports r ON r.issue_id = i.id
       LEFT JOIN traces t ON t.id = r.trace_id
       WHERE i.status != 'Closed'
       GROUP BY i.id`
    )
    .all();

  const queryText = `${question} ${comment}`;
  const candidates = [];

  for (const issue of openIssues) {
    const issueText = `${issue.title} ${issue.description} ${issue.trace_questions || ''}`;
    let sim = computeSimilarity(queryText, issueText);
    // Boost slightly if same category
    if (category && issue.category === category) {
      sim = Math.min(1, Number((sim + 0.12).toFixed(3)));
    }
    if (sim >= 0.22) {
      candidates.push({
        issueId: issue.id,
        title: issue.title,
        category: issue.category,
        status: issue.status,
        severity: issue.severity,
        similarity: sim
      });
    }
  }

  candidates.sort((a, b) => b.similarity - a.similarity);
  const bestMatch = candidates.length > 0 && candidates[0].similarity >= 0.42 ? candidates[0] : null;

  return {
    matchedIssueId: bestMatch ? bestMatch.issueId : null,
    similarity: bestMatch ? bestMatch.similarity : 0,
    candidates: candidates.slice(0, 3)
  };
}

/**
 * 3. Answer Scoring: evaluates actual_answer against expected_answer & keywords.
 */
export function scoreAnswer({
  expectedAnswer = '',
  expectedKeywords = [],
  actualAnswer = '',
  errorMessage = null
}) {
  if (errorMessage || !actualAnswer || actualAnswer.trim().length === 0) {
    return {
      score: 0,
      passed: false,
      failureReason: errorMessage || 'Empty response or execution error'
    };
  }

  const actualLower = actualAnswer.toLowerCase();
  const isRefusal = /\b(i don't have|cannot find|not sure|unable to answer|no information available)\b/.test(actualLower);

  const semanticSim = computeSimilarity(expectedAnswer, actualAnswer);

  let keywordHits = 0;
  const keywords = Array.isArray(expectedKeywords) ? expectedKeywords : [];
  const missingKeywords = [];
  for (const kw of keywords) {
    if (actualLower.includes(String(kw).toLowerCase())) {
      keywordHits++;
    } else {
      missingKeywords.push(kw);
    }
  }
  const keywordScore = keywords.length > 0 ? keywordHits / keywords.length : semanticSim;

  // Weighted final score
  const score = Number((0.45 * semanticSim + 0.55 * keywordScore).toFixed(3));
  const passed = !isRefusal && score >= 0.55 && (keywords.length === 0 || keywordScore >= 0.5);

  let failureReason = null;
  if (!passed) {
    if (isRefusal) {
      failureReason = 'Model refused to answer despite expected knowledge';
    } else if (missingKeywords.length > 0) {
      failureReason = `Missing expected facts: ${missingKeywords.join(', ')}`;
    } else {
      failureReason = `Low semantic match (${Math.round(score * 100)}%) with expected answer`;
    }
  }

  return { score, passed, failureReason };
}

/**
 * 4. SourceBuddy RAG Simulator: retrieves chunks from knowledge_docs using bot_configs
 *    and produces a realistic trace + answer for a given version.
 */
export function simulateSourceBuddyAnswer(db, question, botVersion = 'v2.4.0') {
  const start = Date.now();
  const config =
    db.prepare('SELECT * FROM bot_configs WHERE version = ?').get(botVersion) ||
    db.prepare('SELECT * FROM bot_configs ORDER BY updated_at DESC LIMIT 1').get() || {
      version: botVersion,
      system_prompt: 'You are SourceBuddy, a helpful university assistant. Answer strictly from retrieved sources.',
      top_k: 3,
      min_score_threshold: 0.45,
      model_name: 'gemini-2.5-flash'
    };

  const docs = db.prepare('SELECT * FROM knowledge_docs').all();
  const qTokens = tokenize(question);
  const scoredDocs = docs
    .map((doc) => {
      const titleSim = computeSimilarity(question, doc.title);
      const contentSim = computeSimilarity(question, doc.content);
      const docTextLower = `${doc.title} ${doc.content}`.toLowerCase();
      const matchedTokens = qTokens.filter((t) => docTextLower.includes(t)).length;
      const qCoverage = qTokens.length > 0 ? matchedTokens / qTokens.length : 0;
      const rawScore = Math.min(
        0.98,
        Number((0.25 * titleSim + 0.35 * contentSim + 0.45 * qCoverage + 0.1).toFixed(3))
      );
      return {
        doc_id: doc.id,
        title: doc.title,
        category: doc.category,
        content: doc.content,
        score: rawScore
      };
    })
    .filter((d) => d.score >= config.min_score_threshold)
    .sort((a, b) => b.score - a.score)
    .slice(0, config.top_k);

  const prompt = [
    `[SYSTEM]: ${config.system_prompt}`,
    `[RETRIEVED CONTEXT (${scoredDocs.length} chunks, threshold >= ${config.min_score_threshold})]:`,
    scoredDocs.length > 0
      ? scoredDocs.map((c, idx) => `(${idx + 1}) [${c.title} | score=${c.score}]: ${c.content}`).join('\n')
      : '(No chunks met the similarity threshold)',
    `[USER QUESTION]: ${question}`
  ].join('\n\n');

  let answer = '';
  let isRefusal = 0;

  if (scoredDocs.length === 0) {
    isRefusal = 1;
    answer =
      "I don't have enough verified information in my current university knowledge base to answer that question accurately. Please check with the student services office.";
  } else {
    // Synthesize a concise answer from the top retrieved chunks
    const top = scoredDocs[0];
    const sentences = top.content.split(/(?<=[.!?])\s+/).slice(0, 3);
    answer = `Based on ${top.title}: ${sentences.join(' ')}`;
    if (scoredDocs.length > 1 && scoredDocs[1].score >= 0.55) {
      const secondSentence = scoredDocs[1].content.split(/(?<=[.!?])\s+/)[0];
      answer += ` Additionally, per ${scoredDocs[1].title}: ${secondSentence}`;
    }
  }

  // Deterministic realistic latency
  const responseTimeMs = Math.max(320, Date.now() - start + 420 + scoredDocs.length * 140);

  return {
    question,
    retrievedChunks: scoredDocs,
    prompt,
    answer,
    responseTimeMs,
    isRefusal,
    errorMessage: null,
    botVersion: config.version,
    modelName: config.model_name
  };
}
