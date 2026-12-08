import { useEffect, useRef, useState } from "react";
import { ArrowUp, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Voice } from "./voice";

type Result = {
  step?: string;
  answer?: string;
  error?: string;
  period?: string;
  facts?: string[];
  warning?: string;
  unsupported?: boolean;
};
const questions = [
  "How did revenue change?",
  "What drove the revenue change?",
  "What was our profit margin?",
  "Where did we spend the most?",
];
export default function Assistant({ months }: { months: number }) {
  const [input, set] = useState(""),
    [question, show] = useState(""),
    [steps, track] = useState<string[]>([]),
    [result, finish] = useState<Result | null>(null);
  const active = useRef<AbortController | null>(null);
  const [spoken, say] = useState(false),
    [elapsed, time] = useState(0);
  function interrupt() {
    active.current?.abort();
    show("");
    finish(null);
    track([]);
  }
  useEffect(() => () => active.current?.abort(), []);
  const busy = !!question && !result;
  async function ask(q: string, voice = false) {
    if (!q.trim()) return;
    active.current?.abort();
    say(voice);
    const started = performance.now();
    const controller = new AbortController();
    active.current = controller;
    show(q);
    set("");
    track([]);
    finish(null);
    try {
      const response = await fetch("/api/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: q, months }),
        signal: controller.signal,
      });
      if (!response.ok || !response.body) throw Error();
      const reader = response.body
        .pipeThrough(new TextDecoderStream())
        .getReader();
      let buffer = "";
      while (true) {
        const { value, done } = await reader.read();
        buffer += value || "";
        const lines = buffer.split("\n");
        buffer = lines.pop() || "";
        for (const line of lines) {
          const item: Result = JSON.parse(line);
          if (controller.signal.aborted) return;
          if (item.step) track((prev) => [...prev, item.step!]);
          if (item.answer || item.error) {
            time((performance.now() - started) / 1000);
            finish(item);
            return;
          }
        }
        if (done) throw Error();
      }
    } catch {
      if (!controller.signal.aborted)
        finish({ error: "Could not complete the request. Please try again." });
    }
  }
  return (
    <aside>
      <div className="row">
        <h2>Ask VoiceOps</h2>
        <small>{result?.warning ? "Local summary" : "Finance agents"}</small>
      </div>
      {!question && (
        <div className="wave" aria-hidden>
          {Array.from({ length: 85 }, (_, i) => {
            const x = (i - 42) / 42;
            return (
              <i
                key={i}
                style={{
                  height: Math.round(
                    4 +
                      92 *
                        Math.exp(-4 * x * x) *
                        (0.24 + 0.76 * Math.sin(i * 0.18) ** 2) *
                        (0.6 + 0.4 * Math.sin(i * 7) ** 2),
                  ),
                }}
              />
            );
          })}
        </div>
      )}
      <Voice
        submit={(q) => ask(q, true)}
        interrupt={interrupt}
        answer={result?.answer}
        automatic={spoken}
      />
      {busy && <Button onClick={interrupt}>Stop analysis</Button>}
      <div aria-live="polite" className="conversation">
        {question ? (
          <>
            <b>{question}</b>
            <ol aria-label="Agent activity">
              {steps.map((s, i) => (
                <li key={s}>
                  {i < steps.length - 1 || result?.answer
                    ? "✓"
                    : busy
                      ? "…"
                      : "–"}{" "}
                  {s}
                </li>
              ))}
            </ol>
            {result?.warning && <p className="notice">{result.warning}</p>}
            {result?.period && (
              <small>
                Sample ledger · {result.period} · USD · {elapsed.toFixed(1)} s
              </small>
            )}
            {result?.error && <p role="alert">{result.error}</p>}
            {result?.answer && (
              <>
                <p className="report">{result.answer}</p>
                {result.unsupported && (
                  <p>
                    Only supported financial comparisons are shown. No external
                    action was taken.
                  </p>
                )}
                <details>
                  <summary>View ledger evidence</summary>
                  {result.facts?.map((f) => (
                    <p key={f}>{f}</p>
                  ))}
                </details>
              </>
            )}
            {!busy && (
              <Button
                className="reset"
                onClick={() => {
                  show("");
                  finish(null);
                }}
              >
                Show suggestions
              </Button>
            )}
          </>
        ) : (
          <>
            <b>Explore your numbers</b>
            <p>
              Compare revenue, expenses and profit. Ask about the selected
              period or specify a month.
            </p>
            {questions.map((q) => (
              <Button className="suggest" key={q} onClick={() => ask(q)}>
                {q}
                <ChevronRight size={15} />
              </Button>
            ))}
          </>
        )}
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          ask(input.trim());
        }}
      >
        <input
          aria-label="Ask VoiceOps"
          maxLength={800}
          placeholder="Ask about your finances…"
          value={input}
          onChange={(e) => set(e.target.value)}
        />
        <Button aria-label="Ask" disabled={busy || !input.trim()}>
          <ArrowUp size={19} />
        </Button>
      </form>
      <footer>
        Read-only · Questions and summaries may go to Groq. Each question starts
        fresh.
      </footer>
    </aside>
  );
}
