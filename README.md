# SourceBuddy QA & Issue Triage Console

A full-stack QA and issue triage console for **SourceBuddy** to track bad chatbot answers, inspect full RAG traces, classify and group duplicate reports, apply fixes, and run regression tests across bot versions.

## Features

- **Dashboard:** Issues by category, refusal rate, average & P95 response time, and open high-severity items.
- **Triage Board:** Kanban workflow (`New` → `Confirmed` → `Fixing` → `Verified` → `Closed`) with search and category/severity filters.
- **Trace View:** Single-page inspection of the question, retrieved chunks with similarity scores, compiled prompt, answer, latency, AI classification rationale, manual label review, and test case promotion.
- **Duplicate Grouping & Merging:** Automatic similarity-based grouping of related reports plus manual issue merging.
- **Regression Tests:** Side-by-side version comparison highlighting newly broken, fixed, and still-failing cases.
- **Fix Workbench:** Edit knowledge base documents and bot configurations (`system_prompt`, `top_k`, `min_score_threshold`) and re-run the test suite.

## Getting Started

```bash
npm install
npm start
```

Open `http://localhost:3001` in your browser.

## Running Tests

```bash
npm test
```
