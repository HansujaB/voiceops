import {
  Activity,
  ArrowRight,
  Check,
  Plane,
  TrainFront,
  Bus,
  Mail,
  ShieldCheck,
  CloudSun,
  Volume2,
  Headphones,
  AudioLines,
} from "lucide-react";
export const money = (x: number) => "₹" + x.toLocaleString("en-IN");
export const clock = (x: number) =>
  String(Math.floor(x / 60) % 24).padStart(2, "0") +
  ":" +
  String(x % 60).padStart(2, "0") +
  (x >= 1440 ? " +1" : "");
export const cities: Record<string, string> = {
  BOM: "Mumbai",
  DEL: "New Delhi",
  BLR: "Bengaluru",
  HYD: "Hyderabad",
  JAI: "Jaipur",
};
export function Logo() {
  return (
    <strong className="brand">
      <i>
        <AudioLines />
      </i>
      VoiceOps
    </strong>
  );
}
export function Ticket({ s }: any) {
  return (
    <div className="ticket">
      <div className="row">
        <small>ORIGINAL FLIGHT</small>
        <b className="alert">{s.status}</b>
      </div>
      <div className="route">
        <div>
          <strong>{s.origin}</strong>
          {cities[s.origin]}
        </div>
        <span>
          <Plane />
        </span>
        <div>
          <strong>{s.destination}</strong>
          {cities[s.destination]}
        </div>
      </div>
      <div className="stub">
        <b>{s.service}</b>
        <span>
          {s.depart} – {s.arrive} IST
        </span>
      </div>
      <div className="row">
        <span>
          {new Date(s.date + "T12:00").toLocaleDateString("en-GB", {
            day: "numeric",
            month: "short",
            year: "numeric",
          })}
        </span>
        {money(s.paid)}
      </div>
    </div>
  );
}
export function Fare({ a, choose }: any) {
  const Icon = a.mode === "train" ? TrainFront : a.mode === "bus" ? Bus : Plane;
  return (
    <div className="fare">
      <Icon />
      <div>
        <b>{a.name}</b>
        <div className="sub">
          {clock(a.depart)} → {clock(a.arrive)} IST
        </div>
      </div>
      <strong>{money(a.price)}</strong>
      {choose && <button onClick={() => choose(a)}>Review</button>}
    </div>
  );
}
export function MailCard({ m, approve }: any) {
  return (
    <div className="evidence">
      <b>
        <Mail /> Itinerary email
      </b>
      <p>{m.target}</p>
      {m.status === "draft" ? (
        <button onClick={approve}>Review email</button>
      ) : m.status === "verified" ? (
        <>
          <b className="green">
            <Check /> Inbox receipt verified
          </b>
          <p>
            Operator checked Gmail · {new Date(m.verified).toLocaleString()}
          </p>
          <code>Message {m.message}</code>
        </>
      ) : (
        <p>
          Approved · Awaiting operator{" "}
          {m.status === "claimed" ? "receipt" : "delivery"}
        </p>
      )}
    </div>
  );
}
export function Turn({ r, last, s, review, play }: any) {
  return (
    <article>
      <div className="question">{r.question}</div>
      <div className="speaker">
        <AudioLines /> {r.agent}{" "}
        <span>
          · {r.provider} · {r.input}
        </span>
        <button title="Replay answer" onClick={() => play(r)}>
          <Volume2 />
        </button>
      </div>
      <p>{r.answer}</p>
      {r.fallback && <small>Local routing · {r.fallback}</small>}
      {r.retry && <p className="amber">{r.retry}</p>}
      {r.offers?.map((a: any) => (
        <Fare
          key={a.code}
          a={a}
          choose={last && !s.booking ? (a: any) => review("book", a) : null}
        />
      ))}
      {r.citation && (
        <div className="evidence">
          <ShieldCheck /> {r.citation.id} · {r.citation.title}
          <div className="sub">{r.citation.source}</div>
        </div>
      )}
      {r.weather && (
        <div className="evidence">
          <CloudSun />{" "}
          <a href={r.weather.url} target="_blank" rel="noreferrer">
            {r.weather.source}
          </a>{" "}
          · {r.weather.station}
          <div className="sub">
            Observation or model time · {r.weather.time}
          </div>
        </div>
      )}
      {last && r.eligible && !s.refund && (
        <button onClick={() => review("refund")}>
          Review refund · {money(r.eligible)}
        </button>
      )}
      {r.brief && (
        <div className="evidence">
          <Headphones /> {r.brief}
          {last && !s.escalated && (
            <p>
              <button onClick={() => review("queue")}>Review handoff</button>
            </p>
          )}
        </div>
      )}
    </article>
  );
}
export function Trace({ call }: any) {
  const turns = call.turns,
    values = turns
      .filter((r: any) => r.input === "voice" && r.audio_ms != null)
      .map((r: any) => r.audio_ms)
      .sort((a: number, b: number) => a - b);
  const percentile = (p: number) =>
    values.length ? values[Math.ceil(values.length * p) - 1] + " ms" : "—";
  return (
    <>
      <h2>Call diagnostics</h2>
      <div className="stats">
        {[
          ["Turns", turns.length],
          ["Interruptions", call.state.interrupted],
          ["Voice p50", percentile(0.5)],
          ["Voice p95", percentile(0.95)],
        ].map(([k, v]) => (
          <div key={k}>
            <small>{k}</small>
            <h2>{v}</h2>
          </div>
        ))}
      </div>
      <p className="sub">
        Voice latency estimates the interval from the last detected speech frame
        to browser playback start ({values.length} measured turns). Unavailable
        playback is excluded.
      </p>
      {[...turns].reverse().map((r: any) => (
        <section key={r.id}>
          <small>
            {r.provider} / {r.input} / {r.language}
          </small>
          <h3>{r.question}</h3>
          {r.stt_ms != null && <p>Whisper · {r.stt_ms} ms</p>}
          {r.trace.map((v: any) => (
            <div className="bar" key={v.name}>
              {v.name}
              <div>
                <i
                  style={{
                    width:
                      Math.max(1, (100 * v.ms) / Math.max(1, r.total_ms)) + "%",
                  }}
                />
              </div>
              {v.ms} ms
            </div>
          ))}
          <p>
            Graph {r.total_ms} ms{" "}
            {r.first_argument_ms != null &&
              " · First tool argument " + r.first_argument_ms + " ms"}{" "}
            {r.audio_ms != null && " · Playback " + r.audio_ms + " ms"}
          </p>
          {r.retry && <p className="amber">{r.retry}</p>}
          {Object.entries(r.checks).map(([k, v]) => (
            <span className="chip" key={k}>
              {v ? "✓" : "Review ·"} {k}
            </span>
          ))}
          <details>
            <summary>Routing decision</summary>
            <pre>{JSON.stringify(r.plan, null, 2)}</pre>
          </details>
        </section>
      ))}
    </>
  );
}
