# VoiceOps

A voice assistant for investigating business performance and acting on approved requests.

## Run Phase 1

Install Docker Desktop with Linux containers, then run from the repository root:

```sh
docker compose up --build -d
```

Open [the dashboard](http://localhost:3000) or [FastAPI docs](http://localhost:8000/docs).
Stop with `docker compose down`. PostgreSQL keeps the sample ledger in a named volume.
The services bind to localhost. This unauthenticated demo uses a fixed local database
password. Keep it local and use synthetic data only. No API key is needed.

### Try the revenue investigation

Select **Latest month**, then **What drove the revenue change?** November 2026
has eight fewer enterprise invoices than October. Compare categories and export
the monthly totals as CSV. The ledger shows the numerical contribution of each
category. It cannot establish why a customer stopped paying.

The text preview uses keyword rules and the displayed totals. It has no model,
microphone, persistent chat history or email access. Unsupported requests may
match a keyword. No external actions are performed.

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
the standalone API. Phase 1 works without a key and makes no Groq requests.

## Roadmap

1. Financial dashboard, sample ledger and local infrastructure
2. Database, analytics and reporting agents
3. Streaming speech and interruptions
4. PDF reports and approved email delivery
5. Persistent conversation memory
6. Access controls, audit logs and evaluations
7. Deployment and release

