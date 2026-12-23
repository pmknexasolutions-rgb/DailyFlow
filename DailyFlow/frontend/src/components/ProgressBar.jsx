export function ProgressBar({ value = 0, showLabel = true, size = "md" }) {
  const clamped = Math.max(0, Math.min(100, Number(value) || 0));
  const barColor =
    clamped === 100
      ? "bg-emerald-500"
      : clamped >= 50
      ? "bg-gradient-to-r from-indigo-600 to-blue-500"
      : clamped > 0
      ? "bg-blue-500"
      : "bg-slate-300";

  const heightClass = size === "sm" ? "h-2" : "h-2.5";

  return (
    <div className="flex items-center gap-2.5 w-full">
      <div className={`flex-1 bg-slate-100 rounded-full overflow-hidden ${heightClass}`}>
        <div
          className={`${barColor} ${heightClass} rounded-full transition-all duration-300`}
          style={{ width: `${clamped}%` }}
        />
      </div>
      {showLabel && (
        <span className="text-xs font-semibold text-slate-700 tabular-nums w-9 text-right">
          {clamped}%
        </span>
      )}
    </div>
  );
}
