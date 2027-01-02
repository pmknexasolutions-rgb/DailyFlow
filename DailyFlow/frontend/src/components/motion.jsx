import { useEffect, useRef, useState } from "react";
import { AnimatePresence, m, useScroll, useSpring } from "framer-motion";

const EASE_ENTER = [0.22, 1, 0.36, 1];

/**
 * Thin GPU-accelerated top scroll progress indicator.
 */
export function ScrollProgressBar() {
  const { scrollYProgress } = useScroll();
  const scaleX = useSpring(scrollYProgress, {
    stiffness: 220,
    damping: 32,
    restDelta: 0.001,
  });

  return (
    <m.div
      aria-hidden="true"
      className="scroll-progress-bar"
      style={{ scaleX, transformOrigin: "0% 50%" }}
    />
  );
}

/**
 * Fade-in and slide-up section reveal triggered when entering the viewport.
 * Uses amount: "some" so tall sections on mobile always become visible.
 */
export function RevealSection({ children, className = "", delay = 0, y = 16 }) {
  return (
    <m.div
      className={className}
      initial={{ opacity: 0, y }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: "some" }}
      transition={{ duration: 0.42, delay, ease: EASE_ENTER }}
    >
      {children}
    </m.div>
  );
}

/**
 * Container that staggers entrance animations of direct StaggerItem children.
 */
export function StaggerGrid({ children, className = "", stagger = 0.055 }) {
  return (
    <m.div
      className={className}
      initial="hidden"
      animate="visible"
      variants={{
        hidden: {},
        visible: { transition: { staggerChildren: stagger, delayChildren: 0.03 } },
      }}
    >
      {children}
    </m.div>
  );
}

export function StaggerItem({ children, className = "" }) {
  return (
    <m.div
      className={className}
      variants={{
        hidden: { opacity: 0, y: 12 },
        visible: {
          opacity: 1,
          y: 0,
          transition: { duration: 0.34, ease: EASE_ENTER },
        },
      }}
    >
      {children}
    </m.div>
  );
}

/**
 * Smooth page entrance transition without reloading the document.
 */
export function PageTransition({ children, transitionKey, className = "" }) {
  return (
    <m.div
      key={transitionKey}
      className={className}
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.24, ease: EASE_ENTER }}
    >
      {children}
    </m.div>
  );
}

/**
 * Smooth GPU-friendly modal backdrop & panel powered by AnimatePresence.
 */
export function AnimatedModal({
  isOpen,
  onClose,
  children,
  maxWidthClass = "max-w-lg",
  zIndexClass = "z-50",
}) {
  return (
    <AnimatePresence>
      {isOpen && (
        <m.div
          className={`fixed inset-0 ${zIndexClass} flex items-center justify-center bg-slate-900/45 backdrop-blur-[2px] p-4`}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) onClose?.();
          }}
        >
          <m.div
            role="dialog"
            aria-modal="true"
            className={`w-full ${maxWidthClass} rounded-2xl bg-white border border-slate-200/90 shadow-2xl overflow-hidden`}
            initial={{ opacity: 0, scale: 0.96, y: 14 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 8 }}
            transition={{ duration: 0.22, ease: EASE_ENTER }}
          >
            {children}
          </m.div>
        </m.div>
      )}
    </AnimatePresence>
  );
}

/**
 * Animated integer counter for KPI cards (respects prefers-reduced-motion).
 */
export function AnimatedNumber({ value, duration = 650, className = "" }) {
  const numeric = typeof value === "number" && Number.isFinite(value) ? value : null;
  const [display, setDisplay] = useState(numeric ?? value);
  const prevRef = useRef(0);

  useEffect(() => {
    if (numeric === null) {
      setDisplay(value);
      return;
    }

    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    if (prefersReduced || prevRef.current === numeric) {
      prevRef.current = numeric;
      setDisplay(numeric);
      return;
    }

    const startValue = prevRef.current;
    const delta = numeric - startValue;
    const startTime = performance.now();
    let frameId = 0;

    const tick = (now) => {
      const elapsed = now - startTime;
      const t = Math.min(1, elapsed / duration);
      // Cubic ease-out
      const eased = 1 - Math.pow(1 - t, 3);
      const next = Math.round(startValue + delta * eased);
      setDisplay(next);
      if (t < 1) {
        frameId = requestAnimationFrame(tick);
      } else {
        prevRef.current = numeric;
      }
    };

    frameId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frameId);
  }, [value, numeric, duration]);

  return <span className={className}>{display}</span>;
}
