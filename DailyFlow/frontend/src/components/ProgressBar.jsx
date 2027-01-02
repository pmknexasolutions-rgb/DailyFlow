export function ProgressBar({ value = 0, showLabel = true, size = "md" }) {
  const clamped = Math.max(0, Math.min(100, Number(value) || 0));
  const barColor =
    clamped === 100
      ? "bg-gradient-to-r from-emerald-500 to-green-500"
      : clamped >= 50
      ? "bg-gradient-to-r from-[#0755ae] to-[#1f8de2]"
      : clamped > 0
      ? "bg-blue-500"
      : "bg-slate-300";

  const heightClass = size === "sm" ? "h-2" : "h-2.5";

  return (
    <div className="flex items-center gap-2.5 w-full">
      <div
        className={`flex-1 bg-slate-100 rounded-full overflow-hidden ${heightClass}`}
        role="progressbar"
        aria-valuenow={clamped}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div
          className={`${barColor} ${heightClass} rounded-full transition-all duration-500 ease-out`}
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
