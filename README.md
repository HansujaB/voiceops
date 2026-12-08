# VoiceOps

**Investigate a financial change by voice, inspect the ledger evidence, and review a report before sharing it.**

VoiceOps is a local finance workspace built with Next.js, FastAPI, LangGraph and PostgreSQL. It includes two years of synthetic transactions for 72 fictional customers. Groq handles speech recognition and language tasks. Python calculates every financial figure.

![VoiceOps dashboard showing six months of revenue and expenses beside the voice assistant](docs/overview.png)

[Quick start](#quick-start) · [Architecture](#architecture) · [Report approval](#report-approval) · [Access and privacy](#access-and-privacy) · [Development](#development)

## Quick start

Install Docker Desktop with Linux containers and Docker Compose 2.24 or newer. From the repository root, run

```sh
docker compose up --build -d
```

Open [VoiceOps](http://localhost:3000) and select **Explore demo** for a temporary private workspace, or **Create a new workspace** for a reusable account. The [API reference](http://localhost:8000/docs) lists the endpoints. Stop the stack with `docker compose down`. PostgreSQL retains data in a named volume.

### Enable voice and model-assisted questions

1. If `.env.local` does not exist, copy `.env.example` to `.env.local` in the repository root.
2. Put a [Groq API key](https://console.groq.com/keys) in `GROQ_API_KEY`. Keep the account on the free plan for a zero-spend setup. No OpenAI key is required.
3. Run `docker compose up -d --force-recreate api` after changing credentials.
4. In a current Chromium browser on localhost, select **Speak** and allow microphone access. Pause or select **Finish** to submit. You can also type.

Longer recordings show interim transcripts. Recording stops after 45 seconds. Voice replies use browser speech synthesis, which depends on installed voices and browser settings. Tap **Speak** to interrupt, or enable listening during playback. Headphones help prevent speaker audio from triggering an interruption.

Without a key, the dashboard, saved analyses and PDF reports still work. The assistant labels its limited local keyword fallback. [Groq quotas](https://console.groq.com/docs/rate-limits) apply to transcription and model requests.

## Try an investigation

> Why did revenue drop last month? Compare it with expenses and profit.

The sample calendar ends in November 2026. Revenue fell **$26,365.49** from October. Enterprise revenue fell **$27,992.71**, partly offset by growth in the other categories. Enterprise invoices decreased from 24 to 16. The ledger cannot establish why customers changed their spending.

![The assistant shows completed steps, comparison dates and verified findings](docs/analysis.png)

- Expand **View ledger evidence** to check amounts. The dashboard rounds to dollars. CSV exports preserve cents.
- Ask “What about the previous month?” to shift the comparison to October and September. Follow-ups inherit the saved topics and reporting window. The assistant displays its own dates independently of the dashboard filter.
- Open [History](docs/history.png) to search earlier questions and findings, resume an analysis or delete it and its drafts. **Show suggestions** starts a fresh question.
- Select **Open PDF** for the comparison chart and category table. **Prepare email** opens a separate review workflow for authorized accounts.

## Architecture

![Editable Excalidraw architecture showing the browser, API, LangGraph, Groq and PostgreSQL](docs/architecture.png)

[Open the editable architecture source](docs/architecture.excalidraw) by downloading it and dragging it into [Excalidraw](https://excalidraw.com).

1. **Browser and API.** Next.js forwards same-origin requests to FastAPI. Microphone samples become short mono WAV snapshots for Groq Whisper. The final transcript follows the same path as typed input.
2. **Planning.** LangGraph coordinates the request. A Groq-hosted model selects a typed comparison tool, topics and dates. The server validates the arguments and resolves relative follow-ups against the saved window.
3. **Database and analytics.** The server runs a fixed, workspace-filtered query in a read-only PostgreSQL transaction. Python calculates deltas, margins and invoice counts from integer cents. The model has no SQL execution interface.
4. **Reporting.** Groq selects supporting facts by index. The server assembles the answer from verified statements, streams progress as newline-delimited JSON and optionally saves a snapshot. The browser can read the result aloud.
5. **Recovery.** Transient gateway errors get one bounded retry. Missing credentials, quotas or invalid model output can trigger a local summary. Check the displayed period when using the fallback.

## Report approval

![Excalidraw diagram of the draft, human review, rejection and Gmail delivery paths](docs/delivery-flow.png)

[Editable approval diagram](docs/delivery-flow.excalidraw)

ReportLab renders a PDF from the saved analysis. Preparing an email freezes the recipient, subject, message and PDF bytes. A reviewer can inspect the exact attachment. Approval checks the workspace, role, owner and fingerprint, then atomically claims the pending draft. Repeated approval of the same draft cannot trigger another send. Rejection closes it locally.

![Review dialog with the recipient, message, PDF attachment and disabled demo delivery](docs/approval.png)

### Optional Gmail delivery

Delivery is disabled by default. The demo cannot send email. To enable it for one administrator-managed workspace, enable the Gmail API in a Google Cloud project and obtain an OAuth client and a refresh token for the sending mailbox. Request only [Gmail send access](https://developers.google.com/workspace/gmail/api/auth/scopes) and [offline authorization](https://developers.google.com/identity/protocols/oauth2/web-server).

Set these backend values in `.env.local` and recreate the API container.

| Variable | Value |
| --- | --- |
| `GMAIL_WORKSPACE_ID` | The authorized workspace ID shown in Settings |
| `GMAIL_CLIENT_ID` | Google OAuth client ID |
| `GMAIL_CLIENT_SECRET` | Matching client secret |
| `GMAIL_REFRESH_TOKEN` | Refresh token for the sending mailbox |

Only administrators in the configured workspace can approve delivery. If delivery is unconfirmed, check the sending mailbox before preparing another draft. VoiceOps never automatically retries a send.

## Access and privacy

| Role | Capabilities |
| --- | --- |
| Viewer | Inspect the workspace dashboard and export CSV |
| Analyst | Viewer access, voice and text analysis, personal history and PDFs |
| Administrator | Analyst access, member creation, workspace activity and email review |
| Demo | Isolated sample workspace with analysis, PDF and draft review. Delivery is disabled |

Each workspace starts with a separate copy of the sample ledger. Saved analyses and drafts are private to their creator. Passwords use salted scrypt hashes. Opaque sessions expire after 24 hours. Expired demo workspaces are cleared on a subsequent sign-in.

**Settings** controls the default period, spoken replies and history. Disabling history stops new snapshots and therefore disables follow-ups and PDF creation for new answers. Existing records remain available until deleted.

Audio is processed in memory and sent to Groq for transcription. Model requests can include the question, comparison parameters and aggregate evidence. Browser voice services vary by device. Approved email goes to Google. Keep real credentials in the ignored root `.env.local` and use synthetic data for demonstrations.

![Activity view showing model usage, response times and an email rejection](docs/activity.png)

**Activity** shows the latest 100 visible events, response latency and returned chat token counts. The free-plan estimate assumes zero charges. Consult the provider for actual billing and transcription quotas. Rate limits are process-local. This is a localhost application with open workspace registration and a development database password. Keep the services bound to loopback.

## Development

| Component | Implementation |
| --- | --- |
| Web | Next.js, TypeScript, Tailwind CSS, Recharts, Web Audio |
| API | FastAPI, SQLAlchemy, LangGraph, HTTPX |
| Storage | PostgreSQL in Compose, SQLite for standalone development and tests |
| Speech and planning | Groq Whisper Large v3 Turbo, Groq-hosted GPT-OSS 20B, browser speech synthesis |
| Verification | pytest, Playwright and GitHub Actions |

For a standalone API, use Python 3.12 in a virtual environment. From `api`, run

```sh
pip install -r requirements.txt pytest
python -m pytest -q
python -m uvicorn main:app --reload
```

For frontend development, use Node.js 24. From `web`, run `npm ci` and `npm run dev`. Stop matching Compose services first to free ports 8000 and 3000.

With the application running, execute the browser suite from `web`.

```sh
npm ci
npx playwright install chromium
npm test
```

The API suite checks financial fixtures, date handling, permissions, isolation, retention controls, rate limits and single-use approvals. Browser checks cover desktop and mobile layouts, recovery, report review and simulated speech interruption. CI runs without provider credentials. Local browser tests can use Groq quota when the running API has a key.

