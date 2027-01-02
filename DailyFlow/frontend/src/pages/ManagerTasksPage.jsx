import { useAuth } from "../context/AuthContext";
import { useCallback, useEffect, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { Eye, Pencil, Plus, RefreshCw, Search, Trash2 } from "lucide-react";
import { DashboardLayout } from "../layouts/DashboardLayout";
import { StatusBadge } from "../components/StatusBadge";
import { PriorityBadge } from "../components/PriorityBadge";
import { ProgressBar } from "../components/ProgressBar";
import { AssignTaskModal } from "../components/AssignTaskModal";
import { RevealSection } from "../components/motion";
import { membersApi, tasksApi } from "../services/api";

export function ManagerTasksPage() {
  const { user } = useAuth();
  const location = useLocation();
  const adminBase = location.pathname.startsWith("/manager") ? "/manager" : "/admin";
  const [searchParams, setSearchParams] = useSearchParams();
  const [tasks, setTasks] = useState([]);
  const [members, setMembers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [filters, setFilters] = useState({
    memberId: searchParams.get("memberId") || "",
    status: "",
    priority: "",
    date: "",
    search: "",
    overdue: false,
  });

  const [modalOpen, setModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const params = {};
      if (filters.memberId) params.memberId = filters.memberId;
      if (filters.status) params.status = filters.status;
      if (filters.priority) params.priority = filters.priority;
      if (filters.date) params.date = filters.date;
      if (filters.search.trim()) params.search = filters.search.trim();
      if (filters.overdue) params.overdue = "true";

      const [tasksRes, membersRes] = await Promise.all([
        tasksApi.list(params),
        membersApi.list({ includeAdmins: true }),
      ]);
      setTasks(tasksRes.data.tasks || []);
      setMembers(membersRes.data.members || []);
    } catch (err) {
      setError(err?.response?.data?.error || "Failed to load tasks.");
    } finally {
      setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleDelete = async (taskId) => {
    if (!window.confirm("Delete this task and all its update history?")) return;
    try {
      await tasksApi.remove(taskId);
      loadData();
    } catch (err) {
      alert(err?.response?.data?.error || "Failed to delete task.");
    }
  };

  const clearFilters = () => {
    setFilters({
      memberId: "",
      status: "",
      priority: "",
      date: "",
      search: "",
      overdue: false,
    });
    setSearchParams({});
  };

  return (
    <DashboardLayout
      title="Tasks & Assignment"
      subtitle="Assign tasks to team members, filter progress, and manage deadlines"
      action={
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadData}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs sm:text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className="w-4 h-4" />
            <span className="hidden sm:inline">Refresh</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setEditingTask(null);
              setModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs sm:text-sm font-medium text-white hover:bg-indigo-700"
          >
            <Plus className="w-4 h-4" />
            Assign Task
          </button>
        </div>
      }
    >
      {/* Filters */}
      <div className="bg-white rounded-xl border border-slate-200/80 p-4 mb-6 shadow-xs">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
          <div className="lg:col-span-2 relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search task title, description, member..."
              value={filters.search}
              onChange={(e) => setFilters({ ...filters, search: e.target.value })}
              className="w-full rounded-lg border border-slate-200 pl-9 pr-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <select
            value={filters.memberId}
            onChange={(e) => setFilters({ ...filters, memberId: e.target.value })}
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
          >
            <option value="">All Members</option>
            {members.map((m) => (
              <option key={m.uid} value={m.uid}>
                {m.name}
              </option>
            ))}
          </select>

          <select
            value={filters.status}
            onChange={(e) => setFilters({ ...filters, status: e.target.value })}
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
          >
            <option value="">All Statuses</option>
            <option value="Pending">Pending</option>
            <option value="Processing">Processing</option>
            <option value="Completed">Completed</option>
          </select>

          <select
            value={filters.priority}
            onChange={(e) => setFilters({ ...filters, priority: e.target.value })}
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
          >
            <option value="">All Priorities</option>
            <option value="High">High</option>
            <option value="Medium">Medium</option>
            <option value="Low">Low</option>
          </select>

          <input
            type="date"
            value={filters.date}
            onChange={(e) => setFilters({ ...filters, date: e.target.value })}
            className="rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
          />
        </div>

        <div className="mt-3 flex items-center justify-between">
          <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={filters.overdue}
              onChange={(e) => setFilters({ ...filters, overdue: e.target.checked })}
              className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
            />
            Show overdue tasks only
          </label>
          <button
            type="button"
            onClick={clearFilters}
            className="text-xs font-medium text-indigo-600 hover:text-indigo-800"
          >
            Reset filters
          </button>
        </div>
      </div>

      {error && (
        <div className="mb-4 rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 text-sm text-rose-700">
          {error}
        </div>
      )}

      {/* Task Table */}
      <RevealSection className="bg-white rounded-xl border border-slate-200/80 shadow-xs overflow-hidden card-hover">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500 border-b border-slate-100">
              <tr>
                <th className="px-5 py-3 font-medium">Task</th>
                <th className="px-4 py-3 font-medium">Member</th>
                <th className="px-4 py-3 font-medium">Priority</th>
                <th className="px-4 py-3 font-medium">Deadline</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium min-w-[140px]">Progress</th>
                <th className="px-5 py-3 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-5 py-12 text-center text-slate-400">
                    Loading tasks...
                  </td>
                </tr>
              ) : tasks.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-5 py-12 text-center text-slate-400">
                    No tasks match your filters. Click "Assign Task" to create one.
                  </td>
                </tr>
              ) : (
                tasks.map((task) => (
                  <tr key={task.taskId} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3.5 max-w-xs">
                      <Link
                        to={`${adminBase}/tasks/${task.taskId}`}
                        className="font-medium text-slate-900 hover:text-indigo-600 block truncate"
                      >
                        {task.title}
                      </Link>
                      <p className="text-xs text-slate-500 truncate">{task.description}</p>
                    </td>
                    <td className="px-4 py-3.5 text-slate-700 whitespace-nowrap">
                      {task.assignedToName || "Member"}
                    </td>
                    <td className="px-4 py-3.5 whitespace-nowrap">
                      <PriorityBadge priority={task.priority} />
                    </td>
                    <td className="px-4 py-3.5 text-xs text-slate-600 whitespace-nowrap">
                      {task.dueDate}
                    </td>
                    <td className="px-4 py-3.5 whitespace-nowrap">
                      <StatusBadge status={task.status} isOverdue={task.isOverdue} />
                    </td>
                    <td className="px-4 py-3.5">
                      <ProgressBar value={task.progress} size="sm" />
                    </td>
                    <td className="px-5 py-3.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <Link
                          to={`${adminBase}/tasks/${task.taskId}`}
                          title="View Details & Explanations"
                          className="p-1.5 rounded-lg text-slate-500 hover:text-indigo-600 hover:bg-indigo-50"
                        >
                          <Eye className="w-4 h-4" />
                        </Link>
                        <button
                          type="button"
                          title="Edit Task"
                          onClick={() => {
                            setEditingTask(task);
                            setModalOpen(true);
                          }}
                          className="p-1.5 rounded-lg text-slate-500 hover:text-blue-600 hover:bg-blue-50"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        {user.role === "admin" && <button
                          type="button"
                          title="Delete Task"
                          onClick={() => handleDelete(task.taskId)}
                          className="p-1.5 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-50"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </RevealSection>

      <AssignTaskModal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        members={members}
        initialTask={editingTask}
        defaultMemberId={filters.memberId}
        onSaved={loadData}
      />
    </DashboardLayout>
  );
}
