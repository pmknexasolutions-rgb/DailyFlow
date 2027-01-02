import { m } from "framer-motion";
import { CheckCircle2, FolderKanban, ShieldCheck } from "lucide-react";

export function PMK() {
  return (
    <span className="pmk">
      <img src="/pmk.jpeg" alt="PMK Nexa Solutions" decoding="async" />
    </span>
  );
}

export function AccessLayout({ title, subtitle, children }) {
  return (
    <main className="access">
      <aside className="brand-art" aria-label="DailyFlow">
        <div>
          <div className="flex items-center justify-between">
            <div className="wordmark">
              DailyFlow<span>.</span>
            </div>
            <span className="hidden xl:inline-flex items-center gap-1.5 rounded-full bg-white/10 border border-white/20 px-3 py-1 text-[11px] font-semibold tracking-wide text-blue-50">
              <span className="w-1.5 h-1.5 rounded-full bg-[#8ee86b] pulse-dot" />
              Enterprise ERP
            </span>
          </div>

          <m.h2
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
          >
            One place for
            <br />
            your team’s
            <br />
            <em>daily work.</em>
          </m.h2>

          <m.p
            className="brand-art-caption"
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.55, delay: 0.12, ease: [0.22, 1, 0.36, 1] }}
          >
            Unified operations across HR, attendance, accounting, projects, and daily execution
            for PMK Nexa Solutions.
          </m.p>
        </div>

        <div className="brand-floating-chips" aria-hidden="true">
          <div className="brand-chip float-slow">
            <CheckCircle2 className="w-3.5 h-3.5 text-[#9dea77]" />
            Real-time Task Flow
          </div>
          <div className="brand-chip float-alt">
            <FolderKanban className="w-3.5 h-3.5 text-sky-300" />
            Projects &amp; Accounting
          </div>
          <div className="brand-chip float-slow" style={{ animationDelay: "1.2s" }}>
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-300" />
            Role-Based Security
          </div>
        </div>

        {/* Subtle GPU floating ambient orbs */}
        <span
          aria-hidden="true"
          className="brand-orb float-alt w-48 h-48 -top-12 right-10 bg-sky-400/18"
        />
        <span
          aria-hidden="true"
          className="brand-orb float-slow w-36 h-36 bottom-16 right-1/4 bg-emerald-300/16"
        />

        <div aria-hidden="true" className="sweep">
          {Array.from({ length: 30 }, (_, i) => (
            <i key={i} style={{ "--i": i }} />
          ))}
        </div>
      </aside>

      <section className="access-panel">
        <m.div
          className="access-body"
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.42, ease: [0.22, 1, 0.36, 1] }}
        >
          <div className="access-logo">
            <PMK />
            <strong>DailyFlow</strong>
          </div>
          <h1>{title}</h1>
          <p className="mb-7 mt-2 text-sm text-slate-500">{subtitle}</p>
          {children}
        </m.div>
      </section>
    </main>
  );
}
