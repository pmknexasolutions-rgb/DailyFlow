import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ExternalLink, Send, X } from "lucide-react";
import { tasksApi } from "../services/api";
import { PriorityBadge } from "./PriorityBadge";

const PRESETS = [0, 25, 50, 75, 100];

export function QuickUpdateModal({ task, isOpen, onClose, onSaved }) {
  const [status, setStatus] = useState("Pending");
  const [progress, setProgress] = useState(0);
  const [explanation, setExplanation] = useState("");
  const [blockers, setBlockers] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!isOpen || !task) return;
    setError("");
    setStatus(task.status || "Pending");
    setProgress(task.progress ?? 0);
    setExplanation("");
    setBlockers("");
  }, [isOpen, task]);

  if (!isOpen || !task) return null;

  const handleStatusChange = (nextStatus) => {
    setStatus(nextStatus);
    if (nextStatus === "Completed") {
      setProgress(100);
    } else if (nextStatus === "Processing" && progress === 0) {
      setProgress(25);
    } else if (nextStatus === "Pending" && progress === 100) {
      setProgress(0);
    }
  };

  const handlePreset = (pct) => {
    setProgress(pct);
    if (pct === 100) setStatus("Completed");
    else if (pct > 0 && status === "Pending") setStatus("Processing");
    else if (pct === 0) setStatus("Pending");
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      await tasksApi.addUpdate(task.taskId, {
        status,
        progress: Number(progress),
        explanation,
        blockers,
      });
      onSaved?.();
      onClose();
    } catch (err) {
      setError(err?.response?.data?.error || "Failed to submit update.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
      <div className="w-full max-w-lg rounded-2xl bg-white border border-slate-200 shadow-xl overflow-hidden">
        <div className="flex items-start justify-between gap-3 px-6 py-4 border-b border-slate-100 bg-slate-50/70">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-indigo-600">
                Update My Task
              </span>
              <PriorityBadge priority={task.priority} />
            </div>
            <h2 className="mt-1 text-base font-semibold text-slate-900 truncate">
              {task.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-200/60"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4 max-h-[82vh] overflow-y-auto">
          {error && (
            <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-sm text-rose-700">
              {error}
            </div>
          )}

          <div className="rounded-xl bg-slate-50 border border-slate-200/70 p-3.5 text-xs text-slate-600">
            <p className="text-slate-800 font-medium">{task.description}</p>
            <div className="mt-2 flex flex-wrap gap-3 text-[11px] text-slate-500">
              <span>Assigned: {task.assignedDate}</span>
              <span>Deadline: {task.dueDate}</span>
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-2">
              Current Status
            </label>
            <div className="grid grid-cols-3 gap-2">
              {["Pending", "Processing", "Completed"].map((option) => {
                const active = status === option;
                const activeStyle =
                  option === "Completed"
                    ? "border-emerald-600 bg-emerald-50 text-emerald-700"
                    : option === "Processing"
                    ? "border-blue-600 bg-blue-50 text-blue-700"
                    : "border-amber-500 bg-amber-50 text-amber-700";
                return (
                  <button
                    key={option}
                    type="button"
                    onClick={() => handleStatusChange(option)}
                    className={`py-2 px-3 rounded-xl border text-xs font-semibold transition-all ${
                      active
                        ? activeStyle
                        : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                    }`}
                  >
                    {option}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-sm font-medium text-slate-700">Task Progress</label>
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
              onChange={(e) => handlePreset(Number(e.target.value))}
              className="w-full accent-indigo-600"
            />
            <div className="mt-2 flex items-center gap-1.5">
              {PRESETS.map((pct) => (
                <button
                  key={pct}
                  type="button"
                  onClick={() => handlePreset(pct)}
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
              placeholder="Explain what you completed and what you are working on next..."
              value={explanation}
              onChange={(e) => setExplanation(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">
              Problems or Blockers (Optional)
            </label>
            <textarea
              rows={2}
              placeholder="Any blockers or support needed..."
              value={blockers}
              onChange={(e) => setBlockers(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            />
          </div>

          <div className="flex items-center justify-between pt-3 border-t border-slate-100">
            <Link
              to={`/member/tasks/${task.taskId}`}
              className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:text-indigo-800"
            >
              Full history & feedback
              <ExternalLink className="w-3.5 h-3.5" />
            </Link>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-60"
              >
                <Send className="w-4 h-4" />
                {submitting ? "Saving..." : "Submit Update"}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
