# VoiceOps

A multilingual voice assistant for disrupted journeys. A traveller can start in English, switch to Hindi, narrow the search to an overnight train and review a replacement without repeating the budget.

**Next.js · FastAPI · LangGraph · Groq Whisper · Silero VAD · PostgreSQL**

![VoiceOps travel desk showing a cancelled Mumbai to New Delhi flight](docs/desk.png)

The three journeys, schedules, fares and policy rules are fictional. Booking, refund and support actions update a local simulation. Speech recognition and model routing use Groq when configured. Airport weather comes from public providers. Gmail delivery requires an operator.

## Quick start

Install Docker Desktop with Compose. From the repository root, run

```sh
docker compose up --build
```

Open [localhost:3000](http://localhost:3000) and select **Open demo desk**. Typed questions work with a limited local rules engine when no model key is available. Use the same hostname throughout the session.

### Enable voice and model-assisted questions

Copy `.env.example` to `.env.local` if you do not already have one. Set `GROQ_API_KEY` with a [Groq console key](https://console.groq.com/keys), then run `docker compose up -d --force-recreate api`. The optional `GROQ_MODEL` defaults to `openai/gpt-oss-20b` on Groq. Provider quotas apply.

Select English, Hindi or Hinglish, allow microphone access and press **Speak**. Pause to finish a turn. The microphone stays open until **End mic**. Use headphones for interruption testing. Browser speech synthesis depends on installed voices. Text remains visible if playback is unavailable.

## Try an investigation

Start with the cancelled Mumbai flight. All times are IST. A **+1** arrival falls on the following day.

1. Arm **Simulate timeout** and ask “Find alternatives under ₹5,000.” The recovery exercise uses the local schedule after an injected inventory error.
2. Switch to Hindi and say “मुझे रात की ट्रेन चाहिए। सुबह नौ बजे से पहले दिल्ली पहुँचना है।” The budget carries over. Western Night Express arrives at 08:30 for ₹2,450.
3. Review the fare and confirm the simulated change. Ask “Can I get a refund?” to inspect the original fare and the cited cancellation rule.
4. Ask for destination weather. Check the provider and timestamp before using the result. Conditions alone cannot explain a cancellation.
5. Request a human handoff. Review the summary, add it to the local queue and reopen the conversation from **History**.

![Hindi follow-up retaining the original budget and filtering the timetable](docs/search.png)

Use **New trip** to try a four-hour Bengaluru delay or a missed connection in New Delhi. The missed connection requires manual review under the sample rules.

## Architecture

![Excalidraw diagram of voice capture, model routing, travel tools and persistence](docs/architecture.png)

The browser streams 16 kHz mono audio over an authenticated WebSocket. Silero detects speech boundaries. Longer utterances produce provisional Whisper transcripts. New speech cancels pending work and interrupts browser playback.

The LangGraph orchestrator consumes streamed Groq tool arguments and validates the proposed intent and constraints. Explicit topic changes can override a stale route. A provider failure switches routing to labelled local rules. Speech transcription still requires Groq.

| Component | Responsibility |
| --- | --- |
| Disruption and travel search | Read the selected journey, retain constraints and filter the fixture timetable by mode, price and arrival |
| Policy and refund | Retrieve scenario-specific clauses using keyword rules and sparse word and character matching, then attach the source |
| Weather | Query NOAA Aviation Weather and fall back to an attributed Open-Meteo estimate |
| Booking and escalation | Prepare fare reviews and case summaries for explicit confirmation |
| Quality checks | Compare returned offers with constraints, check source presence and flag unsupported requests |

The model selects tools. Server code constructs answers from their results and enforces transaction boundaries. Hindi and Hinglish use localized response templates. Some policy text, labels and operator summaries remain in English.

![Call diagnostics showing stage timings and checks](docs/diagnostics.png)

**Diagnostics** shows graph timings, the first streamed tool argument when available, recognition time and per-turn checks. Voice p50 and p95 use measured microphone turns only. They estimate the interval from the last detected speech frame to the browser playback-start event. They do not measure sound at the speaker. Small samples are descriptive. OpenTelemetry spans are created locally without an external exporter.

## Itinerary approval

![Reviewing a replacement before committing the simulated change](docs/review.png)

The server checks ownership, trip revision and the selected offer against the latest results. Refunds require a separate decision. Playback measurements are stored independently so they cannot invalidate an open review.

![Refund eligibility with the original fare and the cited cancellation rule](docs/policy.png)

![Excalidraw diagram of the reviewed itinerary and operator-assisted Gmail delivery](docs/delivery.png)

### Optional Gmail delivery

A confirmed replacement creates a fixed subject and body. **Review email** shows the recipient description and exact copy. Approval checks the SHA-256 fingerprint and queues the message for an operator. The web app has no mailbox credentials or automatic sender.

For an authorized demonstration, obtain the call ID and approved fingerprint from the signed-in `GET /api/calls` response. Run the following commands separately, replacing the uppercase arguments.

```sh
docker compose exec api python mail_operator.py claim CALL_ID APPROVED_FINGERPRINT
```

The claim prints the approved copy and prevents a second claim. The operator sends that copy once to their own connected Gmail inbox, searches the inbox for the unique subject and checks the returned message ID. If a send result is uncertain, inspect Gmail before taking further action.

```sh
docker compose exec api python mail_operator.py receipt CALL_ID VERIFIED_GMAIL_MESSAGE_ID
```

The receipt is an operator attestation. The CLI cannot independently inspect Gmail. Without an operator, approved messages remain queued.

## Access and privacy

- The local Compose stack binds the website and API to loopback. Use fictional data. The included database password and local origin settings are for development.
- Demo sessions expire after 24 hours. Expired demo workspaces are cleaned during subsequent sign-ins. Registered accounts persist in the travel database volume.
- HTTP-only session cookies scope conversations to their owner and organization. Administrators can create members through the API. Viewer accounts have read-only access to travel actions.
- Audio is processed in memory. Groq receives speech clips for recognition and trip context for routing. Weather providers receive a station or coordinates. Transcripts, decisions, timings and operator receipts persist locally.
- Keep keys in the ignored root `.env.local`. The project requires no OpenAI account, paid travel feed or mailbox password.

## Development

```sh
python -m pip install -r api/requirements.txt pytest
python -m pytest api
docker compose up -d --build
cd web
npm ci
npx playwright install chromium
npm test
```

API tests use temporary SQLite databases and disable live model calls. Playwright covers desktop and mobile review flows. GitHub Actions runs both suites. For local troubleshooting, inspect [API health](http://localhost:8000/health) and `docker compose logs api`. The voice socket expects the local website on port 3000 and the API on port 8000.

