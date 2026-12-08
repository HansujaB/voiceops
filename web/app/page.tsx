"use client";
import { Button } from "@/components/ui/button";
import { useEffect, useState } from "react";
import {
  AudioLines,
  ArrowUpRight,
  ArrowDownRight,
  CalendarDays,
  ArrowUp,
  Download,
  ChevronRight,
} from "lucide-react";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
} from "recharts";

const metrics = ["revenue", "expenses", "profit"] as const;
type Totals = Record<(typeof metrics)[number], number>;
type Data = {
  current: Totals;
  previous: Totals;
  series: (Totals & { month: string })[];
  breakdown: { name: string; current: number; previous: number }[];
};
const money = (v: number) =>
  (v / 100).toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  });
const month = (s: string) =>
  new Date(s + "-01T12:00:00").toLocaleString("en-US", {
    month: "short",
    year: "numeric",
  });
const questions = [
  "How did revenue change?",
  "What drove the revenue change?",
  "What was our profit margin?",
  "Where did we spend the most?",
];
const sales = ["Enterprise", "Growth", "Starter"];
function answer(q: string, d: Data) {
  const { current: c, previous: p, breakdown: b } = d;
  if (/margin/.test(q.toLowerCase()))
    return (
      "Profit margin was " +
      ((100 * c.profit) / c.revenue).toFixed(1) +
      "%, with " +
      money(c.profit) +
      " profit."
    );
  if (/spend|expense|cost/i.test(q)) {
    const top = b
      .filter((x) => !sales.includes(x.name))
      .sort((a, b) => b.current - a.current)[0];
    return (
      "Expenses totaled " +
      money(c.expenses) +
      ". " +
      top.name +
      " was the largest category at " +
      money(top.current) +
      "."
    );
  }
  if (/profit/i.test(q))
    return (
      "Profit was " +
      money(c.profit) +
      ", compared with " +
      money(p.profit) +
      " in the preceding period."
    );
  if (/revenue|sales|income/i.test(q)) {
    const top = b
      .filter((x) => sales.includes(x.name))
      .sort(
        (a, b) =>
          Math.abs(b.current - b.previous) - Math.abs(a.current - a.previous),
      )[0];
    return (
      "Revenue " +
      (c.revenue >= p.revenue ? "rose" : "fell") +
      " by " +
      money(Math.abs(c.revenue - p.revenue)) +
      " compared with the preceding period. " +
      top.name +
      " had the largest movement, from " +
      money(top.previous) +
      " to " +
      money(top.current) +
      "."
    );
  }
  return "This preview can look up revenue, expenses, profit and margin for the selected period. Try a suggested question.";
}
function Assistant({ data }: { data: Data }) {
  const [input, set] = useState(""),
    [question, ask] = useState("");
  return (
    <aside>
      <div className="row">
        <h2>Ask VoiceOps</h2>
        <small>Text preview</small>
      </div>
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
      <div aria-live="polite">
        {question ? (
          <>
            <b>{question}</b>
            <p>{answer(question, data)}</p>
            <Button className="reset" onClick={() => ask("")}>
              Show suggestions
            </Button>
          </>
        ) : (
          <>
            <b>Explore your numbers</b>
            <p>
              Ask about revenue, spending or profit for the selected period.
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
          if (input.trim()) {
            ask(input.trim());
            set("");
          }
        }}
      >
        <input
          aria-label="Ask VoiceOps"
          placeholder="Ask about your finances…"
          value={input}
          onChange={(e) => set(e.target.value)}
        />
        <Button aria-label="Ask" disabled={!input.trim()}>
          <ArrowUp size={19} />
        </Button>
      </form>
      <footer>Rule-based answers · Voice coming in Phase 3</footer>
    </aside>
  );
}
export default function Page() {
  const [months, set] = useState(6),
    [data, save] = useState<Data | null>(null),
    [error, fail] = useState(false),
    [retry, reload] = useState(0);
  useEffect(() => {
    let live = true;
    fail(false);
    save(null);
    fetch("/api/overview?months=" + months)
      .then((r) => {
        if (!r.ok) throw Error();
        return r.json();
      })
      .then((d) => {
        if (live) save(d);
      })
      .catch(() => {
        if (live) fail(true);
      });
    return () => {
      live = false;
    };
  }, [months, retry]);
  const csv = data
    ? [
        "Month,Revenue USD,Expenses USD,Profit USD",
        ...data.series.map((s) =>
          [s.month, ...metrics.map((k) => (s[k] / 100).toFixed(2))].join(","),
        ),
      ].join("\n")
    : "";
  return (
    <>
      <header>
        <nav>
          <strong>
            <AudioLines size={29} />
            VoiceOps
          </strong>
          <span>Finance workspace</span>
          <small>Sample data</small>
        </nav>
      </header>
      <main>
        <div className="row heading">
          <div>
            <h1>Financial overview</h1>
            <p>
              {data
                ? (months > 1 ? month(data.series[0].month) + " – " : "") +
                  month(data.series.at(-1)!.month) +
                  " · USD"
                : "Sample business ledger"}
            </p>
          </div>
          <div className="actions">
            <label>
              <CalendarDays size={17} />
              <select
                aria-label="Reporting period"
                value={months}
                onChange={(e) => set(Number(e.target.value))}
              >
                {[1, 3, 6, 12].map((n) => (
                  <option key={n} value={n}>
                    {n === 1 ? "Latest month" : "Last " + n + " months"}
                  </option>
                ))}
              </select>
            </label>
            {data && (
              <a
                download="voiceops.csv"
                href={"data:text/csv;charset=utf-8," + encodeURIComponent(csv)}
              >
                <Download size={17} />
                Export CSV
              </a>
            )}
          </div>
        </div>
        {error ? (
          <section role="alert">
            Could not reach the ledger.{" "}
            <Button onClick={() => reload(retry + 1)}>Retry</Button>
          </section>
        ) : !data ? (
          <p role="status">Loading ledger…</p>
        ) : (
          <div className="gridbox">
            <article>
              <section className="metrics">
                {metrics.map((k, i) => {
                  const pct = 100 * (data.current[k] / data.previous[k] - 1);
                  return (
                    <div key={k}>
                      <span>{["Revenue", "Expenses", "Net profit"][i]}</span>
                      <strong>{money(data.current[k])}</strong>
                      <em className={pct >= 0 !== (i === 1) ? "good" : "bad"}>
                        {pct >= 0 ? (
                          <ArrowUpRight size={14} />
                        ) : (
                          <ArrowDownRight size={14} />
                        )}
                        {Math.abs(pct).toFixed(1)}%
                      </em>{" "}
                      <small>vs prior period</small>
                    </div>
                  );
                })}
              </section>
              <section>
                <div className="row chartTitle">
                  <h2>Revenue and expenses</h2>
                  <div className="legend">
                    Revenue <span>Expenses</span>
                  </div>
                </div>
                <ResponsiveContainer width="100%" height={268}>
                  <AreaChart
                    data={data.series}
                    margin={{ top: 20, right: 22, left: 0, bottom: 0 }}
                  >
                    <defs>
                      <linearGradient id="fill" x1="0" y1="0" x2="0" y2="1">
                        <stop stopColor="#ff692e" stopOpacity=".22" />
                        <stop offset="1" stopColor="#ff692e" stopOpacity="0" />
                      </linearGradient>
                    </defs>
                    <CartesianGrid vertical={false} strokeDasharray="4 5" />
                    <XAxis
                      dataKey="month"
                      tickFormatter={(s) => month(s).slice(0, 3)}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      tickFormatter={(v) => "$" + v / 100000 + "k"}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      labelFormatter={(v) => month(String(v))}
                      formatter={(v) => money(Number(v))}
                    />
                    {(["revenue", "expenses"] as const).map((k, i) => (
                      <Area
                        key={k}
                        name={i ? "Expenses" : "Revenue"}
                        dataKey={k}
                        stroke={i ? "#40586a" : "#ee5b23"}
                        strokeWidth={3}
                        fill={i ? "none" : "url(#fill)"}
                        dot={{ r: 3, fill: "white" }}
                        isAnimationActive={false}
                      />
                    ))}
                  </AreaChart>
                </ResponsiveContainer>
              </section>
              <section>
                <h2>Category breakdown</h2>
                <table>
                  <thead>
                    <tr>
                      <th>Category</th>
                      <th>Current</th>
                      <th>Prior period</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.breakdown.map((x) => (
                      <tr key={x.name}>
                        <td>
                          {x.name}
                          <small>
                            {" "}
                            · {sales.includes(x.name) ? "Sales" : "Expense"}
                          </small>
                        </td>
                        <td>{money(x.current)}</td>
                        <td>{money(x.previous)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
            </article>
            <Assistant key={months} data={data} />
          </div>
        )}
      </main>
    </>
  );
}

