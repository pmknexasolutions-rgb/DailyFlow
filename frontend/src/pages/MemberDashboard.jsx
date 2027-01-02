import {Launchpad} from "../components/Modules";
import { useCallback, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  CheckCircle2,
  Clock,
  Edit3,
  ListTodo,
  Loader2,
  MessageSquare,
  RefreshCw,
  Search,
} from "lucide-react";
import { TeamOverview } from "./Teams";
import { DashboardLayout } from "../layouts/DashboardLayout";
import { StatCard } from "../components/StatCard";
import { StatusBadge } from "../components/StatusBadge";
import { PriorityBadge } from "../components/PriorityBadge";
import { ProgressBar } from "../components/ProgressBar";
import { QuickUpdateModal } from "../components/QuickUpdateModal";
import { DashboardSkeleton } from "../components/Skeleton";
import { RevealSection, StaggerGrid, StaggerItem } from "../components/motion";
import { useAuth } from "../context/AuthContext";
import { dashboardApi } from "../services/api";
import { useAutoRefresh } from "../hooks/useAutoRefresh";

function formatDateTime(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function getGreeting() {
  const hour = new Date().getHours();
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

function getDueCountdown(dueDateStr, status) {
  if (!dueDateStr || status === "Completed") return null;
  const todayStr = new Date().toISOString().slice(0, 10);
  const due = new Date(`${dueDateStr.slice(0, 10)}T00:00:00`);
  const today = new Date(`${todayStr}T00:00:00`);
  const diffDays = Math.round((due - today) / (1000 * 60 * 60 * 24));
  if (diffDays < 0) {
    return {
      text: `${Math.abs(diffDays)}d overdue`,
      classes: "text-rose-600 bg-rose-50 border-rose-200",
    };
  }
  if (diffDays === 0) {
    return { text: "Due today", classes: "text-amber-700 bg-amber-50 border-amber-200" };
  }
  if (diffDays === 1) {
    return { text: "Due tomorrow", classes: "text-blue-700 bg-blue-50 border-blue-200" };
  }
  return {
    text: `Due in ${diffDays}d`,
    classes: "text-slate-600 bg-slate-100 border-slate-200",
  };
}

export function MemberDashboard() {
  const { user } = useAuth();
  const [statusFilter, setStatusFilter] = useState("All");
  const [search, setSearch] = useState("");
  const [quickTask, setQuickTask] = useState(null);

  const fetchMemberDashboard = useCallback(async () => {
    const res = await dashboardApi.member();
    return res.data;
  }, []);

  const { data, loading, refreshing, error, lastSyncedAt, refresh } = useAutoRefresh(
    fetchMemberDashboard,
    60000
  );

  const summary = data?.summary || {
    totalTasks: 0,
    pendingTasks: 0,
    processingTasks: 0,
    completedTasks: 0,
    overdueTasks: 0,
    averageProgress: 0,
  };
  const tasks = data?.tasks || [];
  const recentUpdates = data?.recentUpdates || [];
  const recentFeedback = data?.recentFeedback || [];

  const filteredTasks = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tasks.filter((t) => {
      if (statusFilter !== "All" && t.status !== statusFilter) return false;
      if (!q) return true;
      return (
        t.title?.toLowerCase().includes(q) ||
        t.description?.toLowerCase().includes(q)
      );
    });
  }, [tasks, statusFilter, search]);

  const firstName = user?.name?.split(" ")[0] || "Team Member";

  return (
    <DashboardLayout
      title={`${getGreeting()}, ${firstName}`}
      subtitle={
        lastSyncedAt ? (
          <span className="inline-flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 pulse-dot" aria-hidden="true" />
            Synced {lastSyncedAt.toLocaleTimeString()} · Auto-refresh 60s
          </span>
        ) : (
          "View your assigned tasks and submit daily progress updates"
        )
      }
      action={
        <button
          type="button"
          onClick={refresh}
          disabled={refreshing}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs sm:text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          <RefreshCw className={`w-4 h-4 ${refreshing ? "animate-spin" : ""}`} />
          Refresh
        </button>
      }
    >
      <Launchpad />
      <TeamOverview />
      {tasks.some((t) => t.progress < 100) && (
        <section className="bg-white border border-slate-200/80 rounded-2xl p-5 mb-5 shadow-xs">
          <h3 className="font-semibold text-[#0b264a]">Next deadlines</h3>
          {tasks
            .filter((t) => t.progress < 100)
            .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
            .slice(0, 5)
            .map((t) => (
              <Link
                key={t.taskId}
                className="flex justify-between gap-3 text-sm text-[#0755ae] hover:text-[#043673] hover:bg-blue-50/70 px-2.5 py-1.5 -mx-2.5 rounded-lg mt-1 transition-colors"
                to={"/member/tasks/" + t.taskId}
              >
                <span className="truncate">{t.title}</span>
                <time className="shrink-0 font-medium tabular-nums">
                  {t.isOverdue ? "Overdue · " : ""}
                  {t.dueDate}
                </time>
              </Link>
            ))}
        </section>
      )}
      {error && (
        <div className="mb-6 rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 text-sm text-rose-700">
          {error}
        </div>
      )}

      {loading && !data ? (
        <DashboardSkeleton cards={4} />
      ) : (
        <div className="space-y-6">
          {/* Member Progress Hero Card */}
          <RevealSection>
          <div className="pmk-summary bg-white rounded-2xl border border-slate-200/80 p-5 sm:p-6 shadow-xs">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-indigo-50 text-indigo-700 text-xs font-semibold">
                  My Daily Progress
                </span>
                <h2 className="mt-2 text-xl sm:text-2xl font-bold text-slate-900">
                  {summary.totalTasks === 0
                    ? "No tasks assigned yet"
                    : `${summary.averageProgress}% overall task completion`}
                </h2>
                <p className="mt-1 text-sm text-slate-500">
                  {summary.completedTasks} of {summary.totalTasks} tasks finished · Click{" "}
                  <strong className="text-slate-700">Quick Update</strong> on any task to share your
                  progress.
                </p>
              </div>

              {summary.overdueTasks > 0 && (
                <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-700 self-start">
                  <AlertTriangle className="w-4 h-4 text-rose-600" />
                  {summary.overdueTasks} overdue task{summary.overdueTasks === 1 ? "" : "s"} need
                  attention
                </div>
              )}
            </div>

            <div className="mt-4">
              <ProgressBar value={summary.averageProgress} />
            </div>
          </div>
          </RevealSection>

          {/* Summary Cards */}
          <StaggerGrid className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <StaggerItem>
            <StatCard
              title="My Total Tasks"
              value={summary.totalTasks}
              subtitle="Assigned to you"
              icon={ListTodo}
              tone="indigo"
            />
            </StaggerItem>
            <StaggerItem>
            <StatCard
              title="Pending Tasks"
              value={summary.pendingTasks}
              subtitle="Not started yet"
              icon={Clock}
              tone="amber"
            />
            </StaggerItem>
            <StaggerItem>
            <StatCard
              title="Processing Tasks"
              value={summary.processingTasks}
              subtitle="Work ongoing"
              icon={Loader2}
              tone="blue"
            />
            </StaggerItem>
            <StaggerItem>
            <StatCard
              title="Completed Tasks"
              value={summary.completedTasks}
              subtitle={
                summary.overdueTasks > 0
                  ? `${summary.overdueTasks} overdue`
                  : "On track"
              }
              icon={CheckCircle2}
              tone="emerald"
            />
            </StaggerItem>
          </StaggerGrid>

          {/* Assigned Tasks Cards */}
          <RevealSection delay={0.04}>
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900">My Assigned Tasks</h2>
                <p className="text-xs text-slate-500">
                  Only tasks assigned to you are shown here
                </p>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
                <div className="relative w-full sm:w-56">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    placeholder="Search my tasks..."
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 pl-9 pr-3 py-1.5 text-sm focus:border-indigo-500 focus:outline-none"
                  />
                </div>

                <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl self-start">
                  {["All", "Pending", "Processing", "Completed"].map((tab) => (
                    <button
                      key={tab}
                      type="button"
                      onClick={() => setStatusFilter(tab)}
                      className={`px-3 py-1 rounded-lg text-xs font-medium transition-colors ${
                        statusFilter === tab
                          ? "bg-white text-indigo-600 shadow-xs"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      {tab}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {filteredTasks.length === 0 ? (
              <div className="p-12 text-center text-sm text-slate-400">
                {tasks.length === 0
                  ? "You have no assigned tasks yet."
                  : "No tasks match your current filter."}
              </div>
            ) : (
              <div className="p-5 grid grid-cols-1 lg:grid-cols-2 gap-4 bg-slate-50/40">
                {filteredTasks.map((task) => {
                  const countdown = getDueCountdown(task.dueDate, task.status);
                  return (
                    <div
                      key={task.taskId}
                      className="bg-white rounded-xl border border-slate-200/80 p-5 shadow-xs hover:shadow-sm hover:border-indigo-200 transition-all flex flex-col justify-between"
                    >
                      <div>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <StatusBadge status={task.status} isOverdue={task.isOverdue} />
                          <div className="flex items-center gap-1.5">
                            {countdown && (
                              <span
                                className={`px-2 py-0.5 rounded-md text-[11px] font-medium border ${countdown.classes}`}
                              >
                                {countdown.text}
                              </span>
                            )}
                            <PriorityBadge priority={task.priority} />
                          </div>
                        </div>

                        <h3 className="mt-3 text-base font-semibold text-slate-900">
                          {task.title}
                        </h3>
                        <p className="mt-1 text-xs sm:text-sm text-slate-600 line-clamp-2">
                          {task.description}
                        </p>

                        {task.instructions && (
                          <div className="mt-3 rounded-lg bg-indigo-50/60 border border-indigo-100 px-3 py-2 text-xs text-indigo-900 line-clamp-2">
                            <span className="font-semibold">Instructions: </span>
                            {task.instructions}
                          </div>
                        )}

                        <div className="mt-4">
                          <div className="flex items-center justify-between text-xs text-slate-500 mb-1">
                            <span>Completion</span>
                            <span className="inline-flex items-center gap-1">
                              <Calendar className="w-3.5 h-3.5" />
                              Due {task.dueDate}
                            </span>
                          </div>
                          <ProgressBar value={task.progress} />
                        </div>
                      </div>

                      <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                        <span className="text-[11px] text-slate-400">
                          Updated {formatDateTime(task.updatedAt)}
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setQuickTask(task)}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-700"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            Quick Update
                          </button>
                          <Link
                            to={`/member/tasks/${task.taskId}`}
                            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                          >
                            Details
                            <ArrowRight className="w-3.5 h-3.5" />
                          </Link>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
          </RevealSection>

          {/* Recent Updates & Manager Feedback */}
          <RevealSection delay={0.06}>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-100">
                <h2 className="text-base font-semibold text-slate-900">My Recent Updates</h2>
                <p className="text-xs text-slate-500">Your latest progress submissions</p>
              </div>
              <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto">
                {recentUpdates.length === 0 ? (
                  <p className="p-8 text-sm text-center text-slate-400">
                    You have not submitted any updates yet.
                  </p>
                ) : (
                  recentUpdates.map((upd) => (
                    <Link
                      key={upd.updateId}
                      to={`/member/tasks/${upd.taskId}`}
                      className="block p-4 hover:bg-slate-50 transition-colors"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-sm font-medium text-slate-900">{upd.taskTitle}</p>
                        <StatusBadge status={upd.status} />
                      </div>
                      <p className="mt-2 text-xs text-slate-600 bg-slate-50 rounded-lg px-3 py-2">
                        {upd.explanation}
                      </p>
                      <p className="mt-2 text-[11px] text-slate-400">
                        Progress: {upd.progress}% · {formatDateTime(upd.submittedAt)}
                      </p>
                    </Link>
                  ))
                )}
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-100 flex items-center gap-2">
                <MessageSquare className="w-4 h-4 text-indigo-600" />
                <div>
                  <h2 className="text-base font-semibold text-slate-900">Manager Feedback</h2>
                  <p className="text-xs text-slate-500">Remarks on your assigned tasks</p>
                </div>
              </div>
              <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto">
                {recentFeedback.length === 0 ? (
                  <p className="p-8 text-sm text-center text-slate-400">
                    No feedback from your manager yet.
                  </p>
                ) : (
                  recentFeedback.map((fb) => (
                    <Link
                      key={fb.feedbackId}
                      to={`/member/tasks/${fb.taskId}`}
                      className="block p-4 hover:bg-slate-50 transition-colors"
                    >
                      <p className="text-xs font-semibold text-indigo-600">{fb.taskTitle}</p>
                      <p className="mt-1 text-sm text-slate-700">{fb.comment}</p>
                      <p className="mt-1.5 text-[11px] text-slate-400">
                        {fb.managerName} · {formatDateTime(fb.createdAt)}
                      </p>
                    </Link>
                  ))
                )}
              </div>
            </div>
          </div>
          </RevealSection>
        </div>
      )}

      <QuickUpdateModal
        task={quickTask}
        isOpen={Boolean(quickTask)}
        onClose={() => setQuickTask(null)}
        onSaved={refresh}
      />
    </DashboardLayout>
  );
}
