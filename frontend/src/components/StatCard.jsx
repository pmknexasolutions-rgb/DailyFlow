import { AnimatedNumber } from "./motion";

const TONES = {
  indigo: {
    icon: "bg-indigo-50 text-indigo-600 ring-1 ring-indigo-100",
    accent: "linear-gradient(90deg, #063d82, #176bcc)",
  },
  blue: {
    icon: "bg-blue-50 text-blue-600 ring-1 ring-blue-100",
    accent: "linear-gradient(90deg, #0b5bc4, #38bdf8)",
  },
  amber: {
    icon: "bg-amber-50 text-amber-600 ring-1 ring-amber-100",
    accent: "linear-gradient(90deg, #d97706, #fbbf24)",
  },
  emerald: {
    icon: "bg-emerald-50 text-emerald-600 ring-1 ring-emerald-100",
    accent: "linear-gradient(90deg, #047857, #34d399)",
  },
  rose: {
    icon: "bg-rose-50 text-rose-600 ring-1 ring-rose-100",
    accent: "linear-gradient(90deg, #be123c, #fb7185)",
  },
  slate: {
    icon: "bg-slate-100 text-slate-700 ring-1 ring-slate-200/70",
    accent: "linear-gradient(90deg, #334155, #64748b)",
  },
};

export function StatCard({ title, value, subtitle, icon: Icon, tone = "indigo" }) {
  const palette = TONES[tone] || TONES.indigo;

  return (
    <div
      className="kpi-card bg-white rounded-2xl border border-slate-200/80 p-5 shadow-xs flex items-start justify-between gap-3 h-full"
      style={{ "--kpi-accent": palette.accent }}
    >
      <div className="min-w-0">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 truncate">
          {title}
        </p>
        <p className="mt-2 text-2xl sm:text-3xl font-bold text-[#0b264a] tabular-nums tracking-tight">
          <AnimatedNumber value={value} />
        </p>
        {subtitle && <p className="mt-1 text-xs text-slate-500 truncate">{subtitle}</p>}
      </div>
      {Icon && (
        <div className={`kpi-icon p-2.5 rounded-xl shrink-0 ${palette.icon}`}>
          <Icon className="w-5 h-5" />
        </div>
      )}
    </div>
  );
}
