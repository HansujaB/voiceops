"use client";
import { Button } from "@/components/ui/button";
import Assistant from "./assistant";
import {
  api,
  SignIn,
  Settings,
  Activity,
  History,
  User,
  Saved,
} from "./workspace";
const sales = ["Enterprise", "Growth", "Starter"];
import { useEffect, useState } from "react";
import {
  AudioLines,
  ArrowUpRight,
  ArrowDownRight,
  CalendarDays,
  Download,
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
  comparison: string[];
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
export default function Page() {
  const [user, login] = useState<User | null | undefined>(undefined),
    [tab, go] = useState("Overview"),
    [saved, resume] = useState<Saved | null>(null);
  useEffect(() => {
    api("me")
      .then(login)
      .catch(() => login(null));
  }, []);
  if (user === undefined) return <main>Opening workspace…</main>;
  if (!user) return <SignIn enter={login} />;
  return (
    <>
      <header>
        <nav>
          <strong>
            <AudioLines size={29} />
            VoiceOps
          </strong>
          {["Overview", "History", "Activity", "Settings"].map((t) => (
            <button
              key={t}
              aria-current={tab === t ? "page" : undefined}
              onClick={() => {
                resume(null);
                go(t);
              }}
            >
              {t}
            </button>
          ))}
          <small>Sample data · {user.role}</small>
        </nav>
      </header>
      {tab === "Overview" ? (
        <Dashboard user={user} saved={saved} />
      ) : (
        <main className="subpage">
          {tab === "History" ? (
            <History
              resume={(s) => {
                resume(s);
                go("Overview");
              }}
            />
          ) : tab === "Activity" ? (
            <Activity user={user} />
          ) : (
            <Settings
              user={user}
              update={login}
              logout={async () => {
                await api("logout", {});
                location.reload();
              }}
            />
          )}
        </main>
      )}
    </>
  );
}
function Dashboard({ user, saved }: { user: User; saved: Saved | null }) {
  const [months, set] = useState(user.prefs.months),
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
                    data={
                      months === 1
                        ? [
                            { month: data.comparison[0], ...data.previous },
                            ...data.series,
                          ]
                        : data.series
                    }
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
            {user.role === "viewer" ? (
              <aside>
                <h2>Viewer access</h2>
                <p>
                  You can explore the ledger and export totals. Ask your
                  workspace administrator for analyst access to use the
                  assistant.
                </p>
              </aside>
            ) : (
              <Assistant
                key={months}
                months={months}
                user={user}
                saved={saved}
              />
            )}
          </div>
        )}
      </main>
    </>
  );
}
