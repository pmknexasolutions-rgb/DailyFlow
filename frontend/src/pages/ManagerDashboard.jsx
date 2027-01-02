import { ManagerClaims } from "./Claims";
import {Launchpad} from "../components/Modules";
import { useCallback, useMemo, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Clock,
  LayoutGrid,
  ListTodo,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Table2,
  Users,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { TeamOverview } from "./Teams";
import { DashboardLayout } from "../layouts/DashboardLayout";
import { StatCard } from "../components/StatCard";
import { StatusBadge } from "../components/StatusBadge";
import { ProgressBar } from "../components/ProgressBar";
import { AssignTaskModal } from "../components/AssignTaskModal";
import { DashboardSkeleton } from "../components/Skeleton";
import { RevealSection, StaggerGrid, StaggerItem } from "../components/motion";
import { dashboardApi } from "../services/api";
import { useAutoRefresh } from "../hooks/useAutoRefresh";

function formatDateTime(iso) {
  if (!iso) return "No activity yet";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function getInitials(name = "U") {
  const parts = String(name).trim().split(/\s+/);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return String(name).slice(0, 2).toUpperCase();
}

export function ManagerDashboard() {
  const navigate = useNavigate();
  const location = useLocation();
  const adminBase = location.pathname.startsWith("/manager") ? "/manager" : "/admin";

  const [memberSearch, setMemberSearch] = useState("");
  const [memberFilter, setMemberFilter] = useState("all");
  const [viewMode, setViewMode] = useState("cards");
  const [modalOpen, setModalOpen] = useState(false);
  const [preselectedMember, setPreselectedMember] = useState("");

  const fetchDashboard = useCallback(async () => {
    const res = await dashboardApi.manager();
    return res.data;
  }, []);

  const { data, loading, refreshing, error, lastSyncedAt, refresh } = useAutoRefresh(
    fetchDashboard,
    60000
  );

  const summary = data?.summary || {
    totalMembers: 0,
    totalUsers: 0,
    totalTasks: 0,
    pendingTasks: 0,
    processingTasks: 0,
    completedTasks: 0,
    overdueTasks: 0,
  };

  const memberProgress = data?.memberProgress || [];
  const allUsers = data?.allUsers || memberProgress;
  const recentUpdates = data?.recentUpdates || [];
  const overdueTasks = data?.overdueTasks || [];
  const statusDistribution = data?.charts?.statusDistribution || [];
  const memberWorkload = data?.charts?.memberWorkload || [];

  const completionPct =
    summary.totalTasks > 0
      ? Math.round((summary.completedTasks / summary.totalTasks) * 100)
      : 0;
  const processingPct =
    summary.totalTasks > 0
      ? Math.round((summary.processingTasks / summary.totalTasks) * 100)
      : 0;
  const pendingPct =
    summary.totalTasks > 0 ? Math.max(0, 100 - completionPct - processingPct) : 0;

  const filteredMembers = useMemo(() => {
    const q = memberSearch.trim().toLowerCase();
    return memberProgress.filter((m) => {
      if (memberFilter === "overdue" && m.stats.overdue === 0) return false;
      if (memberFilter === "active" && m.stats.processing === 0) return false;
      if (memberFilter === "idle" && m.stats.assignedTasks > 0) return false;
      if (!q) return true;
      return m.name?.toLowerCase().includes(q) || m.email?.toLowerCase().includes(q);
    });
  }, [memberProgress, memberSearch, memberFilter]);

  const openAssignFor = (uid = "") => {
    setPreselectedMember(uid);
    setModalOpen(true);
  };

  return (
    <DashboardLayout
      title="Workspace overview"
      subtitle={
        lastSyncedAt ? (
          <span className="inline-flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 pulse-dot" aria-hidden="true" />
            Synced {lastSyncedAt.toLocaleTimeString()} · Auto-refresh 60s
          </span>
        ) : (
          "Track team progress, workloads, and daily updates at a glance"
        )
      }
      action={
        <div className="flex items-center gap-2">
          <Link
            to={`${adminBase}/reports`}
            className="hidden sm:inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs sm:text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <BarChart3 className="w-4 h-4 text-indigo-600" />
            Reports
          </Link>
          <button
            type="button"
            onClick={refresh}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs sm:text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className={`w-4 h-4 ${refreshing ? "animate-spin" : ""}`} />
            <span className="hidden sm:inline">Refresh</span>
          </button>
          <button
            type="button"
            onClick={() => openAssignFor("")}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs sm:text-sm font-medium text-white hover:bg-indigo-700 shadow-xs"
          >
            <Plus className="w-4 h-4" />
            Assign Task
          </button>
        </div>
      }
    >
      <Launchpad />
      <ManagerClaims />
      <TeamOverview />
      {error && (
        <div className="mb-6 rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 text-sm text-rose-700">
          {error}
        </div>
      )}

      {loading && !data ? (
        <DashboardSkeleton cards={6} />
      ) : (
        <div className="space-y-6">
          {/* Team Progress Hero Strip */}
          <RevealSection>
          <div className="pmk-summary bg-white rounded-2xl border border-slate-200/80 p-5 sm:p-6 shadow-xs">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div>
                <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-indigo-50 text-indigo-700 text-xs font-semibold">
                  Team Progress Summary
                </div>
                <h2 className="mt-2 text-xl sm:text-2xl font-bold text-slate-900">
                  {summary.totalTasks === 0
                    ? "Ready to assign today's tasks"
                    : `${completionPct}% of assigned work completed`}
                </h2>
                <p className="mt-1 text-sm text-slate-500">
                  Monitoring {summary.totalMembers} team members across {summary.totalTasks} total
                  tasks ({recentUpdates.length} recent updates).
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 text-emerald-700 text-xs font-semibold border border-emerald-100">
                  <span className="w-2 h-2 rounded-full bg-emerald-500" />
                  Completed: {summary.completedTasks}
                </span>
                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-blue-50 text-blue-700 text-xs font-semibold border border-blue-100">
                  <span className="w-2 h-2 rounded-full bg-blue-500" />
                  Processing: {summary.processingTasks}
                </span>
                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-50 text-amber-700 text-xs font-semibold border border-amber-100">
                  <span className="w-2 h-2 rounded-full bg-amber-500" />
                  Pending: {summary.pendingTasks}
                </span>
              </div>
            </div>

            {/* Segmented Team Progress Bar */}
            <div className="mt-5">
              <div className="h-3 w-full rounded-full bg-slate-100 overflow-hidden flex">
                {summary.totalTasks > 0 && (
                  <>
                    <div
                      className="bg-emerald-500 transition-all duration-500"
                      style={{ width: `${completionPct}%` }}
                      title={`Completed: ${completionPct}%`}
                    />
                    <div
                      className="bg-blue-500 transition-all duration-500"
                      style={{ width: `${processingPct}%` }}
                      title={`Processing: ${processingPct}%`}
                    />
                    <div
                      className="bg-amber-400 transition-all duration-500"
                      style={{ width: `${pendingPct}%` }}
                      title={`Pending: ${pendingPct}%`}
                    />
                  </>
                )}
              </div>
            </div>
          </div>
          </RevealSection>

          {/* KPI Summary Cards */}
          <StaggerGrid className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4">
            <StaggerItem>
            <StatCard
              title="Total Members"
              value={summary.totalMembers}
              subtitle={`${summary.totalUsers || summary.totalMembers} total users`}
              icon={Users}
              tone="indigo"
            />
            </StaggerItem>
            <StaggerItem>
            <StatCard
              title="Total Tasks"
              value={summary.totalTasks}
              subtitle="All assignments"
              icon={ListTodo}
              tone="slate"
            />
            </StaggerItem>
            <StaggerItem>
            <StatCard
              title="Pending"
              value={summary.pendingTasks}
              subtitle="Not started"
              icon={Clock}
              tone="amber"
            />
            </StaggerItem>
            <StaggerItem>
            <StatCard
              title="Processing"
              value={summary.processingTasks}
              subtitle="In progress"
              icon={Loader2}
              tone="blue"
            />
            </StaggerItem>
            <StaggerItem>
            <StatCard
              title="Completed"
              value={summary.completedTasks}
              subtitle={`${completionPct}% done`}
              icon={CheckCircle2}
              tone="emerald"
            />
            </StaggerItem>
            <StaggerItem>
            <StatCard
              title="Overdue"
              value={summary.overdueTasks}
              subtitle={summary.overdueTasks > 0 ? "Needs attention" : "All on track"}
              icon={AlertTriangle}
              tone="rose"
            />
            </StaggerItem>
          </StaggerGrid>

          {/* Member-Wise Progress Section (Cards or Table) */}
          <RevealSection delay={0.04}>
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Member-Wise Progress Monitor
                </h2>
                <p className="text-xs text-slate-500">
                  Instantly see each member&apos;s workload, completion %, and latest activity
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex items-center gap-1 bg-slate-100 p-1 rounded-xl">
                  {[
                    { id: "all", label: "All" },
                    { id: "active", label: "Processing" },
                    { id: "overdue", label: "Overdue" },
                    { id: "idle", label: "No Tasks" },
                  ].map((pill) => (
                    <button
                      key={pill.id}
                      type="button"
                      onClick={() => setMemberFilter(pill.id)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors ${
                        memberFilter === pill.id
                          ? "bg-white text-indigo-600 shadow-xs"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      {pill.label}
                    </button>
                  ))}
                </div>

                <div className="relative w-full sm:w-56">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    placeholder="Search member..."
                    value={memberSearch}
                    onChange={(e) => setMemberSearch(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 pl-9 pr-3 py-1.5 text-sm focus:border-indigo-500 focus:outline-none"
                  />
                </div>

                <div className="inline-flex items-center gap-1 bg-slate-100 p-1 rounded-xl">
                  <button
                    type="button"
                    title="Card View"
                    onClick={() => setViewMode("cards")}
                    className={`p-1.5 rounded-lg ${
                      viewMode === "cards"
                        ? "bg-white text-indigo-600 shadow-xs"
                        : "text-slate-500 hover:text-slate-800"
                    }`}
                  >
                    <LayoutGrid className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    title="Table View"
                    onClick={() => setViewMode("table")}
                    className={`p-1.5 rounded-lg ${
                      viewMode === "table"
                        ? "bg-white text-indigo-600 shadow-xs"
                        : "text-slate-500 hover:text-slate-800"
                    }`}
                  >
                    <Table2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>

            {filteredMembers.length === 0 ? (
              <div className="px-5 py-12 text-center text-sm text-slate-400">
                No members match the selected filter.
              </div>
            ) : viewMode === "cards" ? (
              <div className="p-5 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 bg-slate-50/40">
                {filteredMembers.map((m) => (
                  <div
                    key={m.uid}
                    className="bg-white rounded-xl border border-slate-200/80 p-4 shadow-xs hover:shadow-sm hover:border-indigo-200 transition-all flex flex-col justify-between"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-10 h-10 rounded-full bg-indigo-50 text-indigo-700 font-semibold text-xs flex items-center justify-center shrink-0 ring-1 ring-indigo-100">
                            {getInitials(m.name)}
                          </div>
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-slate-900 truncate">
                              {m.name}
                            </p>
                            <p className="text-xs text-slate-500 truncate">{m.email}</p>
                          </div>
                        </div>
                        {m.stats.overdue > 0 && (
                          <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-rose-50 text-rose-700 border border-rose-200 shrink-0">
                            {m.stats.overdue} overdue
                          </span>
                        )}
                      </div>

                      <div className="mt-4">
                        <div className="flex items-center justify-between text-xs mb-1.5">
                          <span className="font-medium text-slate-500">Overall Progress</span>
                          <span className="text-slate-400">
                            {m.stats.assignedTasks} task{m.stats.assignedTasks === 1 ? "" : "s"}
                          </span>
                        </div>
                        <ProgressBar value={m.stats.overallProgress} />
                      </div>

                      <div className="mt-3 grid grid-cols-3 gap-2 text-center">
                        <div className="rounded-lg bg-amber-50/70 py-1.5 px-2">
                          <span className="block text-[10px] font-medium text-amber-700">
                            Pending
                          </span>
                          <span className="text-sm font-bold text-amber-800">
                            {m.stats.pending}
                          </span>
                        </div>
                        <div className="rounded-lg bg-blue-50/70 py-1.5 px-2">
                          <span className="block text-[10px] font-medium text-blue-700">
                            Processing
                          </span>
                          <span className="text-sm font-bold text-blue-800">
                            {m.stats.processing}
                          </span>
                        </div>
                        <div className="rounded-lg bg-emerald-50/70 py-1.5 px-2">
                          <span className="block text-[10px] font-medium text-emerald-700">
                            Completed
                          </span>
                          <span className="text-sm font-bold text-emerald-800">
                            {m.stats.completed}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                      <span className="text-[11px] text-slate-400 truncate">
                        {formatDateTime(m.stats.lastUpdated)}
                      </span>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => navigate(`${adminBase}/tasks?memberId=${m.uid}`)}
                          className="text-xs font-medium text-slate-600 hover:text-indigo-600 px-2 py-1 rounded-lg hover:bg-slate-50"
                        >
                          Tasks
                        </button>
                        <button
                          type="button"
                          onClick={() => openAssignFor(m.uid)}
                          className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 px-2.5 py-1 text-xs font-medium text-indigo-700 hover:bg-indigo-100"
                        >
                          <Plus className="w-3 h-3" />
                          Assign
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-50 text-xs uppercase text-slate-500 border-b border-slate-100">
                    <tr>
                      <th className="px-5 py-3 font-medium">Member Name</th>
                      <th className="px-4 py-3 font-medium text-center">Assigned</th>
                      <th className="px-4 py-3 font-medium text-center">Pending</th>
                      <th className="px-4 py-3 font-medium text-center">Processing</th>
                      <th className="px-4 py-3 font-medium text-center">Completed</th>
                      <th className="px-5 py-3 font-medium min-w-[160px]">Overall Progress</th>
                      <th className="px-4 py-3 font-medium">Last Updated</th>
                      <th className="px-5 py-3 font-medium text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredMembers.map((m) => (
                      <tr key={m.uid} className="hover:bg-slate-50/70">
                        <td className="px-5 py-3.5">
                          <div className="font-medium text-slate-900">{m.name}</div>
                          <div className="text-xs text-slate-500">{m.email}</div>
                        </td>
                        <td className="px-4 py-3.5 text-center font-medium text-slate-800">
                          {m.stats.assignedTasks}
                        </td>
                        <td className="px-4 py-3.5 text-center">
                          <span className="inline-block px-2 py-0.5 rounded-full text-xs font-medium bg-amber-50 text-amber-700">
                            {m.stats.pending}
                          </span>
                        </td>
                        <td className="px-4 py-3.5 text-center">
                          <span className="inline-block px-2 py-0.5 rounded-full text-xs font-medium bg-blue-50 text-blue-700">
                            {m.stats.processing}
                          </span>
                        </td>
                        <td className="px-4 py-3.5 text-center">
                          <span className="inline-block px-2 py-0.5 rounded-full text-xs font-medium bg-emerald-50 text-emerald-700">
                            {m.stats.completed}
                          </span>
                        </td>
                        <td className="px-5 py-3.5">
                          <ProgressBar value={m.stats.overallProgress} size="sm" />
                        </td>
                        <td className="px-4 py-3.5 text-xs text-slate-500 whitespace-nowrap">
                          {formatDateTime(m.stats.lastUpdated)}
                        </td>
                        <td className="px-5 py-3.5 text-right whitespace-nowrap space-x-2">
                          <button
                            type="button"
                            onClick={() => navigate(`${adminBase}/tasks?memberId=${m.uid}`)}
                            className="text-xs font-medium text-indigo-600 hover:text-indigo-800"
                          >
                            Tasks
                          </button>
                          <button
                            type="button"
                            onClick={() => openAssignFor(m.uid)}
                            className="text-xs font-medium text-slate-600 hover:text-slate-900"
                          >
                            + Assign
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
          </RevealSection>

          {/* Charts */}
          <RevealSection delay={0.06}>
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200/80 p-5 shadow-xs">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    Member-Wise Task Breakdown
                  </h2>
                  <p className="text-xs text-slate-500">
                    Pending, processing, and completed tasks per team member
                  </p>
                </div>
              </div>
              <div className="h-64">
                {memberWorkload.length === 0 ? (
                  <div className="h-full flex items-center justify-center text-sm text-slate-400">
                    No member data available yet.
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={memberWorkload}
                      margin={{ top: 8, right: 8, left: -16, bottom: 0 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                      <XAxis dataKey="name" tick={{ fontSize: 11, fill: "#64748b" }} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "#64748b" }} />
                      <Tooltip
                        contentStyle={{
                          borderRadius: "12px",
                          borderColor: "#e2e8f0",
                          fontSize: "12px",
                        }}
                      />
                      <Bar dataKey="pending" name="Pending" stackId="a" fill="#F59E0B" />
                      <Bar dataKey="processing" name="Processing" stackId="a" fill="#3B82F6" />
                      <Bar
                        dataKey="completed"
                        name="Completed"
                        stackId="a"
                        fill="#10B981"
                        radius={[6, 6, 0, 0]}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-xs">
              <h2 className="text-sm font-semibold text-slate-900">Task Status Overview</h2>
              <p className="text-xs text-slate-500 mb-4">Current workload distribution</p>
              <div className="h-52 relative">
                {summary.totalTasks === 0 ? (
                  <div className="h-full flex items-center justify-center text-sm text-slate-400">
                    No tasks assigned yet.
                  </div>
                ) : (
                  <>
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={statusDistribution}
                          dataKey="value"
                          nameKey="name"
                          innerRadius={54}
                          outerRadius={82}
                          paddingAngle={3}
                        >
                          {statusDistribution.map((entry) => (
                            <Cell key={entry.name} fill={entry.color} />
                          ))}
                        </Pie>
                        <Tooltip
                          contentStyle={{
                            borderRadius: "12px",
                            borderColor: "#e2e8f0",
                            fontSize: "12px",
                          }}
                        />
                      </PieChart>
                    </ResponsiveContainer>
                    <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                      <span className="text-xl font-bold text-slate-900">
                        {completionPct}%
                      </span>
                      <span className="text-[11px] text-slate-500">Complete</span>
                    </div>
                  </>
                )}
              </div>
              <div className="flex justify-center gap-4 text-xs mt-1">
                {statusDistribution.map((item) => (
                  <div key={item.name} className="flex items-center gap-1.5 text-slate-600">
                    <span
                      className="w-2.5 h-2.5 rounded-full"
                      style={{ backgroundColor: item.color }}
                    />
                    {item.name}: <strong className="text-slate-900">{item.value}</strong>
                  </div>
                ))}
              </div>
            </div>
          </div>
          </RevealSection>

          {/* Latest Task Updates & Overdue Tasks */}
          <RevealSection delay={0.08}>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-100">
                <h2 className="text-base font-semibold text-slate-900">Latest Task Updates</h2>
                <p className="text-xs text-slate-500">
                  Recent work explanations submitted by team members
                </p>
              </div>
              <div className="divide-y divide-slate-100 max-h-96 overflow-y-auto">
                {recentUpdates.length === 0 ? (
                  <p className="p-8 text-sm text-center text-slate-400">
                    No progress updates submitted yet.
                  </p>
                ) : (
                  recentUpdates.map((upd) => (
                    <Link
                      key={upd.updateId}
                      to={`${adminBase}/tasks/${upd.taskId}`}
                      className="block p-4 hover:bg-slate-50/80 transition-colors"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-8 h-8 rounded-full bg-indigo-50 text-indigo-700 font-semibold text-[11px] flex items-center justify-center shrink-0">
                            {getInitials(upd.memberName)}
                          </div>
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-slate-900 truncate">
                              {upd.taskTitle}
                            </p>
                            <p className="text-xs text-indigo-600 font-medium">
                              {upd.memberName}
                            </p>
                          </div>
                        </div>
                        <StatusBadge status={upd.status} />
                      </div>
                      <p className="mt-2.5 text-xs text-slate-600 bg-slate-50 rounded-lg px-3 py-2 line-clamp-2">
                        {upd.explanation}
                      </p>
                      <div className="mt-2 flex items-center justify-between text-[11px] text-slate-400">
                        <span>Progress: {upd.progress}%</span>
                        <span>{formatDateTime(upd.submittedAt)}</span>
                      </div>
                    </Link>
                  ))
                )}
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">Overdue Tasks</h2>
                  <p className="text-xs text-slate-500">
                    Tasks past deadline requiring follow-up
                  </p>
                </div>
                {overdueTasks.length > 0 && (
                  <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-rose-50 text-rose-700 border border-rose-200">
                    {overdueTasks.length} overdue
                  </span>
                )}
              </div>
              <div className="divide-y divide-slate-100 max-h-96 overflow-y-auto">
                {overdueTasks.length === 0 ? (
                  <p className="p-8 text-sm text-center text-slate-400">
                    No overdue tasks right now. Great job!
                  </p>
                ) : (
                  overdueTasks.map((task) => (
                    <Link
                      key={task.taskId}
                      to={`${adminBase}/tasks/${task.taskId}`}
                      className="block p-4 hover:bg-slate-50/80 transition-colors"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="text-sm font-medium text-slate-900">{task.title}</p>
                          <p className="text-xs text-slate-500">
                            Assigned to{" "}
                            <strong className="text-slate-700">{task.assignedToName}</strong>
                          </p>
                        </div>
                        <StatusBadge status={task.status} isOverdue />
                      </div>
                      <div className="mt-3 flex items-center justify-between gap-4">
                        <div className="flex-1">
                          <ProgressBar value={task.progress} size="sm" />
                        </div>
                        <span className="text-xs font-medium text-rose-600 shrink-0">
                          Due {task.dueDate}
                        </span>
                      </div>
                    </Link>
                  ))
                )}
              </div>
            </div>
          </div>
          </RevealSection>
        </div>
      )}

      <AssignTaskModal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        members={allUsers.filter((u) => u.isActive !== false)}
        defaultMemberId={preselectedMember}
        onSaved={refresh}
      />
    </DashboardLayout>
  );
}
