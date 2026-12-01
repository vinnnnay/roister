# roister — Lead Qualification & Data Cleaning Pipeline

![Next.js](https://img.shields.io/badge/Next.js-15_App_Router-black?logo=next.js)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-Neon_Serverless-4169E1?logo=postgresql&logoColor=white)
![Drizzle ORM](https://img.shields.io/badge/Drizzle-ORM-C5F74F?logo=drizzle&logoColor=black)
![Google Gemini](https://img.shields.io/badge/LLM-Google_Gemini-4285F4?logo=google&logoColor=white)
![Vitest](https://img.shields.io/badge/Tests-Vitest-6E9F18?logo=vitest&logoColor=white)

A scalable, ICP-driven lead qualification and data-cleaning pipeline built for serverless deployments. Upload a prospect CSV (up to tens of thousands of rows) and an Ideal Customer Profile (ICP) PDF, review or customize the auto-generated qualification prompts, monitor live batch progress with stop/resume support, and stream clean, qualified leads to CSV.

---

## Table of Contents

- [Key Features](#key-features)
- [Architecture](#architecture)
- [Pipeline Stages & Rules](#pipeline-stages--rules)
- [Prompt Lab](#prompt-lab)
- [Scalability & Reliability](#scalability--reliability)
- [API Endpoints](#api-endpoints)
- [Project Structure](#project-structure)
- [Environment Variables](#environment-variables)
- [Local Setup](#local-setup)
- [Testing & Load Generation](#testing--load-generation)
- [Deploying to Vercel](#deploying-to-vercel)

---

## Key Features

- **Chunked CSV Import:** Browser-side streaming with Papaparse in ~1,000-row chunks avoids serverless body-size limits, tolerates header variations via case-insensitive aliases, logs parse errors to `import_errors`, and preserves every original row in `jsonb`.
- **ICP PDF Prompt Generation:** Extracts text from uploaded ICP PDFs using `unpdf` and generates editable `company_fit` and `title_fit` prompts via Google Gemini, snapshotting the exact prompts used at run start.
- **Resumable State Machine:** Long-running jobs execute as short, idempotent `/tick` calls backed by PostgreSQL (`FOR UPDATE SKIP LOCKED` + lease expiration), supporting pause, resume, and crash recovery.
- **Deduplicated LLM Scoring:** Scores each unique company once and each unique job title once (only on company-fit leads), cutting LLM volume dramatically on large datasets.
- **Post-Fit Data Hygiene:** Filters personal email providers (with company-domain exceptions), validates email-to-company domain alignment using `tldts`, and normalizes first names and company names.
- **Live Dashboard & Streaming Export:** Real-time pipeline stepper, stage breakdown metrics, server-side paginated/filterable leads view, and keyset-paginated streaming CSV export.

---

## Architecture

Serverless platforms impose short request timeouts, so roister models every qualification run as a **PostgreSQL-backed state machine** advanced by short, idempotent `POST /api/campaigns/:id/tick` calls.

```mermaid
flowchart LR
    A[Browser: Papaparse 1k-row chunks] -->|POST /import| B[(Neon PostgreSQL)]
    C[Browser: ICP PDF] -->|POST /icp + unpdf + Gemini| B
    D[Frontend Tick Driver] -->|POST /tick| E{Stage State Machine}
    E -->|1. clean| F[Set-based SQL: blank, malformed, duplicate]
    E -->|2. company_fit| G[Unique companies batched via Gemini + p-limit]
    E -->|3. title_fit| H[Unique titles on company-fit leads]
    E -->|4. finalize| I[Personal email, tldts domain check, name cleaning]
    B -->|GET /progress| D
    B -->|GET /export ReadableStream| J[Qualified CSV Download]
```

**Monotonic stage transitions:** `import` → `clean` → `company_fit` → `title_fit` → `finalize` (`completed`).

---

## Pipeline Stages & Rules

| Stage | Behavior & Documented Edge-Case Rules |
|---|---|
| **1. Import** | Streams CSV in 1,000-row chunks; maps common header aliases (e.g., `Work Email`, `email_address`, `Organization Name`, `Company Website`); stores full original row in `leads.raw`. |
| **2. Clean (SQL)** | Whole-table SQL drops `blank_email` (`NULL`, empty, `N/A`, `null`, `none`, `-`), `malformed_email` (pragmatic RFC-style regex), and `duplicate_email` (keeps earliest `row_index` via `row_number()`). |
| **3. Company Fit** | Groups pending leads by `company_key` (registrable domain, falling back to normalized company name). Evaluates each unique company once with Zod validation, missing-ID sub-batch recovery, and model fallback (`RateLimitError` cooldown on `429`/`503`). |
| **4. Title Fit** | Runs only on `company_fit = 'fit'` leads, deduplicated by normalized title. **Blank titles are deterministically marked `no_fit` (`title_no_fit`).** |
| **5. Post-Fit Checks** | **Personal email:** Drops free webmail domains (`gmail.com`, `yahoo.com`, `outlook.com`, `icloud.com`, `proton.me`, etc.) unless the company's own domain matches that provider (`jane@gmail.com` at `gmail.com` is kept).<br>**Domain matching:** Uses `tldts` to compare second-level domain labels across TLDs and subdomains (`pat@acme.io` matches `acme.com`; `alex@mail.acme.com` matches `https://www.acme.com`). **If no company domain is available, the lead is kept.** |
| **6. Name Cleaning** | **First name:** Strips honorific prefixes (`Dr`, `Prof`, `Professor`, `Mr`, `Mrs`, `Ms`, `Miss`, `Sir`) and emojis/symbols; if stripped and multiple words remain, keeps only the first word (`Dr. Mary Ann` → `Mary`; `Jane Smith` stays `Jane Smith`).<br>**Company name:** Strips trailing taglines (`Orbit Software - Powered by AI` → `Orbit Software`), corporate suffixes (`Inc`, `LLC`, `Ltd`, `Pte Ltd`, `Co Ltd`, `LLP`, etc.), and expands short-abbreviation parentheticals (`TFWW, Inc (TForce Worldwide)` → `TForce Worldwide`). |

---

## Prompt Lab

In a campaign's **Prompts** tab, **Prompt Lab** lets you dry-run an edited company-fit or title-fit prompt before committing to a full re-run:

- Click **Test on sample** under either prompt textarea to evaluate up to 50 random already-scored unique companies (or unique normalized titles from company-fit leads) using the draft prompt without writing to the database.
- Inspect the summary (`X flip to fit, Y flip to no_fit, Z unchanged, sample of N`) and the comparison table of flipped items (plus unchanged examples) with `fit` / `no_fit` badges and reasons, or click **Re-sample** for a fresh random sample.
- Click **Apply and re-run** to save the draft prompt, clear cached results for that stage and downstream stages only (preserving preprocessing and, for title edits, company-fit results), and restart the state-machine tick loop from that stage.
- Sample testing is rate-limited per campaign (6 tests/minute) and disabled while a campaign is actively processing.

---

## Scalability & Reliability

- **No Full-File Server Uploads:** Papaparse parses CSVs client-side and sends ~1,000-row chunks with idempotent `ON CONFLICT DO NOTHING` on `(campaign_id, row_index)`.
- **Set-Based SQL:** Preprocessing and bulk lead updates execute as set-based PostgreSQL queries (`UPDATE ... FROM jsonb_to_recordset`) rather than row-by-row round trips.
- **Concurrency & Rate-Limit Resilience:** `p-limit` bounds concurrent LLM calls (`LLM_CONCURRENCY=3` by default), batches reduce request volume (`COMPANY_BATCH_SIZE=50`, `TITLE_BATCH_SIZE=100`), and `429`/`503` spikes automatically fall back across Gemini Flash models or trigger a non-fatal cooldown before resuming.
- **Hybrid Neon Transport:** Stateless HTTPS (`neon-http`) handles single queries and reads without idle WebSocket drops, while `withPoolTx` (`neon-serverless` `Pool`) handles interactive `FOR UPDATE SKIP LOCKED` batch claims with automatic pool reset/retry.
- **Streaming Export:** `GET /api/campaigns/:id/export` uses keyset pagination (`id > lastId`) inside a `ReadableStream` so large exports stay constant-memory.

---

## API Endpoints

| Method | Route | Description |
|---|---|---|
| `GET` | `/api/campaigns` | List campaigns with imported and qualified counts |
| `POST` | `/api/campaigns` | Create a new draft campaign |
| `GET` / `DELETE` | `/api/campaigns/:id` | Fetch campaign details, progress, and import errors / delete campaign |
| `POST` | `/api/campaigns/:id/import` | Bulk-insert a CSV chunk and record parse errors |
| `POST` | `/api/campaigns/:id/icp` | Extract ICP PDF text and generate editable prompts |
| `PATCH` | `/api/campaigns/:id/prompts` | Save edited company-fit and title-fit prompts |
| `POST` | `/api/campaigns/:id/prompts/test` | Dry-run a draft prompt on a random sample (`company` or `title`) without DB writes |
| `POST` | `/api/campaigns/:id/start` | Snapshot prompts, run preprocessing (or staged reset via `fromStage`), and start |
| `POST` | `/api/campaigns/:id/tick` | Execute one idempotent batch of the active stage |
| `POST` | `/api/campaigns/:id/pause` | Pause processing cleanly at the next batch boundary |
| `POST` | `/api/campaigns/:id/resume` | Resume a paused campaign from its current stage |
| `GET` | `/api/campaigns/:id/progress` | Return stage, status, and aggregate breakdown counts |
| `GET` | `/api/campaigns/:id/leads` | Paginated (`50/page`), filterable leads list with prompt snapshot |
| `GET` | `/api/campaigns/:id/export` | Stream RFC-4180 CSV (`?scope=qualified` or `?scope=all`) |

---

## Project Structure

```text
.
├── drizzle.config.ts
├── package.json
├── vitest.config.ts
├── .env.example
├── scripts/
│   ├── create-samples.ts        # Generates small sample CSV + ICP PDF in sample-data/
│   └── generate-30k.ts          # Generates synthetic 30,000-row load-test CSV
├── sample-data/
│   ├── sample-icp.pdf
│   ├── sample-leads.csv
│   └── leads-30k.csv
├── src/
│   ├── app/
│   │   ├── page.tsx             # Campaigns dashboard
│   │   ├── campaigns/new/page.tsx
│   │   ├── campaigns/[id]/page.tsx
│   │   └── api/campaigns/...    # Next.js App Router API route handlers
│   ├── components/
│   │   ├── AppShell.tsx
│   │   ├── PromptLabPanel.tsx
│   │   └── StatusBadge.tsx
│   ├── db/
│   │   ├── client.ts            # neon-http + Pool transaction helper
│   │   ├── schema.ts            # Drizzle schema & indexes
│   │   └── migrations/          # Generated Drizzle SQL migrations
│   └── lib/
│       ├── clean/               # Email, tldts domain matching, first/company name cleaning
│       ├── csv/                 # Header alias mapping & browser chunk uploader
│       ├── llm/                 # Gemini client, fallback chain, Zod schemas, meta-prompts
│       ├── pdf/                 # unpdf text extraction
│       └── pipeline/            # preprocess, company-fit, title-fit, post-checks, prompt-lab, tick
└── tests/
    ├── clean.test.ts
    ├── csv-map.test.ts
    ├── llm-batch.test.ts
    └── prompt-lab.test.ts
```

---

## Environment Variables

Copy `.env.example` to `.env.local` and configure:

| Variable | Default | Description |
|---|---|---|
| `DATABASE_URL` | — | Neon pooled PostgreSQL connection string (`?sslmode=require`) |
| `LLM_PROVIDER` | `gemini` | Chat LLM provider |
| `LLM_API_KEY` | — | Google Gemini API key |
| `LLM_MODEL` | `gemini-3.8-flash` | Primary Gemini model |
| `LLM_FALLBACK_MODELS` | *(optional)* | Comma-separated fallback models for `429`/`503` resilience |
| `LLM_CONCURRENCY` | `3` | Max concurrent LLM batch requests per tick |
| `COMPANY_BATCH_SIZE` | `50` | Unique companies per LLM request |
| `TITLE_BATCH_SIZE` | `100` | Unique titles per LLM request |
| `TICK_LEASE_SECONDS` | `120` | Lease duration before an interrupted batch is reclaimed |

---

## Local Setup

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Configure environment variables:**
   ```bash
   cp .env.example .env.local
   ```
   Fill in `DATABASE_URL` (from [console.neon.tech](https://console.neon.tech)) and `LLM_API_KEY` (from [aistudio.google.com](https://aistudio.google.com/apikey)).

3. **Push the Drizzle schema to Neon:**
   ```bash
   node --env-file=.env.local node_modules/drizzle-kit/bin.cjs push
   ```

4. **Start the development server:**
   ```bash
   npm run dev
   ```
   Open [http://localhost:3000](http://localhost:3000).

---

## Testing & Load Generation

Run the Vitest suite and TypeScript type check:

```bash
npm test
npx tsc --noEmit
```

Generate sample data or a 30,000-row synthetic CSV for load testing:

```bash
npx tsx scripts/create-samples.ts
npx tsx scripts/generate-30k.ts sample-data/leads-30k.csv
```

---

## Deploying to Vercel

1. Push this repository to GitHub (`.env.local` is gitignored).
2. Import the repository at [vercel.com/new](https://vercel.com/new).
3. Add the environment variables from `.env.example` in **Project Settings → Environment Variables**.
4. Ensure your production Neon database has the schema applied (`npx drizzle-kit push`).
5. Deploy and verify CSV upload, ICP prompt generation, qualification ticks, and CSV export on the public URL.
