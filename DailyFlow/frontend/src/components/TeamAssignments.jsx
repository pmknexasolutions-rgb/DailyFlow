import { useState } from "react";
import api from "../services/api";

const field = "mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900";
const primary = "rounded-xl bg-blue-800 px-4 py-2.5 font-semibold text-white disabled:opacity-50";

export function TeamAssignments({ team, project, refresh }) {
  const assigned = (team.delegated || []).filter(t=>!project || t.projectId===project.id);
  const [rows, setRows] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, fail] = useState("");
  const [notice, tell] = useState("");
  function add() {
    tell("");
    const today = new Date().toLocaleDateString("sv-SE", {timeZone:"Asia/Kolkata"});
    const previous = rows.at(-1);
    setRows([...rows, {
      projectId: previous?.projectId || project?.id || "",
      title:"", description:"", assignedTo:"", priority:"Medium",
      assignedDate:today, dueDate:previous?.dueDate || today,
    }]);
  }
  function edit(index, patch) {
    setRows(rows.map((row,i)=>i===index ? {...row,...patch} : row));
    fail("");
  }
  async function save(e) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    fail("");
    try {
      await api.post("/tasks", {teamId:team.id, assignments:rows});
      tell(rows.length === 1 ? "Task assigned." : rows.length+" tasks assigned.");
      setRows([]);
      refresh();
    } catch (e) {
      fail(e.response?.data?.error || "Could not confirm assignment. Check the tasks before retrying.");
    } finally {setBusy(false);}
  }
  return (
    <section className="min-w-0 space-y-4 rounded-2xl border border-blue-100 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-bold">Assign team work</h3>
          <p className="text-sm text-slate-600">Give each person a separate task and deadline.</p>
        </div>
        {!rows.length && <button className={primary} onClick={add}>+ Assign task</button>}
      </div>
      {notice && <p role="status" className="text-emerald-800">{notice}</p>}
      {!!rows.length && <form className="space-y-4 text-sm" onSubmit={save}>
        {rows.map((r,i)=>{
          const selected = team.projects.find(p=>p.id===r.projectId);
          const members = Object.entries(team.people).filter(([id])=>!r.projectId || selected?.assignableIds?.includes(id));
          const bind = name => ({value:r[name],onChange:e=>edit(i,{[name]:e.target.value}),className:field,required:true});
          return <fieldset key={i} disabled={busy} className="grid min-w-0 gap-3 rounded-xl bg-slate-50 p-4 sm:grid-cols-2">
            <div className="flex items-center justify-between sm:col-span-2">
              <b>Task {i+1}</b>
              {rows.length>1 && <button type="button" className="text-rose-700" onClick={()=>setRows(rows.filter((_,j)=>i!==j))}>Remove</button>}
            </div>
            <label>Project
              <select className={field} value={r.projectId} onChange={e=>edit(i,{projectId:e.target.value,assignedTo:""})}>
                <option value="">Individual task</option>
                {team.projects.map(p=><option key={p.id} value={p.id}>{p.title}</option>)}
              </select>
            </label>
            <label>Assign to
              <select {...bind("assignedTo")}>
                <option value="">Choose a member</option>
                {members.map(([id,name])=><option key={id} value={id}>{name}</option>)}
              </select>
            </label>
            <label>Task title<input {...bind("title")} maxLength={180}/></label>
            <label>Priority<select {...bind("priority")}>{["Low","Medium","High"].map(v=><option key={v}>{v}</option>)}</select></label>
            <label className="sm:col-span-2">Work description<textarea {...bind("description")} rows={2} maxLength={3000}/></label>
            <label>Start date<input type="date" {...bind("assignedDate")}/></label>
            <label>Due date<input type="date" min={r.assignedDate} {...bind("dueDate")}/></label>
          </fieldset>;
        })}
        {error && <p role="alert" className="text-red-700">{error}</p>}
        <div className="flex flex-wrap items-center gap-4">
          <button type="button" className="font-semibold text-blue-800" disabled={busy || rows.length>=50} onClick={add}>+ Add another task</button>
          <button type="button" disabled={busy} onClick={()=>{setRows([]);fail("");}}>Cancel</button>
          <button type="submit" className={primary+" ml-auto"} disabled={busy}>{busy?"Assigning…":rows.length===1?"Assign task":"Assign "+rows.length+" tasks"}</button>
        </div>
      </form>}
      {!!assigned.length && <details className="border-t border-slate-200 pt-3 text-sm">
        <summary className="cursor-pointer font-semibold">Tasks you assigned ({assigned.length})</summary>
        {assigned.map(t=><div key={t.taskId} className="mt-3 break-words">
          <b>{t.title}</b>
          <p>{team.people[t.assignedTo]} · {t.status} · Due {t.dueDate}</p>
        </div>)}
      </details>}
    </section>
  );
}
