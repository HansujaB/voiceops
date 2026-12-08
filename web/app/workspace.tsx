import { useEffect, useState, ReactNode } from "react";
import { AudioLines, ArrowRight, FileText, Mail, Trash2 } from "lucide-react";
export type User = {
  name: string;
  org: string;
  role: string;
  delivery: boolean;
  prefs: { remember: boolean; months: number; speak: boolean };
};
export type Saved = {
  id: string;
  created: number;
  question: string;
  answer: string;
  period: string;
  facts: string[];
  warning?: string;
};
export async function api(
  path: string,
  body?: unknown,
  method = body ? "POST" : "GET",
) {
  const r = await fetch("/api/" + path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
  });
  const data = await r.json();
  if (!r.ok)
    throw Error(
      typeof data.detail === "string"
        ? data.detail
        : "Check the fields and try again.",
    );
  return data;
}
export function SignIn({ enter }: { enter: (u: User) => void }) {
  const [register, mode] = useState(false),
    [error, fail] = useState(""),
    [busy, wait] = useState(false);
  async function login(path: string, body: unknown) {
    wait(true);
    try {
      enter(await api(path, body));
    } catch (e) {
      fail(String(e));
    } finally {
      wait(false);
    }
  }
  return (
    <main className="welcome">
      <section>
        <strong>
          <AudioLines /> VoiceOps
        </strong>
        <h1>{register ? "Create a workspace" : "Your finance workspace"}</h1>
        <p>
          Ask by voice, check the figures and review reports before sharing.
        </p>
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            login(
              register ? "register" : "login",
              Object.fromEntries(new FormData(e.currentTarget)),
            );
          }}
        >
          <label>
            Username
            <input
              name="name"
              autoComplete="username"
              required
              pattern="[A-Za-z0-9_.\-]{3,48}"
              placeholder="At least 3 characters"
            />
          </label>
          <label>
            Password
            <input
              name="password"
              type="password"
              autoComplete={register ? "new-password" : "current-password"}
              required
              minLength={10}
              placeholder="At least 10 characters"
            />
          </label>
          <button disabled={busy} className="primary">
            {register ? "Create workspace" : "Sign in"} <ArrowRight size={16} />
          </button>
        </form>
        <button className="reset" onClick={() => mode(!register)}>
          {register ? "Back to sign in" : "Create a new workspace"}
        </button>
        <hr />
        <button
          className="control"
          disabled={busy}
          onClick={() => login("demo", {})}
        >
          Explore demo
        </button>
        <p>
          Private sample data. Demo access lasts one day. Email delivery is
          disabled.
        </p>
        {error && <p role="alert">{error}</p>}
      </section>
    </main>
  );
}
export function Modal({
  title,
  children,
  close,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
}) {
  return (
    <dialog
      aria-label={title}
      ref={(el) => {
        if (el && !el.open) el.showModal();
      }}
      onCancel={close}
    >
      <div className="row">
        <h2>{title}</h2>
        <button aria-label="Close" onClick={close}>
          Close
        </button>
      </div>
      {children}
    </dialog>
  );
}
type Draft = {
  id: string;
  recipient: string;
  subject: string;
  body: string;
  fingerprint: string;
};
export function Reports({
  id,
  user,
  period,
}: {
  id: string;
  user: User;
  period: string;
}) {
  const [open, toggle] = useState(false),
    [draft, save] = useState<Draft | null>(null),
    [error, fail] = useState(""),
    [busy, wait] = useState(false),
    [status, done] = useState("");
  async function perform(task: () => Promise<void>) {
    wait(true);
    fail("");
    try {
      await task();
    } catch (e) {
      fail(String(e));
    } finally {
      wait(false);
    }
  }
  function decide(decision: string) {
    perform(async () => {
      const r = await api("drafts/" + draft!.id + "/decision", {
        decision,
        fingerprint: draft!.fingerprint,
      });
      done(r.status);
    });
  }
  return (
    <>
      <div className="tools">
        <a href={"/api/reports/" + id} target="_blank" rel="noreferrer">
          <FileText size={16} />
          Open PDF
        </a>
        {["admin", "demo"].includes(user.role) && (
          <button onClick={() => toggle(true)}>
            <Mail size={16} />
            Prepare email
          </button>
        )}
      </div>
      {open && (
        <Modal
          title={draft ? "Review delivery" : "Prepare email"}
          close={() => {
            if (!busy) toggle(false);
          }}
        >
          {status ? (
            <>
              <p role="status">
                {status === "sent"
                  ? "Gmail accepted the message."
                  : status === "rejected"
                    ? "Rejected. No email was sent."
                    : "Delivery unconfirmed. Check Gmail before preparing another message."}
              </p>
              <button
                className="control"
                onClick={() => {
                  save(null);
                  done("");
                }}
              >
                New draft
              </button>
            </>
          ) : draft ? (
            <>
              <p>
                Check the exact recipient, message and attachment before
                approving.
              </p>
              <div className="envelope">
                <small>To</small>
                <p>{draft.recipient}</p>
                <small>Subject</small>
                <h2>{draft.subject}</h2>
                <p>{draft.body}</p>
                <a
                  href={"/api/drafts/" + draft.id + "/attachment"}
                  target="_blank"
                  rel="noreferrer"
                >
                  <FileText size={16} />
                  VoiceOps-report.pdf
                </a>
              </div>
              {!user.delivery && (
                <p className="notice">
                  Preview only. Gmail delivery is disabled for this workspace.
                </p>
              )}
              <div className="tools">
                <button disabled={busy} onClick={() => decide("reject")}>
                  Reject
                </button>
                <button
                  className="primary"
                  disabled={busy || !user.delivery}
                  onClick={() => decide("approve")}
                >
                  Approve and send
                </button>
              </div>
            </>
          ) : (
            <form
              className="stack"
              onSubmit={(e) => {
                e.preventDefault();
                const body = Object.fromEntries(new FormData(e.currentTarget));
                perform(async () =>
                  save(await api("reports/" + id + "/draft", body)),
                );
              }}
            >
              <label>
                Recipient
                <input
                  type="email"
                  name="recipient"
                  required
                  placeholder="finance@example.com"
                />
              </label>
              <label>
                Subject
                <input
                  name="subject"
                  required
                  maxLength={130}
                  defaultValue={"Financial review · " + period}
                />
              </label>
              <label>
                Message
                <textarea
                  name="body"
                  required
                  maxLength={3000}
                  defaultValue={
                    "Attached is the financial review for " +
                    period +
                    ", including the ledger evidence."
                  }
                />
              </label>
              <button disabled={busy}>Review email</button>
            </form>
          )}
          {error && <p role="alert">{error}</p>}
        </Modal>
      )}
    </>
  );
}
export function History({ resume }: { resume: (s: Saved) => void }) {
  const [rows, set] = useState<Saved[]>([]),
    [error, fail] = useState(""),
    [search, filter] = useState("");
  useEffect(() => {
    api("history")
      .then(set)
      .catch((e) => fail(String(e)));
  }, []);
  return (
    <section>
      <h1>Saved analyses</h1>
      <p>Open a result to continue from its topics and dates.</p>
      <input
        className="search"
        placeholder="Search questions, dates or findings"
        value={search}
        onChange={(e) => filter(e.target.value)}
      />
      {rows
        .filter((r) =>
          [r.question, r.period, r.answer]
            .join(" ")
            .toLowerCase()
            .includes(search.toLowerCase()),
        )
        .map((r) => (
          <div className="entry" key={r.id}>
            <button onClick={() => resume(r)}>
              <b>{r.question}</b>
              <p>
                {r.period} · {new Date(r.created).toLocaleString()}
              </p>
            </button>
            <button
              aria-label="Delete analysis"
              onClick={async () => {
                if (confirm("Delete this analysis and its email drafts?"))
                  try {
                    await api("history/" + r.id, undefined, "DELETE");
                    set(rows.filter((x) => x.id !== r.id));
                  } catch (e) {
                    fail(String(e));
                  }
              }}
            >
              <Trash2 size={17} />
            </button>
          </div>
        ))}
      {!rows.length && <p>No saved analyses yet.</p>}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
type Entry = {
  id: string;
  created: number;
  name: string;
  action: string;
  detail: string;
  elapsed: number;
  tokens: number;
};
export function Activity({ user }: { user: User }) {
  const [rows, set] = useState<Entry[]>([]),
    [error, fail] = useState("");
  useEffect(() => {
    api("activity")
      .then(set)
      .catch((e) => fail(String(e)));
  }, []);
  const runs = rows.filter((r) => r.action.startsWith("Analysis")),
    tokens = runs.reduce((s, r) => s + r.tokens, 0);
  return (
    <section>
      <h1>Activity</h1>
      <p>
        Latest 100 events ·{" "}
        {user.role === "admin" ? "Workspace" : "Your account"}
      </p>
      <div className="metrics">
        {[
          ["Analyses", runs.length],
          [
            "Mean response",
            runs.length
              ? (
                  runs.reduce((s, r) => s + r.elapsed, 0) /
                  runs.length /
                  1000
                ).toFixed(1) + " s"
              : "—",
          ],
          ["Model tokens", tokens.toLocaleString()],
          ["Free plan estimate", "$0"],
        ].map(([k, v]) => (
          <div key={k}>
            <span>{k}</span>
            <strong>{v}</strong>
          </div>
        ))}
      </div>
      <small>
        Assumes Groq Free. Token counts cover returned chat usage. Check Groq
        for quotas and actual billing.
      </small>
      {error && <p role="alert">{error}</p>}
      {rows.map((r) => (
        <div className="entry" key={r.id}>
          <div>
            <b>{r.action}</b>
            <p>
              {r.name} · {new Date(r.created).toLocaleString()}
            </p>
          </div>
          <small>
            {r.detail}{" "}
            {r.elapsed
              ? " · " +
                (r.elapsed / 1000).toFixed(1) +
                " s · " +
                r.tokens +
                " tokens"
              : ""}
          </small>
        </div>
      ))}
    </section>
  );
}
export function Settings({
  user,
  update,
  logout,
}: {
  user: User;
  update: (u: User) => void;
  logout: () => void;
}) {
  const [msg, set] = useState("");
  return (
    <section>
      <h1>Workspace settings</h1>
      <p>
        {user.role === "demo" ? "Demo" : user.name} · {user.role}
      </p>
      <form
        className="stack"
        onSubmit={async (e) => {
          e.preventDefault();
          const d = new FormData(e.currentTarget);
          try {
            update(
              await api("preferences", {
                remember: d.has("remember"),
                speak: d.has("speak"),
                months: Number(d.get("months")),
              }),
            );
            set("Preferences saved.");
          } catch (e) {
            set(String(e));
          }
        }}
      >
        <label>
          Default period
          <select name="months" defaultValue={user.prefs.months}>
            {[1, 3, 6, 12].map((n) => (
              <option key={n} value={n}>
                {n} month{n === 1 ? "" : "s"}
              </option>
            ))}
          </select>
        </label>
        <label className="check">
          <input
            type="checkbox"
            name="remember"
            defaultChecked={user.prefs.remember}
          />
          Save analyses for follow-ups and PDF reports
        </label>
        <small>
          Turning this off leaves existing history available for inspection and
          deletion.
        </small>
        <label className="check">
          <input
            type="checkbox"
            name="speak"
            defaultChecked={user.prefs.speak}
          />
          Read voice answers aloud
        </label>
        <button>Save preferences</button>
      </form>
      {user.role === "admin" && (
        <>
          <h2>Workspace access</h2>
          <p>Workspace ID · {user.org}</p>
          <p>Gmail delivery is {user.delivery ? "enabled" : "disabled"}.</p>
          <form
            className="stack"
            onSubmit={async (e) => {
              e.preventDefault();
              const f = e.currentTarget;
              try {
                await api("members", Object.fromEntries(new FormData(f)));
                f.reset();
                set("Member added.");
              } catch (e) {
                set(String(e));
              }
            }}
          >
            <label>
              New username
              <input name="name" required />
            </label>
            <label>
              Password
              <input type="password" name="password" minLength={10} required />
            </label>
            <label>
              Role
              <select name="role">
                <option>viewer</option>
                <option>analyst</option>
                <option>admin</option>
              </select>
            </label>
            <button>Add member</button>
          </form>
        </>
      )}
      <p role="status">{msg}</p>
      <hr />
      <button className="control" onClick={logout}>
        Sign out
      </button>
    </section>
  );
}
