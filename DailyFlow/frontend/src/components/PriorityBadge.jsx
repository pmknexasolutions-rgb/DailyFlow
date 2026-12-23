const PRIORITY_STYLES = {
  Low: "bg-slate-100 text-slate-700 border-slate-200",
  Medium: "bg-orange-50 text-orange-700 border-orange-200",
  High: "bg-rose-50 text-rose-700 border-rose-200",
};

export function PriorityBadge({ priority }) {
  const classes = PRIORITY_STYLES[priority] || PRIORITY_STYLES.Medium;
  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 rounded-md text-xs font-medium border ${classes}`}
    >
      {priority || "Medium"}
    </span>
  );
}
