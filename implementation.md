# Implementation Spec: roister Lead Qualification

**Stack:** TypeScript, Next.js (App Router), Node.js, PostgreSQL (Neon), Drizzle ORM, Google Gemini (`@google/genai`), Vitest, Tailwind CSS  
**Hosting:** Vercel

---

## 1. Core Architecture

Qualification runs as a **PostgreSQL-backed state machine** advanced by short, idempotent `POST /api/campaigns/:id/tick` requests so large datasets (30k+ rows) stay within serverless execution limits:

- **Stages:** `import` → `clean` → `company_fit` → `title_fit` → `finalize`
- **Statuses:** `draft`, `processing`, `paused`, `completed`, `failed`
- **Resumability:** Work items in `company_fit_results` and `title_fit_results` are claimed via `FOR UPDATE SKIP LOCKED` with `lease_expires_at` timestamps; interrupted batches are automatically reclaimed.
- **Database Transport:** Stateless HTTPS (`neon-http`) for reads and single statements; pooled WebSocket transactions (`withPoolTx`) for interactive `FOR UPDATE SKIP LOCKED` claims and multi-statement resets.

---

## 2. Pipeline Stages

1. **Chunked Import (`POST /api/campaigns/:id/import`):** Papaparse streams CSV rows in ~1,000-row chunks; column aliases are mapped case-insensitively (`src/lib/csv/header-map.ts`) and original rows are stored in `leads.raw`.
2. **ICP Prompt Generation (`POST /api/campaigns/:id/icp`):** `unpdf` extracts PDF text and Gemini generates editable `company_prompt` and `title_prompt` definitions.
3. **SQL Preprocessing (`src/lib/pipeline/preprocess.ts`):** Set-based SQL drops `blank_email`, `malformed_email`, and `duplicate_email` (retaining lowest `row_index`) and seeds `company_fit_results`.
4. **Company Fit (`src/lib/pipeline/company-fit.ts`):** Evaluates each unique `company_key` once in batches with `p-limit` concurrency, Zod validation, missing-ID recovery, model fallback, and non-fatal `RateLimitError` cooldown.
5. **Title Fit (`src/lib/pipeline/title-fit.ts`):** Evaluates unique normalized titles on `company_fit = 'fit'` leads only; blank titles are deterministically dropped (`title_no_fit`).
6. **Post-Fit Data Checks (`src/lib/pipeline/post-checks.ts`):** Filters personal email domains (unless company domain matches), matches email vs company domain second-level labels via `tldts` (keeping leads without a company domain), cleans first names and company names, and marks survivors `qualified`.
7. **Streaming Export (`GET /api/campaigns/:id/export`):** Keyset-paginated `ReadableStream` outputs CSV rows incrementally.

---

## 3. Feature: Prompt Lab

Allows iterating on `company_prompt` or `title_prompt` in the campaign **Prompts** tab against a random sample before re-running the full list:

- **API (`POST /api/campaigns/:id/prompts/test`):**
  - Zod-validated payload: `{ type: "company" | "title", prompt: string, sampleSize?: number }` (default `50`, max `100`).
  - Rejects requests when `campaign.status === "processing"` (`409`) and enforces a per-campaign sliding-window rate limit (`6` tests per `60s`, returning `429` with `Retry-After`).
  - Samples completed rows (`ORDER BY random() LIMIT sampleSize`) from `company_fit_results` or from `title_fit_results` restricted to titles present on `company_fit = 'fit'` leads.
  - Reuses `evaluateCompanyFitBatch` / `evaluateTitleFitBatch` in chunks without mutating the database.
  - Compares stored vs. draft decisions via `compareFitResults(current, draft)` in `src/lib/pipeline/prompt-lab.ts`, returning `{ sampleSize, unchanged, flipsToFit, flipsToNoFit, missingIds, rows }` (all flipped items plus up to 5 unchanged examples).
- **Stage-Scoped Re-run (`POST /api/campaigns/:id/start`):**
  - Supports `{ rerun: true, fromStage: "clean" | "company_fit" | "title_fit" }`.
  - `"company_fit"` clears `company_fit_results` + `title_fit_results`, preserves SQL preprocessing drops, resets remaining leads, re-seeds `company_fit_results`, and restarts from `company_fit`.
  - `"title_fit"` clears only `title_fit_results`, preserves both preprocessing and `company_fit_results`, resets `company_fit = 'fit'` leads, re-seeds `title_fit_results`, and restarts from `title_fit`.
- **UI (`src/components/PromptLabPanel.tsx` & `src/app/campaigns/[id]/page.tsx`):**
  - Renders **Test on sample** under each prompt textarea (disabled while processing).
  - Displays the summary card, **Re-sample** button, **Apply and re-run** button, and comparison table using `StatusBadge`.
