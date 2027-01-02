import { AlertTriangle, CheckCircle2, Clock, Loader2 } from "lucide-react";

const STATUS_STYLES = {
  Pending: {
    classes: "bg-amber-50 text-amber-700 border-amber-200",
    dot: "bg-amber-500",
    icon: Clock,
    label: "Pending",
  },
  Processing: {
    classes: "bg-blue-50 text-blue-700 border-blue-200",
    dot: "bg-blue-600 pulse-dot",
    icon: Loader2,
    label: "Processing",
  },
  Completed: {
    classes: "bg-emerald-50 text-emerald-700 border-emerald-200",
    dot: "bg-emerald-500",
    icon: CheckCircle2,
    label: "Completed",
  },
};

export function StatusBadge({ status, isOverdue = false }) {
  const config = STATUS_STYLES[status] || STATUS_STYLES.Pending;
  const Icon = config.icon;

  return (
    <span className="inline-flex items-center gap-1.5 flex-wrap">
      <span
        title={`Status: ${config.label}`}
        className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium border ${config.classes}`}
      >
        <span className={`w-1.5 h-1.5 rounded-full ${config.dot}`} aria-hidden="true" />
        <Icon className="w-3 h-3" />
        {config.label}
      </span>
      {isOverdue && status !== "Completed" && (
        <span
          title="Task is past its due date"
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-rose-50 text-rose-700 border border-rose-200"
        >
          <AlertTriangle className="w-3 h-3" />
          Overdue
        </span>
      )}
    </span>
  );
}
