import { useEffect, useMemo, useState } from "react";
import { X } from "lucide-react";
import api, { membersApi, tasksApi } from "../services/api";
import { AnimatedModal } from "./motion";
import { useToast } from "./Toast";
import { isAdminRole } from "./ProtectedRoute";

export function AssignTaskModal({
  isOpen,
  onClose,
  members = [],
  initialTask = null,
  defaultMemberId = "",
  defaultProject = null,
  onSaved,
}) {
  const toast = useToast();
  const [projects, setProjects] = useState([]);
  useEffect(() => {
    if (isOpen) api.get("/teams").then(({data}) => setProjects(data.teams.flatMap(t =>
      t.projects.map(p=>({...p, teamName:t.name}))))).catch(()=>setError("Could not load projects."));
  }, [isOpen]);
  const [dbUsers, setDbUsers] = useState([]);
  const [loadingMembers, setLoadingMembers] = useState(false);
  const [form, setForm] = useState({
    assignedTo: "",
    title: "",
    description: "",
    assignedDate: "",
    dueDate: "",
    priority: "Medium",
    instructions: "",
  });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  // Load fresh member list from Firestore via Flask whenever modal opens
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    setLoadingMembers(true);
    membersApi
      .list({ includeAdmins: true, summary: 1 })
      .then((res) => {
        if (!cancelled) {
          setDbUsers(res.data.members || []);
        }
      })
      .catch(() => {
        // Fallback to passed members prop if fetch fails
      })
      .finally(() => {
        if (!cancelled) setLoadingMembers(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  // Reset form only when modal opens or target task changes
  useEffect(() => {
    if (!isOpen) return;
    const today = new Date().toISOString().slice(0, 10);
    setError("");
    if (initialTask) {
      setForm({
        projectId: initialTask.projectId || "",
        assignedTo: initialTask.assignedTo || "",
        title: initialTask.title || "",
        description: initialTask.description || "",
        assignedDate: (initialTask.assignedDate || today).slice(0, 10),
        dueDate: (initialTask.dueDate || today).slice(0, 10),
        priority: initialTask.priority || "Medium",
        instructions: initialTask.instructions || "",
      });
    } else {
      setForm({
        projectId: defaultProject?.id || "",
        assignedTo: defaultMemberId || "",
        title: "",
        description: "",
        assignedDate: defaultProject?.startDate || today,
        dueDate: defaultProject?.endDate || today,
        priority: "Medium",
        instructions: "",
      });
    }
  }, [isOpen, initialTask, defaultMemberId]);

  const activeUsers = useMemo(() => {
    const source = dbUsers.length > 0 ? dbUsers : members;
    const project = projects.find(p => p.id === form.projectId);
    return source.filter((u) => u.isActive !== false && (!form.projectId || project?.memberIds.includes(u.uid)));
  }, [dbUsers, members, projects, form.projectId]);

  const teamMembers = useMemo(
    () =>
      activeUsers
        .filter((u) => !isAdminRole(u.role))
        .sort((a, b) => (a.name || "").localeCompare(b.name || "")),
    [activeUsers]
  );

  const adminUsers = useMemo(
    () =>
      activeUsers
        .filter((u) => isAdminRole(u.role))
        .sort((a, b) => (a.name || "").localeCompare(b.name || "")),
    [activeUsers]
  );

  if (!isOpen) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      if (initialTask) {
        await tasksApi.update(initialTask.taskId, form);
        toast.success("Task updated successfully.");
      } else {
        await tasksApi.create(form);
        toast.success("Task assigned successfully.");
      }
      onSaved?.();
      onClose();
    } catch (err) {
      const msg = err?.response?.data?.error || "Unable to save task.";
      setError(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AnimatedModal isOpen={isOpen} onClose={() => !submitting && onClose()} maxWidthClass="max-w-lg">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 bg-slate-50/70">
          <h2 className="text-lg font-semibold text-slate-900">
            {initialTask ? "Edit Assigned Task" : "Assign New Task"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4 max-h-[80vh] overflow-y-auto">
          <label className="block text-sm font-medium">Team / project
            <select className="mt-1 w-full border border-slate-200 rounded-xl p-3" value={form.projectId || ""}
              onChange={e => setForm({...form,projectId:e.target.value,assignedTo:""})}>
              <option value="">Individual task</option>
              {projects.map(p=><option key={p.id} value={p.id}>{p.teamName} · {p.title}</option>)}
            </select>
          </label>
          {error && (
            <div className="rounded-lg bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-sm text-rose-700">
              {error}
            </div>
          )}

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-sm font-medium text-slate-700">
                Select Member
              </label>
              <span className="text-xs text-slate-400">
                {loadingMembers
                  ? "Loading database members..."
                  : `${teamMembers.length} members available`}
              </span>
            </div>
            <select
              required
              value={form.assignedTo}
              onChange={(e) => setForm({ ...form, assignedTo: e.target.value })}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            >
              <option value="" disabled>
                Choose a team member...
              </option>
              {teamMembers.length > 0 && (
                <optgroup label="Team Members">
                  {teamMembers.map((m) => (
                    <option key={m.uid} value={m.uid}>
                      {m.name} ({m.email})
                    </option>
                  ))}
                </optgroup>
              )}
              {adminUsers.length > 0 && (
                <optgroup label="Admins">
                  {adminUsers.map((m) => (
                    <option key={m.uid} value={m.uid}>
                      {m.name} ({m.email}) — Admin
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">
              Task Title
            </label>
            <input
              type="text"
              required
              placeholder="e.g., Develop Login Page"
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">
              Task Description
            </label>
            <textarea
              required
              rows={3}
              placeholder="Describe deliverables and acceptance criteria..."
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Assigned Date
              </label>
              <input
                type="date"
                required
                value={form.assignedDate}
                onChange={(e) => setForm({ ...form, assignedDate: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Due Date
              </label>
              <input
                type="date"
                required
                value={form.dueDate}
                onChange={(e) => setForm({ ...form, dueDate: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Priority
              </label>
              <select
                value={form.priority}
                onChange={(e) => setForm({ ...form, priority: e.target.value })}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              >
                <option value="Low">Low</option>
                <option value="Medium">Medium</option>
                <option value="High">High</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">
              Additional Instructions (Optional)
            </label>
            <textarea
              rows={2}
              placeholder="Notes, links, or expectations..."
              value={form.instructions}
              onChange={(e) => setForm({ ...form, instructions: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            />
          </div>

          <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-60"
            >
              {submitting
                ? "Saving..."
                : initialTask
                ? "Save Changes"
                : "Assign Task"}
            </button>
          </div>
        </form>
    </AnimatedModal>
  );
}
