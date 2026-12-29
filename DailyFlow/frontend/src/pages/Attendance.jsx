import { useState, useEffect } from "react";
import {
  CalendarDays,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Search,
  RotateCw,
} from "lucide-react";
import { DashboardLayout } from "../layouts/DashboardLayout";
import { useAuth } from "../context/AuthContext";
import api from "../services/api";
import "./attendance.css";

const statuses = ["Present", "Absent", "Half day", "On leave", "Unmarked"];
const todayIST = () =>
  new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Kolkata" });
const shift = (day, n) => {
  const d = new Date(day);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const tone = (status) => "mark-" + statuses.indexOf(status);
const message = (e) =>
  e.response?.data?.error || "Could not connect. Try again.";

function History({ month, days, person, selected, pick }) {
  const [year, m] = month.split("-").map(Number);
  const count = new Date(Date.UTC(year, m, 0)).getUTCDate();
  const start = (new Date(month + "-01").getUTCDay() + 6) % 7;
  const dates = Array.from(
    { length: count },
    (_, i) => month + "-" + String(i + 1).padStart(2, "0"),
  );
  const value = (d) => days[d]?.marks[person.uid] || "Unmarked";
  return (
    <div className="history">
      <h3>
        {new Date(month + "-01").toLocaleDateString("en-IN", {
          month: "long",
          year: "numeric",
          timeZone: "UTC",
        })}
      </h3>
      <div className="flex flex-wrap gap-2 my-4">
        {statuses.slice(0, 4).map((s) => (
          <span className={tone(s)} key={s}>
            {s} · {dates.filter((d) => value(d) === s).length}
          </span>
        ))}
      </div>
      <div className="month-grid">
        {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((w) => (
          <b key={w}>{w}</b>
        ))}
        {dates.map((d, i) => (
          <button
            key={d}
            disabled={d > todayIST()}
            style={i === 0 ? { gridColumnStart: start + 1 } : undefined}
            className={tone(value(d))}
            onClick={() => pick(d)}
            aria-current={selected === d ? "date" : undefined}
            aria-label={d + " " + value(d)}
            title={value(d)}
          >
            {i + 1}
          </button>
        ))}
      </div>
    </div>
  );
}

function Overview({ people, days, dates, admin }) {
  const [filter, setFilter] = useState("");
  const rows = people.map((p) => {
    const counts = statuses.map(() => 0);
    dates.forEach((d) => {
      const s = days[d]?.marks[p.uid] || "Unmarked";
      counts[statuses.indexOf(s)]++;
    });
    return { ...p, counts };
  });
  const totals = statuses.map((_, i) =>
    rows.reduce((sum, p) => sum + p.counts[i], 0),
  );
  const total = dates.length * rows.length;
  const matches = rows.filter((p) =>
    (p.name + " " + p.email)
      .toLowerCase()
      .includes(filter.trim().toLowerCase()),
  );
  return (
    <>
      <div className="register-stats">
        {statuses.map((s, i) => (
          <div key={s}>
            <i className={tone(s)} />
            {s}
            <strong>{totals[i]}</strong>
          </div>
        ))}
      </div>
      <section className="register-list report-register">
        <div className="register-actions">
          <div>
            <h3>{admin ? "Attendance by person" : "My attendance summary"}</h3>
            <p className="text-xs text-slate-600 mt-1">
              {total - totals[4]} of {total} entries marked · {dates.length}{" "}
              calendar days
            </p>
          </div>
          {admin && (
            <label>
              <Search size={16} />
              <input
                type="search"
                aria-label="Search attendance"
                placeholder="Search people"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
              />
            </label>
          )}
        </div>
        <div className="report-strip" aria-hidden="true">
          {totals.map((n, i) => (
            <span key={i} className={"mark-" + i} style={{ flex: n }} />
          ))}
        </div>
        <div className="report-line report-head">
          <b>Person</b>
          {statuses.map((s) => (
            <b key={s}>{s}</b>
          ))}
        </div>
        {matches.map((p) => (
          <div className="report-line" key={p.uid}>
            <div className="min-w-0">
              <strong>{p.name}</strong>
              <small className="block truncate">{p.email}</small>
            </div>
            {p.counts.map((n, i) => (
              <div key={i}>
                <small>{statuses[i]}</small>
                <span className={"mark-" + i}>{n}</span>
              </div>
            ))}
          </div>
        ))}
        {!matches.length && <p className="p-5">No matching people.</p>}
        <p className="p-5 text-xs text-slate-600">
          Counts include calendar days through today in India. Unmarked days
          include any weekends or holidays without an entry.
        </p>
      </section>
    </>
  );
}

export function Attendance() {
  const { user } = useAuth();
  const admin = user.role === "admin";
  const [day, setDay] = useState(todayIST);
  const [data, setData] = useState(null);
  const register = admin || Boolean(data?.teamName);
  const [revision, reload] = useState(0);
  const [query, search] = useState("");
  const [draft, setDraft] = useState({});
  const [busy, setBusy] = useState(false);
  const [open, expand] = useState(null);
  const [error, fail] = useState("");
  const [notice, notify] = useState("");
  const month = day.slice(0, 7);
  const today = todayIST();
  const [view, setView] = useState("Daily");
  const weekly = view === "Weekly";
  const monthly = view === "Monthly";
  const start = weekly
    ? shift(day, -((new Date(day).getUTCDay() + 6) % 7))
    : monthly
      ? month + "-01"
      : day;
  const end = weekly
    ? shift(start, 6)
    : monthly
      ? shift(shift(start, 32).slice(0, 7) + "-01", -1)
      : day;
  const dates = [];
  for (let d = start; d <= end && d <= today; d = shift(d, 1)) dates.push(d);
  const firstMonth = start.slice(0, 7);
  const lastMonth = dates.at(-1)?.slice(0, 7) || month;
  const previous = monthly
    ? shift(start, -1).slice(0, 7) + "-01"
    : shift(start, weekly ? -7 : -1);
  const next = shift(end, 1);
  const label = (d, options) =>
    new Date(d).toLocaleDateString("en-IN", { timeZone: "UTC", ...options });
  const dirty = Object.keys(draft).length;
  useEffect(() => {
    let current = true;
    setData(null);
    fail("");
    const months = [...new Set([firstMonth, lastMonth])];
    Promise.all(
      months.map((month) => api.get("/attendance", { params: { month } })),
    )
      .then((results) => {
        if (current)
          setData({
            teamName: results[0].data.teamName,
            people: results[0].data.people,
            days: Object.assign({}, ...results.map((r) => r.data.days)),
          });
      })
      .catch((e) => {
        if (current) fail(message(e));
      });
    return () => {
      current = false;
    };
  }, [firstMonth, lastMonth, revision, user.uid]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  const record = data?.days[day] || { version: 0, marks: {} };
  const marks = { ...record.marks, ...draft };
  const days = { ...data?.days, [day]: { marks } };
  const people = data?.people || [];
  const visible = people.filter((p) =>
    (p.name + " " + p.email).toLowerCase().includes(query.trim().toLowerCase()),
  );
  const status = (p) => marks[p.uid] || "Unmarked";
  function pick(next, refresh = false) {
    if (
      busy ||
      !next ||
      next > today ||
      next < "1900-01-01" ||
      (!refresh && day === next)
    )
      return;
    if (dirty && !window.confirm("Discard your unsaved changes?")) return;
    setDraft({});
    setDay(next);
    notify("");
    if (refresh || !data) reload((n) => n + 1);
  }
  function change(uid, s) {
    const next = { ...draft, [uid]: s };
    if ((record.marks[uid] || "Unmarked") === s) delete next[uid];
    setDraft(next);
    notify("");
  }
  async function save() {
    setBusy(true);
    fail("");
    notify("");
    try {
      const res = await api.put("/attendance/" + day, {
        version: record.version,
        changes: draft,
      });
      setData({ ...data, days: { ...data.days, [day]: res.data } });
      setDraft({});
      notify("Attendance saved");
    } catch (e) {
      fail(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <DashboardLayout
      title={register ? "Attendance" : "My attendance"}
      subtitle={
        admin
          ? "Daily register for all active accounts"
          : data?.teamName
            ? data.teamName + " · Mark your teammates’ attendance. An admin marks yours."
            : "Your team lead or an admin can update attendance"
      }
    >
      <div className="register">
        <div className="report-tabs" role="group" aria-label="Attendance view">
          {["Daily", "Weekly", "Monthly"].map((mode) => (
            <button
              key={mode}
              disabled={busy}
              aria-pressed={view === mode}
              onClick={() => {
                if (
                  mode === view ||
                  (dirty &&
                    !window.confirm("Discard unsaved attendance changes?"))
                )
                  return;
                setDraft({});
                notify("");
                fail("");
                setView(mode);
                if (!data) reload((n) => n + 1);
              }}
            >
              {mode}
            </button>
          ))}
        </div>
        <div className="register-top">
          <div>
            <div className="flex gap-2 items-center text-xs font-semibold text-blue-100">
              <CalendarDays size={16} /> {day === today ? "Today · " : ""}India
              Standard Time
            </div>
            <h2>
              {weekly
                ? label(start, {
                    day: "numeric",
                    month: "short",
                    year: "numeric",
                  }) +
                  " – " +
                  label(end, {
                    day: "numeric",
                    month: "short",
                    year: "numeric",
                  })
                : monthly
                  ? label(day, { month: "long", year: "numeric" })
                  : label(day, {
                      weekday: "long",
                      day: "numeric",
                      month: "long",
                      year: "numeric",
                    })}
            </h2>
          </div>
          <div className="day-tools">
            <button
              disabled={busy}
              aria-label={"Previous " + view + " period"}
              onClick={() => pick(previous)}
            >
              <ChevronLeft size={18} />
            </button>
            <input
              type="date"
              aria-label="Attendance date"
              disabled={busy}
              min="1900-01-01"
              max={today}
              value={day}
              onChange={(e) => pick(e.target.value)}
            />
            <button
              disabled={busy || next > today}
              aria-label={"Next " + view + " period"}
              onClick={() => pick(next)}
            >
              <ChevronRight size={18} />
            </button>
            <button
              disabled={busy}
              aria-label="Reload attendance"
              onClick={() => pick(day, true)}
            >
              <RotateCw size={16} />
            </button>
          </div>
        </div>
        {error && (
          <p role="alert" className="p-3 my-3 text-rose-800 bg-rose-50">
            {error}{" "}
            <button
              className="underline"
              disabled={busy}
              onClick={() => pick(day, true)}
            >
              Reload
            </button>
          </p>
        )}
        {!data && !error && <p className="p-6">Loading attendance…</p>}
        {data && view !== "Daily" && (
          <Overview people={people} dates={dates} days={days} admin={register} />
        )}
        {data && view === "Daily" && register && (
          <>
            <div className="register-stats">
              {statuses.map((s) => (
                <div key={s}>
                  <i className={tone(s)} />
                  {s}
                  <strong>
                    {people.filter((p) => status(p) === s).length}
                  </strong>
                </div>
              ))}
            </div>
            <section className="register-list">
              <div className="register-actions">
                <h3>
                  People <small>{visible.length}</small>
                </h3>
                <label>
                  <Search size={16} />
                  <input
                    type="search"
                    value={query}
                    placeholder="Search name or email"
                    aria-label="Search people"
                    onChange={(e) => search(e.target.value)}
                  />
                </label>
              </div>
              {!visible.length && <p className="p-5">No matching accounts.</p>}
              {visible.map((p) => (
                <div className="person" key={p.uid}>
                  <div className="person-row">
                    <button
                      className="person-name"
                      aria-expanded={open === p.uid}
                      onClick={() => expand(open === p.uid ? null : p.uid)}
                    >
                      <span>
                        {(p.name || p.email || "?")
                          .trim()
                          .split(/\s+/)
                          .slice(0, 2)
                          .map((n) => n[0])
                          .join("")
                          .toUpperCase()}
                      </span>
                      <div className="min-w-0">
                        <b className="block truncate">{p.name}</b>
                        <small className="block truncate">{p.email}</small>
                      </div>
                      <ChevronDown size={16} className="shrink-0" />
                    </button>
                    {record.approved?.includes(p.uid) || !p.editable ? (
                      <span className={tone(status(p))}>
                        {record.approved?.includes(p.uid) ? "On leave · Approved" : status(p)}
                      </span>
                    ) : <div className="choices" role="group" aria-label={p.name}>
                      {statuses.map((s) => (
                        <button
                          disabled={busy}
                          key={s}
                          className={s === status(p) ? tone(s) : ""}
                          aria-pressed={s === status(p)}
                          onClick={() => change(p.uid, s)}
                        >
                          {s}
                        </button>
                      ))}
                    </div>}
                  </div>
                  {open === p.uid && (
                    <History
                      month={month}
                      days={days}
                      person={p}
                      selected={day}
                      pick={pick}
                    />
                  )}
                </div>
              ))}
              <div className="register-save">
                <span role="status">
                  {dirty
                    ? dirty + " unsaved"
                    : notice || "Select a name for monthly history"}
                </span>
                <button disabled={busy || !dirty} onClick={save}>
                  <Check size={16} />
                  {busy ? "Saving…" : "Save changes"}
                </button>
              </div>
            </section>
          </>
        )}
        {data && view === "Daily" && !register && people[0] && (
          <section className="register-list mt-5">
            <div className="register-actions">
              <h3>{people[0].name}</h3>
              <span className={tone(status(people[0]))}>
                {status(people[0])}
              </span>
            </div>
            <History
              month={month}
              days={days}
              person={people[0]}
              selected={day}
              pick={pick}
            />
          </section>
        )}
      </div>
    </DashboardLayout>
  );
}
