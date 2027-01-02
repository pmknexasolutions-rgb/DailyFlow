import { createContext, useCallback, useContext, useMemo, useRef, useState } from "react";
import { AnimatePresence, m } from "framer-motion";
import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";

const ToastContext = createContext(null);

const TONES = {
  success: {
    classes: "border-emerald-200 bg-white text-slate-900 shadow-emerald-950/10",
    bar: "bg-emerald-500",
    iconClass: "text-emerald-600",
    Icon: CheckCircle2,
  },
  error: {
    classes: "border-rose-200 bg-white text-slate-900 shadow-rose-950/10",
    bar: "bg-rose-500",
    iconClass: "text-rose-600",
    Icon: AlertCircle,
  },
  info: {
    classes: "border-blue-200 bg-white text-slate-900 shadow-blue-950/10",
    bar: "bg-blue-600",
    iconClass: "text-blue-600",
    Icon: Info,
  },
};

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const idRef = useRef(0);

  const dismiss = useCallback((id) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const notify = useCallback(
    (message, type = "info", durationMs = 4000) => {
      const id = ++idRef.current;
      setToasts((prev) => [...prev.slice(-3), { id, message, type }]);
      if (durationMs > 0) {
        setTimeout(() => dismiss(id), durationMs);
      }
      return id;
    },
    [dismiss]
  );

  const api = useMemo(
    () => ({
      notify,
      success: (msg, ms) => notify(msg, "success", ms),
      error: (msg, ms) => notify(msg, "error", ms ?? 5500),
      info: (msg, ms) => notify(msg, "info", ms),
      dismiss,
    }),
    [notify, dismiss]
  );

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div
        aria-live="polite"
        aria-atomic="false"
        className="pointer-events-none fixed bottom-4 right-4 z-[80] flex w-[min(360px,calc(100vw-2rem))] flex-col gap-2.5"
      >
        <AnimatePresence initial={false}>
          {toasts.map((item) => {
            const cfg = TONES[item.type] || TONES.info;
            const Icon = cfg.Icon;
            return (
              <m.div
                key={item.id}
                layout
                initial={{ opacity: 0, y: 18, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 8, scale: 0.96 }}
                transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                className={`pointer-events-auto relative overflow-hidden rounded-xl border p-3.5 shadow-lg flex items-start gap-2.5 ${cfg.classes}`}
              >
                <span className={`absolute inset-y-0 left-0 w-1 ${cfg.bar}`} aria-hidden="true" />
                <Icon className={`w-4 h-4 shrink-0 mt-0.5 ml-1 ${cfg.iconClass}`} />
                <p className="text-xs sm:text-sm font-medium leading-snug flex-1">{item.message}</p>
                <button
                  type="button"
                  onClick={() => dismiss(item.id)}
                  aria-label="Dismiss notification"
                  className="rounded-md p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </m.div>
            );
          })}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (ctx) return ctx;
  return {
    notify: () => {},
    success: () => {},
    error: () => {},
    info: () => {},
    dismiss: () => {},
  };
}
