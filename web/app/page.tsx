"use client";
import { useEffect, useRef, useState } from "react";
import {
  Activity,
  ArrowRight,
  ArrowUp,
  AudioLines,
  Check,
  Headphones,
  History,
  LogOut,
  Mic,
  Plus,
  Square,
  Volume2,
  VolumeX,
  X,
  Radio,
  Plane,
  ShieldCheck,
} from "lucide-react";
import { api, useVoice } from "./voice";
import {
  Logo,
  Ticket,
  Turn,
  Trace,
  Fare,
  MailCard,
  cities,
  clock,
  money,
} from "./workspace";
const scenarios = [
  ["cancelled", "Mumbai → New Delhi", "Cancelled flight"],
  ["delayed", "Bengaluru → Hyderabad", "Four-hour delay"],
  ["connection", "New Delhi → Jaipur", "Missed connection"],
];
const tabs = ["Travel desk", "Diagnostics", "History", "Support queue"];
export default function Page() {
  const [user, U] = useState<any>(undefined),
    [calls, C] = useState<any[]>([]),
    [id, I] = useState(""),
    [tab, T] = useState(0),
    [lang, L] = useState("en"),
    [q, Q] = useState(""),
    [error, E] = useState(""),
    [modal, M] = useState<any>(null),
    [login, G] = useState(""),
    [busy, B] = useState(false);
  const call = calls.find((x) => x.id === id),
    s = call?.state,
    scroll = useRef<HTMLDivElement>(null),
    dialog = useRef<HTMLDialogElement>(null);
  function update(v: any) {
    C((old) =>
      old.some((x) => x.id === v.id)
        ? old.map((x) => (x.id === v.id && x.version <= v.version ? v : x))
        : [v, ...old],
    );
  }
  const v = useVoice(id, lang, update);
  async function safe(fn: () => Promise<void>) {
    B(true);
    E("");
    try {
      await fn();
    } catch (e: any) {
      E(e.message);
    } finally {
      B(false);
    }
  }
  async function open(scenario: string) {
    const x = await api("calls", { scenario });
    update(x);
    I(x.id);
    M(null);
    T(0);
  }
  async function init(u: any) {
    U(u);
    const rows = await api("calls");
    C(rows);
    if (rows.length) I(rows[0].id);
    else if (u.role !== "viewer") await open("cancelled");
  }
  useEffect(() => {
    api("me")
      .then((u) => safe(() => init(u)))
      .catch(() => U(null));
  }, []);
  useEffect(() => {
    if (!["approved", "claimed"].includes(call?.mail?.status)) return;
    const timer = setInterval(
      () =>
        api("calls/" + id)
          .then(update)
          .catch(() => {}),
      1800,
    );
    return () => clearInterval(timer);
  }, [id, call?.mail?.status]);
  useEffect(() => {
    const el = scroll.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [call?.turns.length, call?.events.length, v.partial, tab, id]);
  useEffect(() => {
    if (modal) dialog.current?.showModal();
    else dialog.current?.close();
  }, [modal]);
  function ask(text: string) {
    if (!v.ready || !text.trim()) return;
    Q("");
    v.ask(text.trim());
  }
  function review(kind: string, a?: any) {
    M({
      kind,
      a,
        brief: call.turns.at(-1)?.brief,
      version: call.version,
      code: a?.code || (kind === "approve" ? call.mail.fingerprint : ""),
    });
  }
  function act(kind: string, data: any = { version: call.version }) {
    safe(async () => {
      update(await api("calls/" + id + "/action", { ...data, kind }));
      M(null);
    });
  }
  if (user === undefined) return <main>Opening VoiceOps…</main>;
  if (!user)
    return (
      <main className="welcome">
        <div>
          <Logo />
          <small>TRAVEL SUPPORT / VOICE AI</small>
          <h1>
            When plans change,
            <br />
            keep the trip moving.
          </h1>
          <p>
            Talk through a disrupted journey in English, Hindi or Hinglish.
            Compare routes, check the rules and approve the next step.
          </p>
          <button
            className="primary"
            disabled={busy}
            onClick={() => safe(async () => init(await api("demo", {})))}
          >
            Open demo desk <ArrowRight />
          </button>{" "}
          <button onClick={() => G(login ? "" : "login")}>Account</button>
          {login && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const body = Object.fromEntries(new FormData(e.currentTarget));
                safe(async () => init(await api(login, body)));
              }}
            >
              <input name="name" required placeholder="Username" />
              <input
                name="password"
                required
                type="password"
                minLength={10}
                placeholder="Password · 10+ characters"
              />
              <button>{login === "login" ? "Sign in" : "Register"}</button>
              <button
                type="button"
                onClick={() => G(login === "login" ? "register" : "login")}
              >
                {login === "login" ? "Create account" : "Use existing account"}
              </button>
            </form>
          )}
          <p className="sub">
            Fictional tickets and fares · Live weather when available
          </p>
          {error}
        </div>
      </main>
    );
  return (
    <div className="shell">
      <aside>
        <Logo />
        <small>WORKSPACE</small>
        <nav>
          {tabs.map((x, i) => {
            const Icon = [Headphones, Activity, History, Radio][i];
            return (
              <button
                key={i}
                aria-current={tab === i ? "page" : undefined}
                onClick={() => T(i)}
              >
                <Icon />
                {x}
              </button>
            );
          })}
        </nav>
        <div className="bottom">
          <small>SESSION / {user.role.toUpperCase()}</small>
          <button
            onClick={() =>
              safe(async () => {
                await api("logout", {});
                I("");
                C([]);
                U(null);
                T(0);
              })
            }
          >
            <LogOut /> Sign out
          </button>
        </div>
      </aside>
      <main>
        <header>
          <div>
            <small>VOICEOPS &nbsp; / &nbsp; TRAVEL SUPPORT</small>
            <h1>{tabs[tab]}</h1>
          </div>
          <button onClick={() => M({ kind: "new" })}>
            <Plus /> New trip
          </button>
        </header>
        {(error || v.error) && <p role="alert">{error || v.error}</p>}
        {tab >= 2 ? (
          <div className="list">
            {calls
              .filter((x) => tab === 2 || x.state.escalated)
              .map((x) => (
                <section key={x.id}>
                  <small>
                    {new Date(x.created).toLocaleString()} · {x.turns.length}{" "}
                    turns
                  </small>
                  <h3>
                    {cities[x.state.origin]} → {cities[x.state.destination]} ·{" "}
                    {x.state.status}
                  </h3>
                  {tab === 3 && <p className="evidence">{x.state.escalated}</p>}
                  <button
                    onClick={() => {
                      I(x.id);
                      T(0);
                    }}
                  >
                    Open conversation <ArrowRight />
                  </button>
                </section>
              ))}
            {tab === 3 && !calls.some((x) => x.state.escalated) && (
              <section>
                Ask for a specialist and approve a summary to queue a case here.
              </section>
            )}
          </div>
        ) : !call ? (
          <p>Open a trip to begin.</p>
        ) : tab === 1 ? (
          <div className="list">
            <Trace call={call} />
          </div>
        ) : (
          <div className="grid">
            <div className="context">
              <Ticket s={s} />
              <section>
                <small>TRIP CONTEXT</small>
                <h3>{s.reason}</h3>
                {[
                  ["Budget", s.budget != null ? money(s.budget) : "Open"],
                  [
                    "Arrive by",
                    s.deadline != null
                      ? clock(s.deadline) + " IST"
                      : "Flexible",
                  ],
                  ["Transport", s.mode + (s.overnight ? " · overnight" : "")],
                  ["Refund", s.refund ? "Recorded" : "Unchanged"],
                ].map(([k, val]) => (
                  <div className="pair" key={k}>
                    {k}
                    <b>{val}</b>
                  </div>
                ))}
                <button className="link" onClick={() => act("reset")}>
                  Clear filters
                </button>
              </section>
              {s.booking && (
                <section>
                  <small>SIMULATED REPLACEMENT</small>
                  <Fare a={s.booking} />
                  <MailCard m={call.mail} approve={() => review("approve")} />
                </section>
              )}
              <section>
                <small>RECOVERY TEST</small>
                <p className="sub">Inject a timeout on the next fare search.</p>
                <button
                  aria-pressed={s.fail_next}
                  onClick={() => act("failure")}
                >
                  {s.fail_next ? "Timeout armed · Undo" : "Simulate timeout"}
                </button>
              </section>
              <p className="sub">
                Simulated inventory, policies and transactions. All times IST.
                +1 means the following day.
              </p>
            </div>
            <section className="console">
              <div className="toolbar">
                <b>
                  <i className={v.ready ? "dot" : "off"} />{" "}
                  {v.ready ? "Voice assistant" : "Connecting…"}
                </b>
                <div>
                  <select
                    aria-label="Language"
                    value={lang}
                    onChange={(e) => L(e.target.value)}
                  >
                    <option value="en">English</option>
                    <option value="hi">हिन्दी</option>
                    <option value="mix">Hinglish</option>
                  </select>{" "}
                  <button
                    title={v.sound ? "Mute replies" : "Enable spoken replies"}
                    onClick={v.mute}
                  >
                    {v.sound ? <Volume2 /> : <VolumeX />}
                  </button>
                </div>
              </div>
              <div className="conversation" ref={scroll} aria-live="polite">
                {!call.turns.length && (
                  <div className="intro">
                    <div className="orb">
                      <AudioLines />
                    </div>
                    <small>TRIP RECOVERY</small>
                    <h2>Let’s get you to {cities[s.destination]}.</h2>
                    <p>
                      Your flight is marked “{s.status}”. Tell me when you need
                      to arrive and what you’d like to spend.
                    </p>
                    <button
                      onClick={() => ask("Find alternatives under 5000 rupees")}
                    >
                      Find options under ₹5,000 <ArrowRight />
                    </button>
                    <button onClick={() => ask("Can I get a refund?")}>
                      Check refund eligibility <ArrowRight />
                    </button>
                  </div>
                )}
                {call.turns.map((r: any, i: number) => (
                  <div key={r.id}>
                    <Turn
                      r={r}
                      last={i === call.turns.length - 1}
                      s={s}
                      review={review}
                      play={v.play}
                    />
                    {call.events
                      .filter((e: any) => e.after === i + 1)
                      .map((e: any) => (
                        <p className="green" key={e.at}>
                          <Check /> {e.label}
                        </p>
                      ))}
                  </div>
                ))}
                {v.partial && <div className="question">{v.partial}</div>}
              </div>
              <footer>
                {!!call.turns.length && (
                  <div className="suggest">
                    {[
                      "Overnight trains",
                      "Refund rules",
                      "Destination weather",
                      "Human handoff",
                    ].map((x) => (
                      <button key={x} onClick={() => ask(x)}>
                        {x}
                      </button>
                    ))}
                  </div>
                )}
                <div className="controls">
                  <button
                    className="primary"
                    disabled={!v.ready}
                    onClick={v.toggle}
                  >
                    {v.listening ? <Square /> : <Mic />}
                    {v.listening ? "End mic" : "Speak"}
                  </button>
                  <div className="wave" aria-hidden>
                    {Array.from({ length: 39 }, (_, i) => (
                      <i
                        key={i}
                        style={{
                          height:
                            3 +
                            (v.listening ? 38 * v.level : 13) *
                              Math.abs(Math.cos(i * 1.8) * Math.sin(i * 0.26)),
                          background: v.listening ? "#e45428" : undefined,
                        }}
                      />
                    ))}
                  </div>
                  <span>
                    {v.stage ||
                      (v.talking
                        ? "Speaking"
                        : v.listening
                          ? "Listening"
                          : "Ready")}
                  </span>
                  {(v.talking || v.stage) && (
                    <button onClick={v.stop}>Stop</button>
                  )}
                </div>
                <form
                  className="composer"
                  onSubmit={(e) => {
                    e.preventDefault();
                    ask(q);
                  }}
                >
                  <input
                    placeholder="Ask about this journey…"
                    aria-label="Travel question"
                    value={q}
                    maxLength={1200}
                    onChange={(e) => Q(e.target.value)}
                  />
                  <button aria-label="Send" disabled={!q.trim() || !v.ready}>
                    <ArrowUp />
                  </button>
                </form>
                <div className="fine">
                  Mic stays on until ended. Speak to interrupt. Audio and
                  questions may go to Groq. Transcripts are saved.
                </div>
              </footer>
            </section>
          </div>
        )}
        <dialog ref={dialog} onCancel={() => M(null)}>
          <button className="close" aria-label="Close" onClick={() => M(null)}>
            <X />
          </button>
          {modal &&
            (modal.kind === "new" ? (
              <>
                <small>SIMULATED JOURNEYS</small>
                <h2>Choose a disruption</h2>
                {scenarios.map(([key, title, detail]) => (
                  <button
                    className="scenario"
                    key={key}
                    disabled={busy}
                    onClick={() => safe(() => open(key))}
                  >
                    {title}
                    <span>{detail}</span>
                  </button>
                ))}
              </>
            ) : (
              call && (
                <>
                  <small>
                    REVIEW /{" "}
                    {modal.kind === "approve"
                      ? "EXTERNAL HANDOFF"
                      : "SIMULATION"}
                  </small>
                  <h2>
                    {
                      {
                        book: "Switch your journey?",
                        refund: "Record a refund?",
                        queue: "Queue this case?",
                        approve: "Approve itinerary email?",
                      }[modal.kind as string]
                    }
                  </h2>
                  {modal.a && <Fare a={modal.a} />}
                  {modal.kind === "refund" && (
                    <p>
                      {s.service} · {money(s.paid)} · Original fare
                    </p>
                  )}
                  {modal.kind === "queue" && (
                    <div className="evidence">{modal.brief}</div>
                  )}
                  {modal.kind === "approve" ? (
                    <>
                      <p>To {call.mail.target}</p>
                      <b>{call.mail.subject}</b>
                      <p className="evidence">{call.mail.body}</p>
                      <p>
                        An operator must send this exact copy through connected
                        Gmail and verify receipt. Approval alone queues it.
                      </p>
                    </>
                  ) : (
                    <p>
                      This updates the local simulation only. No carrier,
                      payment or external support team is contacted.
                    </p>
                  )}
                  {error && <p role="alert">{error}</p>}
                  <button onClick={() => M(null)}>Cancel</button>{" "}
                  {modal.version !== call.version && (
                    <p role="alert">The trip changed. Close this preview and review the latest details.</p>
                  )}
                  <button
                    className="primary"
                    disabled={busy || modal.version !== call.version}
                    onClick={() => act(modal.kind, modal)}
                  >
                    {modal.kind === "approve"
                      ? "Approve for delivery"
                      : "Confirm simulation"}
                  </button>
                </>
              )
            ))}
        </dialog>
      </main>
    </div>
  );
}
