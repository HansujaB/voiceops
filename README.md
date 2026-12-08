# VoiceOps

A voice assistant for investigating business performance and acting on approved requests.

## Run Phase 2

Install Docker Desktop with Linux containers, then run from the repository root:

```sh
docker compose up --build -d
```

Open [the dashboard](http://localhost:3000) or [FastAPI docs](http://localhost:8000/docs).
Stop with `docker compose down`. PostgreSQL keeps the sample ledger in a named volume.
The services bind to localhost. This unauthenticated demo uses a fixed local database
password. Keep it local and use synthetic data only. The dashboard works without a key.

### Try the revenue investigation

Select **Latest month**, then **What drove the revenue change?** November 2026
has eight fewer enterprise invoices than October. Compare categories and export
the monthly totals as CSV. The ledger shows the numerical contribution of each
category. It cannot establish why a customer stopped paying.

Try “Why did revenue fall last month? Compare expenses and profit.” Expand
**View ledger evidence** to verify the generated narrative against exact figures.
Each question starts fresh. Voice, PDF generation, email and memory come later.

### How a question runs

`POST /ask` accepts JSON such as `{"question":"Compare revenue and expenses","months":6}`.
The dashboard forwards this through `/api/ask`. Newline-delimited JSON streams
step names, followed by an answer with dates and evidence or an error.

LangGraph coordinates four roles. Groq plans a validated tool call, the database
step reads a fixed ledger query, Python computes changes and invoice counts, and
Groq selects supporting evidence. The backend assembles the report from computed
facts so the model cannot invent amounts or causes. PostgreSQL runs the query in a read-only transaction.
The model cannot submit SQL. Check the evidence because generated explanations
can be wrong. Dates refer to the sample calendar. Only equal adjacent periods
with enough history are supported.

Groq is the sole model service. Its hosted `openai/gpt-oss-20b` model needs only
a Groq key. Up to two requests send the question and aggregate evidence to Groq.
Stay on the free plan. There is no automatic paid fallback. Missing keys, quota
limits or provider failures trigger a labeled local summary when possible.
Local keyword matching has limited date support. Check the displayed period.

### Data and architecture

Next.js proxies requests to FastAPI, which reads a PostgreSQL ledger seeded once
with 72 fictional customers and 24 months of sales and expenses. Reporting periods
end at the latest sample month. Each comparison covers the immediately preceding
period of equal length. Profit means recorded sales less recorded expenses.
The API uses integer US cents. The dashboard rounds to dollars and CSV retains cents.

### Development and checks

- For API development, use Python 3.12 in a virtual environment. From `api`, run
  `pip install -r requirements.txt pytest httpx`, then `python -m pytest`.
  Run `python -m uvicorn main:app --reload` for a standalone SQLite demo.
- For frontend development, use Node 24. From `web`, run `npm ci` and
  `npm run dev` with the API on port 8000. Stop the corresponding Docker
  services first to free the ports.
- With the app running, run `npx playwright install chromium` and `npm test`
  from `web` for desktop and mobile browser checks. GitHub Actions builds the
  Compose stack and runs API and browser tests.

### Optional Groq key

If the repository root has no `.env.local`, copy `.env.example` to `.env.local`.
Set `GROQ_API_KEY` there. Keep the real key out of the example file and the browser.
Git ignores `.env.local`. Docker Compose 2.24 or newer loads it for the API only.
After editing it, run `docker compose up -d --build --force-recreate api` or restart
the standalone API. Leave the key blank to run offline.

## Roadmap

1. Financial dashboard, sample ledger and local infrastructure
2. Database, analytics and reporting agents
3. Streaming speech and interruptions
4. PDF reports and approved email delivery
5. Persistent conversation memory
6. Access controls, audit logs and evaluations
7. Deployment and release

