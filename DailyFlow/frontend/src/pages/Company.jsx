import { useEffect, useRef, useState, useCallback } from "react";
import { useSearchParams } from "react-router-dom";
import {
  BookOpen,
  ArrowUpRight,
  Plus,
  X,
  Search,
  Pencil,
  CalendarDays,
  RefreshCw,
  Download,
  Layers,
  Users,
  Inbox,
  Clock3,
} from "lucide-react";
import { DashboardLayout } from "../layouts/DashboardLayout";
import { useAuth } from "../context/AuthContext";
import { useAutoRefresh } from "../hooks/useAutoRefresh";
import api from "../services/api";
import "./company.css";

const categories = ["Interns", "Employees", "Clients", "Vendors"];
const pages = {
  requests: [
    "Leave & permissions",
    "Request time off or permission to step out",
    "New request",
    Inbox,
  ],
  showcase: [
    "Company projects",
    "Explore completed work, deployments and documentation",
    "Add project",
    Layers,
  ],
  directory: [
    "Directory",
    "Private contact lists for administrators",
    "Add contact",
    Users,
  ],
};
const dateText = (d) =>
  new Date(d).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  });
const today = () =>
  new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Kolkata" });
const message = (e) =>
  e.response?.data?.error || "Could not complete the action. Please try again.";
const accepted = "Submitted";
const readme = (p) =>
  "# " +
  p.title +
  "\n\n## Objective\n" +
  p.objective +
  "\n\n## Technologies used\n" +
  p.technologies +
  "\n\n## Live project\n" +
  p.url +
  "\n\n" +
  (p.readme || "");

function Panel({ title, close, children, busy }) {
  const ref = useRef(null);
  useEffect(() => {
    const d = ref.current;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog
      className="co-dialog"
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <div className="co-line">
        <h2>{title}</h2>
        <button aria-label="Close" disabled={busy} onClick={close}>
          <X size={20} />
        </button>
      </div>
      {children}
    </dialog>
  );
}

function Editor({ section, initial, busy, close, save, error }) {
  const [v, set] = useState(initial);
  const [problem, warn] = useState("");
  const [reading, read] = useState(false);
  const update = (k, value) =>
    set((old) => ({
      ...old,
      [k]: value,
      ...(k === "start" && old.end < value ? { end: value } : {}),
    }));
  const input = (
    key,
    label,
    type = "text",
    maxLength = 120,
    required = true,
    extra = {},
  ) => {
    const props = {
      value: v[key] || "",
      onChange: (e) => update(key, e.target.value),
      maxLength,
      required,
      ...extra,
    };
    return (
      <label>
        {label}
        {type === "area" ? (
          <textarea rows={4} {...props} />
        ) : (
          <input type={type} {...props} />
        )}
      </label>
    );
  };
  const choice = (k, label, items) => (
    <label>
      {label}
      <select value={v[k]} onChange={(e) => update(k, e.target.value)}>
        {items.map((s) => (
          <option key={s}>{s}</option>
        ))}
      </select>
    </label>
  );
  async function file(e) {
    const f = e.target.files[0];
    if (!f) return;
    warn("");
    read(true);
    try {
      if (!/\.(md|txt|markdown)$/i.test(f.name) || f.size > 100000)
        throw Error();
      const text = await f.text();
      if (text.includes("\0")) throw Error();
      update("readme", text);
    } catch {
      warn("Select a Markdown or text file up to 100 KB.");
    } finally {
      read(false);
      e.target.value = "";
    }
  }
  return (
    <Panel
      title={
        v.id
          ? "Edit " + (section === "directory" ? "contact" : "project")
          : pages[section][2]
      }
      close={close}
      busy={busy}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save(v);
        }}
      >
        {section === "requests" ? (
          <>
            {choice("kind", "Request type", ["Leave", "Outside permission"])}
            <div className="co-pair">
              {input(
                "start",
                v.kind === "Leave" ? "From" : "Date",
                "date",
                10,
                true,
                { min: today() },
              )}
              {v.kind === "Leave" &&
                input("end", "Through", "date", 10, true, {
                  min: v.start || today(),
                })}
            </div>
            {v.kind !== "Leave" && (
              <div className="co-pair">
                {input("out", "Departure (IST)", "time")}
                {input("back", "Return (IST)", "time")}
              </div>
            )}
            {input("reason", "Reason", "area", 1200)}
            <p>
              Your name, dates, times and reason will be shared with the
              manager.
            </p>
          </>
        ) : section === "directory" ? (
          <>
            {choice("category", "List", categories)}
            {input("name", "Full name or business name")}
            {input(
              "detail",
              ["Clients", "Vendors"].includes(v.category)
                ? "Contact person or service (optional)"
                : "Role or department (optional)",
              "text",
              160,
              false,
            )}
            {input("email", "Email (optional)", "email", 254, false)}
            {input("phone", "Phone (optional)", "tel", 30, false)}
            <p>
              This creates a directory entry only. Use People to manage sign-in
              accounts.
            </p>
          </>
        ) : (
          <>
            {input("title", "Project title", "text", 110)}
            {input("objective", "Project objective", "area", 1200)}
            {input("technologies", "Technologies used", "text", 350, true, {
              placeholder: "React, Flask, Firebase",
            })}
            {input("url", "Deployment link", "url", 2048, true, {
              placeholder: "https://…",
              pattern: "https://.+",
            })}
            <label>
              Import README (.md or .txt, up to 100 KB)
              <input
                type="file"
                accept=".md,.markdown,.txt"
                onChange={file}
                disabled={reading}
              />
            </label>
            {input(
              "readme",
              "Additional README notes (optional)",
              "area",
              100000,
              false,
            )}
            <p>
              The README automatically includes the objective, technologies and
              deployment link. Only add information suitable for all signed-in
              users.
            </p>
          </>
        )}
        {(problem || error) && <p role="alert">{problem || error}</p>}
        <button className="co-primary" disabled={busy || reading}>
          {busy
            ? "Saving…"
            : section === "requests"
              ? "Submit request"
              : "Save changes"}
        </button>
      </form>
    </Panel>
  );
}

function Project({ p, open, manager }) {
  return (
    <article className="co-card">
      <div className="co-line">
        <span className="co-symbol">
          <Layers size={21} />
        </span>
        {manager && (
          <button aria-label={"Edit " + p.title} onClick={() => open(p, true)}>
            <Pencil size={17} />
          </button>
        )}
      </div>
      <h3>{p.title}</h3>
      <p className="line-clamp-3">{p.objective}</p>
      <div className="co-tags">
        {p.technologies
          .split(",")
          .filter((t) => t.trim())
          .map((t, i) => (
            <span key={i}>{t.trim()}</span>
          ))}
      </div>
      <div className="co-links">
        <button onClick={() => open(p, false)}>
          <BookOpen size={16} /> README
        </button>
        <a href={p.url} target="_blank" rel="noopener noreferrer">
          View live <ArrowUpRight size={16} />
        </a>
      </div>
    </article>
  );
}

function Request({ r, manager, act, busy, ready }) {
  const pending = r.status === "Pending";
  const mail = pending ? r.requestMail : r.decisionMail;
  return (
    <article className="co-card">
      <div className="co-line">
        <h3>{manager ? r.name : r.kind}</h3>
        <strong className={"co-" + r.status}>{r.status}</strong>
      </div>
      {manager && (
        <p>
          {r.email} · {r.kind}
        </p>
      )}
      <div className="co-time">
        <CalendarDays size={16} />
        {dateText(r.start)}
        {r.end !== r.start ? " – " + dateText(r.end) : ""}
        {r.out && (
          <>
            <Clock3 size={16} />
            {r.out} – {r.back} IST
          </>
        )}
      </div>
      <div className="whitespace-pre-wrap">{r.reason}</div>
      <div className="co-line">
        <p>
          {pending ? "Manager" : "Decision"} email ·{" "}
          {mail === accepted ? "Submitted" : mail}
        </p>
        {manager && ready && mail !== accepted && (
          <button disabled={busy} onClick={() => act(r, "retry")}>
            Retry email
          </button>
        )}
      </div>
      {manager && pending && (
        <div className="co-links">
          <button
            className="co-primary"
            disabled={busy}
            onClick={() => act(r, "Approved")}
          >
            Approve
          </button>
          <button disabled={busy} onClick={() => act(r, "Declined")}>
            Decline
          </button>
        </div>
      )}
    </article>
  );
}

function ConnectGmail({ refresh, ready }) {
  const [copy, setCopy] = useState("");
  const [url, setUrl] = useState("");
  const [error, fail] = useState("");
  const [busy, wait] = useState(false);
  const [copied, done] = useState(false);
  async function prepare() {
    wait(true);
    fail("");
    try {
      const { data } = await api.post("/mail/setup");
      try {
        await navigator.clipboard.writeText(data.script);
        done(true);
        setCopy("");
      } catch {
        setCopy(data.script);
      }
    } catch (e) {
      fail(message(e));
    } finally {
      wait(false);
    }
  }
  async function connect(e) {
    e.preventDefault();
    wait(true);
    fail("");
    try {
      await api.post("/mail/connect", { url: url.trim() });
      setCopy("");
      setUrl("");
      await refresh();
    } catch (e) {
      fail(message(e));
    } finally {
      wait(false);
    }
  }
  return (
    <details key={String(ready)} className="co-card mail-setup">
      <summary>
        {ready ? "Gmail connected · Manage setup" : "Connect Gmail"}
      </summary>
      <p>
        Use pmknexasolutions@gmail.com. The private script sends request and
        decision emails. Keep the code private because it contains a signing
        key.
      </p>
      <ol className="list-decimal pl-5 space-y-3">
        <li>
          <button
            className="underline text-indigo-700 font-semibold"
            disabled={busy}
            onClick={prepare}
          >
            {copied ? "Script copied · Copy again" : "Copy setup script"}
          </button>
          {copy && (
            <textarea
              className="block w-full p-3 mt-2 border rounded-lg"
              aria-label="Select and copy this private script"
              readOnly
              onFocus={(e) => e.target.select()}
              value={copy}
            />
          )}
        </li>
        <li>
          Open{" "}
          <a
            className="font-semibold text-indigo-700 underline"
            href="https://script.google.com/home/projects/create"
            target="_blank"
            rel="noopener noreferrer"
          >
            Google Apps Script
          </a>{" "}
          in the manager account. Replace the starter code with the script, then
          save.
        </li>
        <li>
          Choose <b>Deploy → New deployment → Web app</b>. Set <b>Execute as</b>{" "}
          to <b>Me</b> and <b>Who has access</b> to <b>Anyone</b>. The web
          address must be reachable by DailyFlow. Only signed requests can
          trigger email.
        </li>
        <li>
          Choose <b>Deploy</b>, review Google’s permissions and authorize
          sending. Paste the web app URL below.
        </li>
      </ol>
      <form onSubmit={connect} className="flex gap-2 flex-wrap">
        <input
          className="flex-1 min-w-0 border border-slate-300 px-3 py-2 rounded-xl"
          aria-label="Google web app URL"
          type="url"
          placeholder="https://script.google.com/macros/s/…/exec"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          required
        />
        <button className="co-primary" disabled={busy}>
          {busy ? "Please wait…" : "Verify connection"}
        </button>
      </form>
      {error && <p role="alert">{error}</p>}
      <p>
        This checks the connection without sending a message. Use Retry email
        for earlier unsent notifications.
      </p>
    </details>
  );
}

export function Company({ section }) {
  const { user } = useAuth();
  const [params, changeParams] = useSearchParams();
  const selected = params.get("request");
  const [category, choose] = useState(categories[0]);
  const [filter, setFilter] = useState("");
  const [search, setSearch] = useState("");
  const [editor, edit] = useState(null);
  const [doc, display] = useState(null);
  const [busy, wait] = useState(false);
  const [notice, tell] = useState("");
  const [error, fail] = useState("");
  const directory = section === "directory",
    projects = section === "showcase",
    requests = section === "requests";
  const [title, subtitle, action, Icon] = pages[section];
  const load = useCallback(
    async () => (await api.get("/" + section)).data,
    [section],
  );
  const {
    data,
    loading,
    error: loadError,
    refresh,
  } = useAutoRefresh(load, 60000);
  const items = data?.items || [],
    manager = data?.manager;
  const allowed = directory
    ? user.role === "admin"
    : projects
      ? manager
      : !manager;
  const tabs = directory
    ? categories
    : requests
      ? ["All", "Pending", "Approved", "Declined"]
      : [];
  const match = (r, t) =>
    directory ? r.category === t : t === "All" || r.status === t;
  const visible = items
    .filter(
      (r) => !tabs.length || match(r, directory ? category : filter || "All"),
    )
    .filter((r) =>
      [
        r.name,
        r.email,
        r.phone,
        r.detail,
        r.title,
        r.technologies,
        r.kind,
        r.objective,
      ]
        .join(" ")
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
    )
    .sort((a, b) => Number(b.id === selected) - Number(a.id === selected));
  async function run(work) {
    if (busy) return;
    wait(true);
    fail("");
    tell("");
    try {
      await work();
    } catch (e) {
      fail(message(e));
    } finally {
      wait(false);
    }
  }
  function saved(res) {
    tell(
      res.data.mail && res.data.mail !== accepted
        ? "Saved in DailyFlow. Email delivery is pending."
        : res.data.mail
          ? "Saved. Email submitted."
          : "Changes saved.",
    );
  }
  function save(v) {
    run(async () => {
      const path = "/" + section;
      const res = v.id
        ? await api.put(path + "/" + v.id, v)
        : await api.post(path, v);
      edit(null);
      choose(v.category || categories[0]);
      setSearch("");
      setFilter("");
      changeParams({}, { replace: true });
      saved(res);
      await refresh();
    });
  }
  function act(r, status) {
    if (
      status !== "retry" &&
      !window.confirm(
        (status === "Approved" ? "Approve" : "Decline") +
          " this request from " +
          r.name +
          "? This decision is final.",
      )
    )
      return;
    run(async () => {
      const res = await api.post(
        "/requests/" + r.id + (status === "retry" ? "/retry" : "/decision"),
        { status },
      );
      saved(res);
      await refresh();
    });
  }
  function open(p, editing) {
    run(async () => {
      const res = await api.get("/showcase/" + p.id);
      if (editing) edit(res.data);
      else display(res.data);
    });
  }
  return (
    <DashboardLayout
      title={title}
      subtitle={
        requests && manager
          ? "Review leave and outside permission requests"
          : subtitle
      }
      action={
        data &&
        allowed && (
          <button
            className="co-primary"
            disabled={busy}
            onClick={() => {
              fail("");
              edit({ category, kind: "Leave", start: today(), end: today() });
            }}
          >
            <Plus size={17} />
            {action}
          </button>
        )
      }
    >
      <div className="company">
        {manager && requests && (
          <ConnectGmail refresh={refresh} ready={data.mailReady} />
        )}
        {data && requests && !data.mailReady && (
          <div className="co-note">
            Email is not configured. Requests and decisions are saved here.
            {manager
              ? " Connect the sending mailbox, then retry pending emails."
              : ""}
          </div>
        )}
        {data && (
          <div className="co-tools">
            <div className="co-tabs">
              {tabs.map((t) => (
                <button
                  key={t}
                  aria-pressed={t === (directory ? category : filter || "All")}
                  onClick={() => {
                    if (directory) choose(t);
                    else setFilter(t);
                    setSearch("");
                  }}
                >
                  {t} <small>{items.filter((r) => match(r, t)).length}</small>
                </button>
              ))}
            </div>
            <label>
              <Search size={16} />
              <input
                aria-label="Search"
                placeholder={
                  projects
                    ? "Search projects or technologies"
                    : "Search " + (directory ? "contacts" : "requests")
                }
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </label>
            <button title="Refresh" onClick={refresh}>
              <RefreshCw size={17} />
            </button>
          </div>
        )}
        {notice && <p role="status">{notice}</p>}
        {(loadError || (!editor && error)) && (
          <p role="alert">{error || loadError}</p>
        )}
        {loading && <p>Loading…</p>}
        {data && !visible.length && (
          <div className="co-empty">
            <Icon size={32} />
            <h3>
              {search
                ? "No matches"
                : directory
                  ? "No " + category.toLowerCase() + " yet"
                  : requests
                    ? "No requests here"
                    : "No company projects yet"}
            </h3>
            {!search && allowed && (
              <p>Use “{action}” to add the first entry.</p>
            )}
          </div>
        )}
        <div className={requests ? "co-stack" : "co-grid"}>
          {visible.map((r) =>
            projects ? (
              <Project key={r.id} p={r} manager={manager} open={open} />
            ) : directory ? (
              <article className="co-card" key={r.id}>
                <div className="co-line">
                  <span className="co-symbol">
                    {r.name.charAt(0).toUpperCase()}
                  </span>
                  <button
                    aria-label={"Edit " + r.name}
                    onClick={() => {
                      fail("");
                      edit(r);
                    }}
                  >
                    <Pencil size={16} />
                  </button>
                </div>
                <h3>{r.name}</h3>
                {r.detail && <p>{r.detail}</p>}
                <div className="co-contact">
                  {r.email && <a href={"mailto:" + r.email}>{r.email}</a>}
                  {r.phone && <a href={"tel:" + r.phone}>{r.phone}</a>}
                </div>
              </article>
            ) : (
              <div key={r.id} className={r.id === selected ? "co-focus" : ""}>
                <Request
                  r={r}
                  manager={manager}
                  act={act}
                  busy={busy}
                  ready={data.mailReady}
                />
              </div>
            ),
          )}
        </div>
        {editor && (
          <Editor
            section={section}
            initial={editor}
            error={error}
            busy={busy}
            close={() => {
              edit(null);
              fail("");
            }}
            save={save}
          />
        )}
        {doc && (
          <Panel title={doc.title} close={() => display(null)}>
            <h3>Objective</h3>
            <p className="whitespace-pre-wrap">{doc.objective}</p>
            <h3>Technologies used</h3>
            <p>{doc.technologies}</p>
            {doc.readme && (
              <>
                <h3>README</h3>
                <pre>{doc.readme}</pre>
              </>
            )}
            <div className="co-links">
              <a
                download="README.md"
                href={
                  "data:text/markdown;charset=utf-8," +
                  encodeURIComponent(readme(doc))
                }
              >
                <Download size={16} />
                README.md
              </a>
              <a href={doc.url} target="_blank" rel="noopener noreferrer">
                View live <ArrowUpRight size={16} />
              </a>
            </div>
          </Panel>
        )}
      </div>
    </DashboardLayout>
  );
}
