import { useCallback, useEffect, useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import {
  AlertCircle,
  ArrowLeft,
  Calendar,
  Clock,
  MessageSquare,
  Send,
  User,
} from "lucide-react";
import { DashboardLayout } from "../layouts/DashboardLayout";
import { StatusBadge } from "../components/StatusBadge";
import { PriorityBadge } from "../components/PriorityBadge";
import { ProgressBar } from "../components/ProgressBar";
import { useAuth } from "../context/AuthContext";
import { isAdminRole } from "../components/ProtectedRoute";
import { tasksApi } from "../services/api";

function formatDateTime(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function TaskDetailPage() {
  const { taskId } = useParams();
  const location = useLocation();
  const { user } = useAuth();
  const isManager = isAdminRole(user?.role);
  const adminBase = location.pathname.startsWith("/manager") ? "/manager" : "/admin";
  const backPath = isManager ? `${adminBase}/tasks` : "/member";

  const [task, setTask] = useState(null);
  const [updates, setUpdates] = useState([]);
  const [feedback, setFeedback] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Member update form state
  const [status, setStatus] = useState("Pending");
  const [progress, setProgress] = useState(0);
  const [explanation, setExplanation] = useState("");
  const [blockers, setBlockers] = useState("");
  const [submittingUpdate, setSubmittingUpdate] = useState(false);
  const [updateMsg, setUpdateMsg] = useState("");

  // Manager feedback form state
  const [comment, setComment] = useState("");
  const [submittingFeedback, setSubmittingFeedback] = useState(false);

  const loadDetail = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await tasksApi.get(taskId);
      const t = res.data.task;
      setTask(t);
      setUpdates(res.data.updates || []);
      setFeedback(res.data.feedback || []);
      setStatus(t.status || "Pending");
      setProgress(t.progress ?? 0);
    } catch (err) {
      setError(err?.response?.data?.error || "Unable to load task details.");
    } finally {
      setLoading(false);
    }
  }, [taskId]);

  useEffect(() => {
    loadDetail();
  }, [loadDetail]);

  const handleStatusChange = (nextStatus) => {
    setStatus(nextStatus);
    if (nextStatus === "Completed") {
      setProgress(100);
    } else if (nextStatus === "Pending" && progress === 100) {
      setProgress(0);
    }
  };

  const handleSubmitUpdate = async (e) => {
    e.preventDefault();
    setSubmittingUpdate(true);
    setUpdateMsg("");
    setError("");
    try {
      await tasksApi.addUpdate(taskId, {
        status,
        progress: Number(progress),
        explanation,
        blockers,
      });
      setExplanation("");
      setBlockers("");
      setUpdateMsg("Progress update submitted!");
      await loadDetail();
    } catch (err) {
      setError(err?.response?.data?.error || "Failed to submit update.");
    } finally {
      setSubmittingUpdate(false);
    }
  };

  const handleSubmitFeedback = async (e) => {
    e.preventDefault();
    if (!comment.trim()) return;
    setSubmittingFeedback(true);
    try {
      await tasksApi.addFeedback(taskId, comment);
      setComment("");
      await loadDetail();
    } catch (err) {
      setError(err?.response?.data?.error || "Failed to post feedback.");
    } finally {
      setSubmittingFeedback(false);
    }
  };

  const isAssignee = task?.assignedTo === user?.uid;

  return (
    <DashboardLayout
      title={task ? task.title : "Task Details"}
      subtitle={isManager ? "Monitor member explanations & add feedback" : "Update My Task"}
      action={
        <Link
          to={backPath}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs sm:text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          <ArrowLeft className="w-4 h-4" />
          Back
        </Link>
      }
    >
      {loading ? (
        <div className="py-20 flex justify-center">
          <div className="w-8 h-8 border-2 border-indigo-600 border-t-transparent rounded-full animate-spin" />
        </div>
      ) : error && !task ? (
        <div className="rounded-xl bg-rose-50 border border-rose-200 p-4 text-sm text-rose-700">
          {error}
        </div>
      ) : (
        task && (
          <div className="space-y-6">
            {error && (
              <div className="rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 text-sm text-rose-700">
                {error}
              </div>
            )}

            {/* Task Overview Card */}
            <div className="bg-white rounded-xl border border-slate-200/80 p-6 shadow-xs">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-xl font-bold text-slate-900">{task.title}</h2>
                    <StatusBadge status={task.status} isOverdue={task.isOverdue} />
                    <PriorityBadge priority={task.priority} />
                  </div>
                  <p className="text-sm text-slate-600 pt-1">{task.description}</p>
                </div>
              </div>

              {task.instructions && (
                <div className="mt-4 rounded-lg bg-indigo-50/70 border border-indigo-100 p-3.5 text-sm text-indigo-950">
                  <span className="font-semibold">Manager Instructions: </span>
                  {task.instructions}
                </div>
              )}

              <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 pt-4 border-t border-slate-100 text-sm">
                <div className="flex items-center gap-2 text-slate-600">
                  <User className="w-4 h-4 text-slate-400" />
                  <span>
                    Member: <strong className="text-slate-900">{task.assignedToName}</strong>
                  </span>
                </div>
                <div className="flex items-center gap-2 text-slate-600">
                  <Calendar className="w-4 h-4 text-slate-400" />
                  <span>
                    Assigned: <strong className="text-slate-900">{task.assignedDate}</strong>
                  </span>
                </div>
                <div className="flex items-center gap-2 text-slate-600">
                  <Clock className="w-4 h-4 text-slate-400" />
                  <span>
                    Deadline: <strong className="text-slate-900">{task.dueDate}</strong>
                  </span>
                </div>
                <div>
                  <ProgressBar value={task.progress} />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Left Column: Member Update Form OR Manager Feedback Form */}
              <div className="lg:col-span-5 space-y-6">
                {isAssignee && (
                  <div className="bg-white rounded-xl border border-slate-200/80 p-6 shadow-xs">
                    <h3 className="text-base font-semibold text-slate-900 mb-1">
                      Update My Task
                    </h3>
                    <p className="text-xs text-slate-500 mb-4">
                      Update Date: {new Date().toISOString().slice(0, 10)}
                    </p>

                    {updateMsg && (
                      <div className="mb-4 rounded-lg bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 text-sm text-emerald-700">
                        {updateMsg}
                      </div>
                    )}

                    <form onSubmit={handleSubmitUpdate} className="space-y-4">
                      <div>
                        <label className="block text-sm font-medium text-slate-700 mb-2">
                          Current Status
                        </label>
                        <div className="grid grid-cols-3 gap-2">
                          {["Pending", "Processing", "Completed"].map((option) => (
                            <button
                              key={option}
                              type="button"
                              onClick={() => handleStatusChange(option)}
                              className={`py-2 px-3 rounded-lg border text-xs font-semibold transition-colors ${
                                status === option
                                  ? "border-indigo-600 bg-indigo-50 text-indigo-700"
                                  : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                              }`}
                            >
                              {option}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <label className="text-sm font-medium text-slate-700">
                            Task Progress
                          </label>
                          <span className="text-sm font-bold text-indigo-600 tabular-nums">
                            {progress}%
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={100}
                          step={5}
                          value={progress}
                          onChange={(e) => setProgress(Number(e.target.value))}
                          className="w-full accent-indigo-600"
                        />
                        <div className="mt-2 flex items-center gap-1.5">
                          {[0, 25, 50, 75, 100].map((pct) => (
                            <button
                              key={pct}
                              type="button"
                              onClick={() => {
                                setProgress(pct);
                                if (pct === 100) setStatus("Completed");
                                else if (pct > 0 && status === "Pending") setStatus("Processing");
                                else if (pct === 0) setStatus("Pending");
                              }}
                              className={`flex-1 py-1 rounded-lg text-xs font-medium border transition-colors ${
                                progress === pct
                                  ? "bg-indigo-600 text-white border-indigo-600"
                                  : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
                              }`}
                            >
                              {pct}%
                            </button>
                          ))}
                        </div>
                      </div>

                      <div>
                        <label className="block text-sm font-medium text-slate-700 mb-1">
                          Work Explanation
                        </label>
                        <textarea
                          required
                          rows={3}
                          placeholder="Completed the login UI and connected the form validation. Working on API integration."
                          value={explanation}
                          onChange={(e) => setExplanation(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                        />
                      </div>

                      <div>
                        <label className="block text-sm font-medium text-slate-700 mb-1">
                          Problems or Blockers (Optional)
                        </label>
                        <textarea
                          rows={2}
                          placeholder="Any challenges, dependencies, or questions..."
                          value={blockers}
                          onChange={(e) => setBlockers(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                        />
                      </div>

                      <button
                        type="submit"
                        disabled={submittingUpdate}
                        className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-indigo-600 py-2.5 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-60"
                      >
                        <Send className="w-4 h-4" />
                        {submittingUpdate ? "Submitting..." : "Submit Progress Update"}
                      </button>
                    </form>
                  </div>
                )}

                {isManager && (
                  <div className="bg-white rounded-xl border border-slate-200/80 p-6 shadow-xs">
                    <div className="flex items-center gap-2 mb-3">
                      <MessageSquare className="w-4 h-4 text-indigo-600" />
                      <h3 className="text-base font-semibold text-slate-900">
                        Add Manager Feedback
                      </h3>
                    </div>
                    <form onSubmit={handleSubmitFeedback} className="space-y-3">
                      <textarea
                        required
                        rows={3}
                        placeholder="Provide guidance, review notes, or approval remarks..."
                        value={comment}
                        onChange={(e) => setComment(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                      />
                      <button
                        type="submit"
                        disabled={submittingFeedback}
                        className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-indigo-600 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-60"
                      >
                        <Send className="w-4 h-4" />
                        {submittingFeedback ? "Sending..." : "Post Feedback"}
                      </button>
                    </form>
                  </div>
                )}

                {/* Feedback List */}
                <div className="bg-white rounded-xl border border-slate-200/80 p-6 shadow-xs">
                  <h3 className="text-sm font-semibold text-slate-900 mb-3">
                    Manager Feedback ({feedback.length})
                  </h3>
                  {feedback.length === 0 ? (
                    <p className="text-xs text-slate-400">No manager remarks yet.</p>
                  ) : (
                    <div className="space-y-3">
                      {feedback.map((fb) => (
                        <div
                          key={fb.feedbackId}
                          className="rounded-lg bg-slate-50 border border-slate-100 p-3"
                        >
                          <p className="text-sm text-slate-800">{fb.comment}</p>
                          <p className="mt-1.5 text-[11px] text-slate-400">
                            {fb.managerName} · {formatDateTime(fb.createdAt)}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Right Column: Progress History Timeline */}
              <div className="lg:col-span-7 bg-white rounded-xl border border-slate-200/80 p-6 shadow-xs">
                <h3 className="text-base font-semibold text-slate-900 mb-1">
                  Progress History & Explanations ({updates.length})
                </h3>
                <p className="text-xs text-slate-500 mb-5">
                  Chronological log of all status and progress submissions
                </p>

                {updates.length === 0 ? (
                  <div className="py-12 text-center text-sm text-slate-400">
                    No updates have been submitted for this task yet.
                  </div>
                ) : (
                  <div className="space-y-4">
                    {updates.map((upd) => (
                      <div
                        key={upd.updateId}
                        className="rounded-xl border border-slate-200/80 p-4 bg-slate-50/40"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <StatusBadge status={upd.status} />
                            <span className="text-xs font-semibold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded">
                              {upd.progress}% complete
                            </span>
                          </div>
                          <span className="text-xs text-slate-400">
                            {formatDateTime(upd.submittedAt)}
                          </span>
                        </div>
                        <p className="mt-3 text-sm text-slate-800">{upd.explanation}</p>
                        {upd.blockers && (
                          <div className="mt-2.5 flex items-start gap-2 rounded-lg bg-rose-50 border border-rose-100 px-3 py-2 text-xs text-rose-800">
                            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                            <span>
                              <strong>Blockers:</strong> {upd.blockers}
                            </span>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )
      )}
    </DashboardLayout>
  );
}
