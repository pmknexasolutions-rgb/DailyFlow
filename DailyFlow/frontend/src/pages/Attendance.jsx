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

export function Attendance() {
  const { user } = useAuth();
  const admin = user.role === "admin";
  const [day, setDay] = useState(todayIST);
  const [data, setData] = useState(null);
  const [revision, reload] = useState(0);
  const [query, search] = useState("");
  const [draft, setDraft] = useState({});
  const [busy, setBusy] = useState(false);
  const [open, expand] = useState(null);
  const [error, fail] = useState("");
  const [notice, notify] = useState("");
  const month = day.slice(0, 7);
  const today = todayIST();
  const dirty = Object.keys(draft).length;
  useEffect(() => {
    let current = true;
    setData(null);
    fail("");
    api
      .get("/attendance", { params: { month } })
      .then((r) => {
        if (current) setData(r.data);
      })
      .catch((e) => {
        if (current) fail(message(e));
      });
    return () => {
      current = false;
    };
  }, [month, revision, user.uid]);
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
      title={admin ? "Attendance" : "My attendance"}
      subtitle={
        admin
          ? "Daily register for all active accounts"
          : "Only an administrator can change your attendance"
      }
    >
      <div className="register">
        <div className="register-top">
          <div>
            <div className="flex gap-2 items-center text-xs font-semibold text-blue-100">
              <CalendarDays size={16} /> {day === today ? "Today · " : ""}India
              Standard Time
            </div>
            <h2>
              {new Date(day).toLocaleDateString("en-IN", {
                weekday: "long",
                day: "numeric",
                month: "long",
                year: "numeric",
                timeZone: "UTC",
              })}
            </h2>
          </div>
          <div className="day-tools">
            <button
              disabled={busy}
              aria-label="Previous date"
              onClick={() => pick(shift(day, -1))}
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
              disabled={busy || day >= today}
              aria-label="Next date"
              onClick={() => pick(shift(day, 1))}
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
        {data && admin && (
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
                    <div className="choices" role="group" aria-label={p.name}>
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
                    </div>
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
        {data && !admin && people[0] && (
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
