export function StatCard({ title, value, subtitle, icon: Icon, tone = "indigo" }) {
  const tones = {
    indigo: "bg-indigo-50 text-indigo-600 ring-1 ring-indigo-100",
    blue: "bg-blue-50 text-blue-600 ring-1 ring-blue-100",
    amber: "bg-amber-50 text-amber-600 ring-1 ring-amber-100",
    emerald: "bg-emerald-50 text-emerald-600 ring-1 ring-emerald-100",
    rose: "bg-rose-50 text-rose-600 ring-1 ring-rose-100",
    slate: "bg-slate-100 text-slate-700 ring-1 ring-slate-200/70",
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-xs hover:shadow-sm hover:border-slate-300/80 transition-all flex items-start justify-between gap-3">
      <div className="min-w-0">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 truncate">
          {title}
        </p>
        <p className="mt-2 text-2xl sm:text-3xl font-bold text-slate-900 tabular-nums tracking-tight">
          {value}
        </p>
        {subtitle && <p className="mt-1 text-xs text-slate-500 truncate">{subtitle}</p>}
      </div>
      {Icon && (
        <div className={`p-2.5 rounded-xl shrink-0 ${tones[tone] || tones.indigo}`}>
          <Icon className="w-5 h-5" />
        </div>
      )}
    </div>
  );
}
