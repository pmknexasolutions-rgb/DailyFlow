import { TeamAssignments } from "../components/TeamAssignments";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
} from "recharts";
import { Trash2, Megaphone, HardHat, Layers, Compass, Boxes, Users, ArrowUpRight } from "lucide-react";
import { useState } from "react";
import { Link, useParams, useNavigate } from "react-router-dom";
import { DashboardLayout } from "../layouts/DashboardLayout";
import { ProgressBar } from "../components/ProgressBar";
import { AssignTaskModal } from "../components/AssignTaskModal";
import { useAutoRefresh } from "../hooks/useAutoRefresh";
import { useAuth } from "../context/AuthContext";
import { isAdminRole } from "../components/ProtectedRoute";
import api from "../services/api";

const load = async () => (await api.get("/teams")).data;
const panel =
  "rounded-2xl bg-white border border-slate-200 shadow-xs p-5 space-y-4 min-w-0";
const button =
  "rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold px-4 py-2 disabled:opacity-50";
const link = "text-indigo-700 hover:underline text-sm font-semibold";
const input =
  "mt-1 block w-full border border-slate-300 rounded-xl p-2.5 bg-white font-normal text-sm";
const row = "flex items-center flex-wrap gap-3 justify-between";
const formats = ".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.jpg,.png,.zip";
const message = (e) => e.response?.data?.error || e.message;
function Counts({ item }) {
  return (
    <div className="space-y-2">
      <ProgressBar value={item.progress} />
      <div className="flex flex-wrap gap-3 text-xs text-slate-500">
        {Object.entries(item.counts).map(([key, n]) => (
          <span key={key}>
            {key} <b>{n}</b>
          </span>
        ))}
      </div>
    </div>
  );
}
function TeamIcon({id}) {
  const Icon = {marketing:Megaphone,civil:HardHat,anvek:Layers,rahul:Compass,harikrishna:Boxes}[id] || Users;
  return <div className="flex items-center justify-between"><span className="team-icon"><Icon size={21}/></span><ArrowUpRight className="text-slate-400" size={18}/></div>
}
function Cards({ teams }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {teams.map((t) => (
        <Link
          className={panel + " team-card hover:border-indigo-400"}
          key={t.id}
          to={"/teams/" + t.id}
        >
          <TeamIcon id={t.id}/>
          <div>
            <h3 className="font-bold text-slate-900">{t.name}</h3>
            <p className="text-sm mt-1 text-slate-500">
              {Object.keys(t.people).length} active · {t.projects.length}{" "}
              projects
            </p>
          </div>
          <Counts item={t} />
          <p className="text-xs text-slate-600">
            Lead · {t.people[t.leaderId] || "Unassigned"}
          </p>
        </Link>
      ))}
    </div>
  );
}
export function TeamOverview() {
  const { user } = useAuth();
  const { data, error } = useAutoRefresh(load, 15000);
  if (error) return <p role="alert">{error}</p>;
  if (!data) return <p>Loading teams…</p>;
  const projects = data.teams.flatMap((t) => t.projects);
  const admin = isAdminRole(user.role);
  if (!admin && !data.teams.length) return null;
  return (
    <section className="mb-6 space-y-3">
      <div className={row}>
        <h2 className="font-bold">{admin ? "Team performance" : "My team"}</h2>
        <Link to="/teams" className={link}>
          {admin ? "Manage teams" : "Team dashboard"} →
        </Link>
      </div>
      {admin && (
        <div className="flex gap-4 flex-wrap text-sm text-slate-600">
          <span>{data.teams.length} teams</span>
          <span>
            {data.users.filter((u) => u.role === "member").length} active
            members
          </span>
          <span>{projects.length} projects</span>
          <span>
            {projects.length
              ? Math.round(
                  projects.reduce((a, p) => a + p.progress, 0) /
                    projects.length,
                )
              : 0}
            % average project progress
          </span>
        </div>
      )}
      <Cards teams={data.teams} />
      {!admin && data.teams.map(t => {
        const total = t.projects.reduce((n,p)=>n+(p.documents?.length || 0),0)
        return total > 0 ? <Link key={t.id} to={"/teams/"+t.id} className={link+" block"}>Browse all team files ({total}) →</Link> : null
      })}
      {admin && (
        <details className={panel}>
          <summary className="cursor-pointer font-semibold">
            Compare team progress
          </summary>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart layout="vertical" data={data.teams}>
                <XAxis type="number" domain={[0, 100]} unit="%" />
                <YAxis
                  type="category"
                  width={112}
                  dataKey="name"
                  tick={{ fontSize: 11 }}
                />
                <Tooltip formatter={(v) => v + "%"} />
                <Bar
                  dataKey="progress"
                  name="Progress"
                  fill="#0757b3"
                  radius={[0, 5, 5, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </details>
      )}
      {!admin &&
        projects
          .filter((p) => p.allowed)
          .map((p) => (
            <Link
              key={p.id}
              to={"/teams/" + p.teamId + "/" + p.id}
              className={panel + " block " + link}
            >
              {p.title} · Due {p.endDate} · {p.documents.length} files · My
              progress {p.scores[user.uid]}%
            </Link>
          ))}
    </section>
  );
}
function People({ item, team }) {
  return (
    <div className="grid sm:grid-cols-2 gap-4">
      {Object.entries(team.people).map(([id, name]) => (
        <div key={id} className="bg-slate-50 p-3 rounded-xl">
          <div className={row}>
            <strong className="text-sm mb-2">{name}</strong>
            {team.leaderId === id && (
              <span className="text-xs text-indigo-700">Team leader</span>
            )}
          </div>
          <ProgressBar value={item.scores[id] || 0} />
        </div>
      ))}
    </div>
  );
}
async function upload(pid, file, did) {
  if (
    !file ||
    file.size > 5242880 ||
    !file.size ||
    !formats.split(",").some((x) => file.name.toLowerCase().endsWith(x))
  )
    throw Error("Choose a supported file, up to 5 MiB.");
  const body = new FormData();
  body.append("file", file);
  await api({
    method: did ? "put" : "post",
    url: "/projects/" + pid + "/documents" + (did ? "/" + did : ""),
    data: body,
    headers: { "Content-Type": "multipart/form-data" },
  });
}
function Editor({ edit, data, close, save, busy }) {
  const project = edit.kind === "project";
  const [draft, set] = useState(edit.value);
  const [files, pick] = useState([]);
  const change = (patch) => set({ ...draft, ...patch });
  const team = data.teams.find((t) => t.id === draft.teamId);
  const candidates = data.users.filter((u) =>
    project
      ? team?.people[u.uid]
      : !data.teams.some(
          (t) => t.id !== draft.id && t.memberIds.includes(u.uid),
        ),
  );
  const field = (key, title, type = "text") => (
    <label className="block text-sm font-medium">
      {title}
      <input
        required
        className={input}
        type={type}
        value={draft[key] || ""}
        onChange={(e) => change({ [key]: e.target.value })}
      />
    </label>
  );
  return (
    <div className="fixed inset-0 z-50 bg-slate-900/40 flex justify-center items-center p-3">
      <form
        role="dialog"
        aria-label="Assignment editor"
        className={panel + " w-full max-w-xl max-h-[92vh] overflow-y-auto"}
        onSubmit={(e) => {
          e.preventDefault();
          save(draft, files);
        }}
      >
        <div className={row}>
          <h2 className="font-bold">
            {draft.id ? "Edit" : "New"} {project ? "project" : "team"}
          </h2>
          <button type="button" disabled={busy} onClick={close}>
            Cancel
          </button>
        </div>
        {project ? (
          <>
            <p>{team.name}</p>
            {field("title", "Project title")}
            <label className="block text-sm">
              Description
              <textarea
                className={input}
                value={draft.description || ""}
                onChange={(e) => change({ description: e.target.value })}
              />
            </label>
            <div className="grid sm:grid-cols-2 gap-3">
              {field("startDate", "Start", "date")}
              {field("endDate", "End", "date")}
            </div>
            <label className="block text-sm">
              Priority
              <select
                className={input}
                value={draft.priority}
                onChange={(e) => change({ priority: e.target.value })}
              >
                {["Low", "Medium", "High"].map((a) => (
                  <option key={a}>{a}</option>
                ))}
              </select>
            </label>
          </>
        ) : (
          field("name", "Team name")
        )}
        <fieldset className="text-sm space-y-2">
          <legend className="font-semibold mb-2">Assigned accounts</legend>
          {!candidates.length && (
            <p>
              Add active users to {project ? "this team" : "Users & Members"}{" "}
              first.
            </p>
          )}
          {!project &&
            draft.pending?.map((n) => {
              const matches = candidates.filter(
                (u) =>
                  draft.suggestions?.[n]?.includes(u.uid) &&
                  !draft.memberIds.includes(u.uid),
              );
              return matches.map((u) => (
                <div
                  className="bg-indigo-50 p-2 rounded-xl break-words"
                  key={u.uid + n}
                >
                  {n} · {u.name} ({u.email}){" "}
                  <button
                    className={link}
                    type="button"
                    onClick={() =>
                      change({
                        memberIds: [...draft.memberIds, u.uid],
                        pending: draft.pending.filter((x) => x !== n),
                      })
                    }
                  >
                    Confirm match
                  </button>
                </div>
              ));
            })}
          {candidates.map((u) => (
            <label className="flex items-center gap-2 break-all" key={u.uid}>
              <input
                type="checkbox"
                checked={draft.memberIds.includes(u.uid)}
                onChange={(e) =>
                  change({
                    memberIds: e.target.checked
                      ? [...draft.memberIds, u.uid]
                      : draft.memberIds.filter((i) => i !== u.uid),
                    leaderId:
                      !e.target.checked && draft.leaderId === u.uid
                        ? ""
                        : draft.leaderId,
                  })
                }
              />
              {u.name} · {u.email}
            </label>
          ))}
          {draft.memberIds
            .filter((i) => !candidates.some((u) => u.uid === i))
            .map((i) => (
              <button
                key={i}
                type="button"
                className={link}
                onClick={() =>
                  change({
                    memberIds: draft.memberIds.filter((x) => x !== i),
                    leaderId: draft.leaderId === i ? "" : draft.leaderId,
                  })
                }
              >
                Remove inactive account {i}
              </button>
            ))}
        </fieldset>
        {!project && (
          <>
            <label className="block text-sm">
              Team leader
              <select
                className={input}
                value={draft.leaderId || ""}
                onChange={(e) => change({ leaderId: e.target.value })}
              >
                <option value="">Unassigned</option>
                {candidates
                  .filter((u) => draft.memberIds.includes(u.uid))
                  .map((u) => (
                    <option key={u.uid} value={u.uid}>
                      {u.name}
                    </option>
                  ))}
              </select>
            </label>
            {!!draft.pending?.length && (
              <div className="text-sm space-y-2">
                <p>
                  Match these names to accounts above, then clear each matched
                  name.
                </p>
                {draft.pending.map((name) => (
                  <button
                    type="button"
                    key={name}
                    className="text-indigo-700 bg-indigo-50 p-2 rounded-lg mr-2"
                    onClick={() =>
                      change({
                        pending: draft.pending.filter((n) => n !== name),
                      })
                    }
                  >
                    {name} ×
                  </button>
                ))}
              </div>
            )}
          </>
        )}
        {project && (
          <label className="block text-sm">
            Project documents · Shared with the whole team · 5 MiB each
            <input
              type="file"
              accept={formats}
              className={input}
              multiple
              onChange={(e) => pick([...e.target.files])}
            />
          </label>
        )}
        <button disabled={busy} className={button}>
          {busy ? "Saving…" : "Save " + edit.kind}
        </button>
      </form>
    </div>
  );
}
function Documents({ project, admin, run, busy }) {
  const url = "/projects/" + project.id + "/documents/";
  async function download(d, view) {
    const { data } = await api.get(url + d.id + (view ? "?view=1" : ""), {
      responseType: "blob",
    });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(data);
    if (view) {
      a.target = "_blank";
      a.rel = "noopener";
    } else a.download = d.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }
  return (
    <section className={panel}>
      <h3 className="font-bold">Project documents</h3>
      <p className="text-xs text-slate-500">Visible to all active members of this team</p>
      {admin && (
        <label className="block text-sm">
          Upload files · 5 MiB each
          <input
            className={input}
            disabled={busy}
            type="file"
            multiple
            accept={formats}
            onChange={(e) => {
              const list = [...e.target.files];
              e.target.value = "";
              run(async () => {
                for (const f of list) await upload(project.id, f);
              });
            }}
          />
        </label>
      )}
      {!project.documents.length && (
        <p className="text-sm text-slate-500">No documents yet.</p>
      )}
      {project.documents.map((d) => (
        <div className={row + " border-t border-slate-100 pt-3"} key={d.id}>
          <span className="break-all text-sm">
            {d.name} · {Math.ceil(d.size / 1024)} KB
          </span>
          <div className="flex flex-wrap gap-3">
            {/\.(pdf|jpg|png)$/i.test(d.name) && (
              <button
                className={link}
                onClick={() => run(() => download(d, true), false)}
              >
                View
              </button>
            )}
            <button
              className={link}
              onClick={() => run(() => download(d, false), false)}
            >
              Download
            </button>
            {admin && (
              <>
                <label className={link + " cursor-pointer"}>
                  Replace
                  <input
                    type="file"
                    className="sr-only"
                    accept={formats}
                    disabled={busy}
                    onChange={(e) => {
                      const f = e.target.files[0];
                      e.target.value = "";
                      if (f && confirm("Replace " + d.name + "?"))
                        run(() => upload(project.id, f, d.id));
                    }}
                  />
                </label>
                <button
                  className="text-rose-600 text-sm"
                  disabled={busy}
                  onClick={() =>
                    confirm("Delete " + d.name + "?") &&
                    run(() => api.delete(url + d.id))
                  }
                >
                  Delete
                </button>
              </>
            )}
          </div>
        </div>
      ))}
    </section>
  );
}
export function Teams() {
  const { tid, pid } = useParams();
  const { user } = useAuth(),
    admin = isAdminRole(user.role);
  const { data, refresh, error, loading } = useAutoRefresh(load);
  const [edit, open] = useState(null),
    [busy, wait] = useState(false),
    [notice, tell] = useState(""),
    [search, filter] = useState(""),
    [assign, show] = useState(false);
  const navigate = useNavigate();
  const team = data?.teams.find((t) => t.id === tid),
    project = team?.projects.find((p) => p.id === pid && p.allowed);
  const item = project || team;
  const match = (s) => s.toLowerCase().includes(search.toLowerCase());
  async function run(fn, update = true) {
    if (busy) return;
    wait(true);
    tell("");
    try {
      await fn();
      if (update) tell("Changes saved.");
    } catch (e) {
      tell(message(e));
    } finally {
      if (update) await refresh();
      wait(false);
    }
  }
  const canDelete = user.role === "admin";
  function removeProject() {
    const taskIds = project.tasks.map(t => t.taskId);
    const fileIds = project.documents.map(d => d.id);
    if (!window.confirm(
      "Permanently delete “" + project.title + "”?\n\nThis removes " +
      taskIds.length + " task(s), their updates and feedback, and " +
      fileIds.length + " shared file(s). This cannot be undone."
    )) return;
    run(async () => {
      await api.delete("/projects/" + project.id, {data:{confirm:project.id, taskIds, fileIds}});
      filter("");
      navigate("/teams/" + tid, {replace:true});
    });
  }
  function save(draft, files) {
    const isProject = edit.kind === "project";
    run(async () => {
      const body = isProject
        ? Object.fromEntries(
            [
              "title",
              "description",
              "teamId",
              "priority",
              "startDate",
              "endDate",
              "memberIds",
            ].map((k) => [k, draft[k]]),
          )
        : {
            name: draft.name,
            memberIds: draft.memberIds,
            pending: draft.pending,
            leaderId: draft.leaderId,
            version: edit.version,
          };
      const { data: saved } = await api({
        method: draft.id ? "put" : "post",
        url: "/" + edit.kind + "s" + (draft.id ? "/" + draft.id : ""),
        data: body,
      });
      open(null);
      filter("");
      navigate(
        isProject ? "/teams/" + tid + "/" + saved.id : "/teams/" + saved.id,
      );
      for (const f of files)
        try {
          await upload(saved.id, f);
        } catch (e) {
          throw Error(
            "Project saved. Upload stopped at " + f.name + ". " + message(e),
          );
        }
    });
  }
  const action = (kind, value, label) => (
    <button
      className={button}
      onClick={() => {
        tell("");
        open({ kind, value, version: data.version });
      }}
    >
      {label}
    </button>
  );
  return (
    <DashboardLayout
      title={admin ? "Team Management" : "My team"}
      subtitle="Teams, projects and progress"
    >
      {notice && (
        <div
          role="status"
          className="fixed z-[60] bottom-4 left-4 right-4 sm:left-auto sm:max-w-md bg-slate-900 text-white p-4 rounded-xl shadow-lg text-sm"
        >
          {notice}
          <button className="ml-4" onClick={() => tell("")}>
            ×
          </button>
        </div>
      )}
      {error ? (
        <p role="alert">{error}</p>
      ) : loading ? (
        <p>Loading teams…</p>
      ) : (
        <div className="space-y-5 text-slate-800">
          <div className={row}>
            {tid ? (
              <Link
                className={link}
                to={pid ? "/teams/" + tid : "/teams"}
                onClick={() => filter("")}
              >
                ← {pid ? team?.name : "Teams"}
              </Link>
            ) : (
              <h2 className="text-xl font-bold">{data.teams.length} teams</h2>
            )}
            {admin &&
              (!tid
                ? action("team", { name: "", memberIds: [] }, "+ New team")
                : project
                  ? <div className={row}>
                      {action("project", project, "Edit project")}
                      {canDelete && <button className="remove-work" disabled={busy} onClick={removeProject}>
                        <Trash2 size={15}/> Delete project
                      </button>}
                    </div>
                  : team && !pid && action("team", team, "Edit team"))}
          </div>
          {!pid && (
            <input
              className={input}
              placeholder={tid ? "Search projects" : "Search teams or members"}
              value={search}
              onChange={(e) => filter(e.target.value)}
            />
          )}
          {!tid ? (
            <Cards
              teams={data.teams.filter((t) =>
                match(
                  [t.name, ...Object.values(t.people), ...t.pending].join(" "),
                ),
              )}
            />
          ) : !team || (pid && !project) ? (
            <p>Unavailable or access removed.</p>
          ) : (
            <>
              <section className={panel}>
                <h2 className="text-xl font-bold">
                  {project?.title || team.name}
                </h2>
                {project && (
                  <>
                    <p className="text-sm whitespace-pre-wrap">
                      {project.description}
                    </p>
                    <p className="text-sm">
                      {project.startDate} – {project.endDate} ·{" "}
                      {project.priority} priority
                    </p>
                    <p className="text-sm">
                      Assigned to{" "}
                      {project.memberIds
                        .map((i) => team.people[i])
                        .filter(Boolean)
                        .join(", ")}
                    </p>
                  </>
                )}
                <Counts item={item} />
                <h3 className="font-semibold">Member progress</h3>
                <People item={item} team={team} />
                {admin && !!team.pending.length && (
                  <p className="text-sm text-amber-800">
                    Awaiting account links · {team.pending.join(", ")}. Use Edit
                    team to confirm accounts.
                  </p>
                )}
              </section>
              {!admin && team.canAssign && <TeamAssignments key={project?.id || team.id} team={team} project={project} refresh={refresh}/>}
              {project ? (
                <>
                  <section className={panel}>
                    <div className={row}>
                      <h3 className="font-semibold">
                        {admin ? "Project tasks" : "My tasks"}
                      </h3>
                      {admin && (
                        <button className={button} onClick={() => show(true)}>
                          + Assign task
                        </button>
                      )}
                    </div>
                    {project.tasks.map((t) => (
                      <div key={t.taskId} className="flex items-center gap-3 border-t border-slate-100 pt-4">
                      <Link
                        className="block space-y-2 flex-1 min-w-0 break-words"
                        to={
                          (admin ? "/admin" : "/member") + "/tasks/" + t.taskId
                        }
                      >
                        <div className={row}>
                          <span className={link}>{t.title}</span>
                          <span className="text-xs">
                            {t.assignedToName} · {t.status} · Due {t.dueDate}
                          </span>
                        </div>
                        <ProgressBar value={t.progress} />
                      </Link>
                      {canDelete && <button disabled={busy} className="remove-work" aria-label={"Delete task " + t.title} title="Delete task"
                        onClick={() => {
                          if (window.confirm("Delete “" + t.title + "” and its updates and feedback? This cannot be undone."))
                            run(() => api.delete("/tasks/" + t.taskId));
                        }}><Trash2 size={16}/><span className="hidden sm:inline">Delete</span></button>}
                      </div>
                    ))}
                  </section>
                  <Documents {...{ project, admin, run, busy }} />
                  {assign && (
                    <AssignTaskModal
                      isOpen
                      defaultProject={project}
                      onClose={() => show(false)}
                      onSaved={refresh}
                    />
                  )}
                </>
              ) : (
                <>
                  <div className={row}>
                    <h3 className="font-bold">Projects</h3>
                    {admin &&
                      action(
                        "project",
                        {
                          teamId: tid,
                          priority: "Medium",
                          memberIds: Object.keys(team.people),
                        },
                        "+ New project",
                      )}
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2">
                    {team.projects
                      .filter((p) => match(p.title))
                      .map((p) => (
                        <section key={p.id} className={panel}>
                          {p.allowed ? (
                            <Link
                              className={link}
                              to={"/teams/" + tid + "/" + p.id}
                            >
                              {p.title} →
                            </Link>
                          ) : (
                            <h4>{p.title}</h4>
                          )}
                          <Counts item={p} />
                          {p.documents?.length > 0 && (
                            <details className="min-w-0">
                              <summary className={link + " cursor-pointer"}>Shared files ({p.documents.length})</summary>
                              <Documents project={p} admin={admin} run={run} busy={busy} />
                            </details>
                          )}
                          {p.allowed && (
                            <p className="text-xs">
                              Due {p.endDate}
                            </p>
                          )}
                        </section>
                      ))}
                  </div>
                  <section className={panel}>
                    <h3 className="font-bold">Recent progress</h3>
                    {team.recent.map((u) => (
                      <div key={u.taskId} className={row + " text-sm"}>
                        <span>
                          {team.people[u.memberId]} · {u.progress}%
                        </span>
                        <time>{new Date(u.at).toLocaleString()}</time>
                      </div>
                    ))}
                    {!team.recent.length && <p>No updates yet.</p>}
                  </section>
                </>
              )}
            </>
          )}
          {edit && (
            <Editor {...{ edit, data, save, busy }} close={() => open(null)} />
          )}
        </div>
      )}
    </DashboardLayout>
  );
}
