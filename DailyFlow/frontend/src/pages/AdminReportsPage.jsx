import { useCallback, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import {
  Activity,
  Calendar,
  CheckCircle2,
  Download,
  ListTodo,
  RefreshCw,
  TrendingUp,
  Users,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { DashboardLayout } from "../layouts/DashboardLayout";
import { StatCard } from "../components/StatCard";
import { StatusBadge } from "../components/StatusBadge";
import { ProgressBar } from "../components/ProgressBar";
import { DashboardSkeleton } from "../components/Skeleton";
import { RevealSection, StaggerGrid, StaggerItem } from "../components/motion";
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

export function AdminReportsPage() {
  const location = useLocation();
  const adminBase = location.pathname.startsWith("/manager") ? "/manager" : "/admin";
  const [period, setPeriod] = useState("daily");
  const [refDate, setRefDate] = useState(() => new Date().toISOString().slice(0, 10));

  const fetchReport = useCallback(async () => {
    const res = await dashboardApi.reports({ period, date: refDate });
    return res.data;
  }, [period, refDate]);

  const { data, loading, refreshing, error, refresh } = useAutoRefresh(
    fetchReport,
    60000
  );

  const summary = data?.summary || {
    tasksAssigned: 0,
    tasksDue: 0,
    tasksCompleted: 0,
    updatesSubmitted: 0,
    activeMembersCount: 0,
    overdueTasks: 0,
    completionRate: 0,
  };
  const dailyTrend = data?.dailyTrend || [];
  const memberActivity = data?.memberActivity || [];
  const activityFeed = data?.activityFeed || [];

  const exportCsv = () => {
    const headers = [
      "Member Name",
      "Email",
      "Role",
      "Assigned",
      "Pending",
      "Processing",
      "Completed",
      "Overdue",
      "Updates In Period",
      "Avg Progress (%)",
      "Latest Explanation",
    ];
    const rows = memberActivity.map((m) => [
      m.name,
      m.email,
      m.role,
      m.tasksAssigned,
      m.pending,
      m.processing,
      m.completed,
      m.overdue,
      m.updatesCount,
      m.avgProgress,
      `"${(m.latestExplanation || "").replace(/"/g, '""')}"`,
    ]);
    const csv = [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `dailyflow-${period}-report-${refDate}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <DashboardLayout
      title="Daily, Weekly & Monthly Reports"
      subtitle={
        data
          ? `Showing ${data.period} report (${data.startDate} to ${data.endDate})`
          : "Track team activity, progress updates, and completion rates"
      }
      action={
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={refresh}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs sm:text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className={`w-4 h-4 ${refreshing ? "animate-spin" : ""}`} />
            <span className="hidden sm:inline">Refresh</span>
          </button>
          <button
            type="button"
            onClick={exportCsv}
            disabled={!memberActivity.length}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs sm:text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            <Download className="w-4 h-4" />
            Export CSV
          </button>
        </div>
      }
    >
      {/* Controls */}
      <div className="bg-white rounded-xl border border-slate-200/80 p-4 mb-6 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="inline-flex items-center gap-1 bg-slate-100 p-1 rounded-lg self-start">
          {[
            { id: "daily", label: "Daily Report" },
            { id: "weekly", label: "Weekly Report" },
            { id: "monthly", label: "Monthly Report" },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setPeriod(tab.id)}
              className={`px-3.5 py-1.5 rounded-md text-xs sm:text-sm font-medium transition-colors ${
                period === tab.id
                  ? "bg-white text-indigo-600 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <Calendar className="w-4 h-4 text-slate-400" />
          <span className="text-xs font-medium text-slate-600">Reference Date:</span>
          <input
            type="date"
            value={refDate}
            onChange={(e) => setRefDate(e.target.value)}
            className="rounded-lg border border-slate-200 px-3 py-1.5 text-sm focus:border-indigo-500 focus:outline-none"
          />
        </div>
      </div>

      {error && (
        <div className="mb-6 rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 text-sm text-rose-700">
          {error}
        </div>
      )}

      {loading && !data ? (
        <DashboardSkeleton cards={6} />
      ) : (
        <div className="space-y-6">
          {/* KPI Summary */}
          <StaggerGrid className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4">
            <StaggerItem>
            <StatCard
              title="Tasks Assigned"
              value={summary.tasksAssigned}
              subtitle="In selected period"
              icon={ListTodo}
              tone="indigo"
            />
            </StaggerItem>
            <StaggerItem>
            <StatCard
              title="Tasks Due"
              value={summary.tasksDue}
              subtitle="In selected period"
              icon={Calendar}
              tone="amber"
            />
            </StaggerItem>
            <StaggerItem>
            <StatCard
              title="Completed"
              value={summary.tasksCompleted}
              subtitle="Finished in period"
              icon={CheckCircle2}
              tone="emerald"
            />
            </StaggerItem>
            <StaggerItem>
            <StatCard
              title="Daily Updates"
              value={summary.updatesSubmitted}
              subtitle="Progress logs"
              icon={Activity}
              tone="blue"
            />
            </StaggerItem>
            <StaggerItem>
            <StatCard
              title="Active Members"
              value={summary.activeMembersCount}
              subtitle="Submitted updates"
              icon={Users}
              tone="slate"
            />
            </StaggerItem>
            <StaggerItem>
            <StatCard
              title="Completion Rate"
              value={`${summary.completionRate}%`}
              subtitle={`${summary.overdueTasks} overdue total`}
              icon={TrendingUp}
              tone="emerald"
            />
            </StaggerItem>
          </StaggerGrid>

          {/* Trend Chart */}
          <RevealSection className="bg-white rounded-xl border border-slate-200/80 p-5 shadow-xs card-hover">
            <h2 className="text-sm font-semibold text-slate-900">Activity Trend</h2>
            <p className="text-xs text-slate-500 mb-4">
              Updates submitted, tasks assigned, and tasks completed per day
            </p>
            <div className="h-64">
              {dailyTrend.length === 0 ? (
                <div className="h-full flex items-center justify-center text-sm text-slate-400">
                  No trend data for this period.
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={dailyTrend} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: "#64748b" }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "#64748b" }} />
                    <Tooltip />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Bar dataKey="updates" name="Updates Submitted" fill="#4F46E5" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="assigned" name="Tasks Assigned" fill="#3B82F6" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="completed" name="Completed" fill="#10B981" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>
          </RevealSection>

          {/* Member Activity Table */}
          <RevealSection delay={0.05} className="bg-white rounded-xl border border-slate-200/80 shadow-xs overflow-hidden card-hover">
            <div className="px-5 py-4 border-b border-slate-100">
              <h2 className="text-base font-semibold text-slate-900">
                Member Activity & Completion Breakdown
              </h2>
              <p className="text-xs text-slate-500">
                Monitor each member&apos;s tasks, period updates, and latest explanation
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase text-slate-500 border-b border-slate-100">
                  <tr>
                    <th className="px-5 py-3 font-medium">Member</th>
                    <th className="px-3 py-3 font-medium text-center">Assigned</th>
                    <th className="px-3 py-3 font-medium text-center">Pending</th>
                    <th className="px-3 py-3 font-medium text-center">Processing</th>
                    <th className="px-3 py-3 font-medium text-center">Completed</th>
                    <th className="px-3 py-3 font-medium text-center">Period Updates</th>
                    <th className="px-4 py-3 font-medium min-w-[140px]">Avg Progress</th>
                    <th className="px-5 py-3 font-medium">Latest Explanation</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {memberActivity.map((m) => (
                    <tr key={m.uid} className="hover:bg-slate-50/70">
                      <td className="px-5 py-3.5">
                        <div className="font-medium text-slate-900">{m.name}</div>
                        <div className="text-xs text-slate-500">{m.email}</div>
                      </td>
                      <td className="px-3 py-3.5 text-center font-medium">{m.tasksAssigned}</td>
                      <td className="px-3 py-3.5 text-center text-amber-700">{m.pending}</td>
                      <td className="px-3 py-3.5 text-center text-blue-700">{m.processing}</td>
                      <td className="px-3 py-3.5 text-center text-emerald-700">{m.completed}</td>
                      <td className="px-3 py-3.5 text-center">
                        <span className="inline-block px-2 py-0.5 rounded-full text-xs font-semibold bg-indigo-50 text-indigo-700">
                          {m.updatesCount}
                        </span>
                      </td>
                      <td className="px-4 py-3.5">
                        <ProgressBar value={m.avgProgress} size="sm" />
                      </td>
                      <td className="px-5 py-3.5 max-w-xs">
                        {m.latestExplanation ? (
                          <div>
                            <p className="text-xs text-slate-700 line-clamp-2">
                              {m.latestExplanation}
                            </p>
                            <span className="text-[11px] text-slate-400">
                              {formatDateTime(m.lastActivityAt)}
                            </span>
                          </div>
                        ) : (
                          <span className="text-xs text-slate-400">No update in period</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </RevealSection>

          {/* Activity Feed in Period */}
          <RevealSection delay={0.08} className="bg-white rounded-xl border border-slate-200/80 shadow-xs overflow-hidden card-hover">
            <div className="px-5 py-4 border-b border-slate-100">
              <h2 className="text-base font-semibold text-slate-900">
                Daily Activity Explanations ({activityFeed.length})
              </h2>
              <p className="text-xs text-slate-500">
                All progress updates submitted between {data?.startDate} and {data?.endDate}
              </p>
            </div>
            <div className="divide-y divide-slate-100 max-h-96 overflow-y-auto">
              {activityFeed.length === 0 ? (
                <p className="p-8 text-sm text-center text-slate-400">
                  No member updates recorded in this period.
                </p>
              ) : (
                activityFeed.map((upd) => (
                  <Link
                    key={upd.updateId}
                    to={`${adminBase}/tasks/${upd.taskId}`}
                    className="block p-4 hover:bg-slate-50 transition-colors"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="text-sm font-semibold text-slate-900">
                          {upd.memberName}
                        </span>
                        <span className="text-xs text-slate-400 mx-2">·</span>
                        <span className="text-sm font-medium text-indigo-600">
                          {upd.taskTitle}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <StatusBadge status={upd.status} />
                        <span className="text-xs font-semibold text-slate-700">
                          {upd.progress}%
                        </span>
                      </div>
                    </div>
                    <p className="mt-2 text-xs sm:text-sm text-slate-700">{upd.explanation}</p>
                    {upd.blockers && (
                      <p className="mt-1 text-xs text-rose-600">
                        Blockers: {upd.blockers}
                      </p>
                    )}
                    <p className="mt-1.5 text-[11px] text-slate-400">
                      {formatDateTime(upd.submittedAt)}
                    </p>
                  </Link>
                ))
              )}
            </div>
          </RevealSection>
        </div>
      )}
    </DashboardLayout>
  );
}
