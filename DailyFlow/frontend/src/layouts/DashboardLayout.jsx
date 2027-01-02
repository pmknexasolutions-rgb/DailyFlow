import { PMK } from "../components/Brand";
import { useState } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import { AnimatePresence, m } from "framer-motion";
import {
  LogOut,
  KeyRound,
  Menu,
  X,
  PanelLeftClose,
  PanelLeftOpen,
} from "lucide-react";
import { ModuleNav, Crumb } from "../components/Modules";
import { PageTransition, ScrollProgressBar } from "../components/motion";
import { useAuth } from "../context/AuthContext";
import { isAdminRole } from "../components/ProtectedRoute";

export function DashboardLayout({ children, title, subtitle, action }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const railKey = `pmk-rail-${user?.uid || "guest"}`;
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem(railKey) === "1";
    } catch {
      return false;
    }
  });

  const isAdmin = isAdminRole(user?.role);

  const isCompact = (() => {
    try {
      return localStorage.getItem(`pmk-density-${user?.uid}`) === "compact";
    } catch {
      return false;
    }
  })();

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(railKey, next ? "1" : "0");
      } catch {
        // Ignore storage errors in restricted browsing contexts
      }
      return next;
    });
  };

  const handleLogout = async () => {
    await logout();
    navigate("/login");
  };

  const renderSidebar = (isMobile = false) => {
    const isRail = !isMobile && collapsed;
    return (
      <div
        className={`pmk-sidebar flex flex-col bg-white border-r border-slate-200/90 ${
          isRail ? "w-[74px] sidebar-collapsed" : "w-64"
        }`}
      >
        <div
          className={`flex items-center ${
            isRail ? "justify-center px-2" : "justify-between px-5"
          } h-20 border-b border-slate-100`}
        >
          {!isRail ? (
            <div className="flex items-center gap-2.5 min-w-0">
              <PMK />
              <div className="border-l border-slate-200 pl-3 min-w-0">
                <span className="font-bold text-[#092854] tracking-tight block leading-tight">
                  DailyFlow
                </span>
                <span className="block text-[11px] font-semibold text-[#0755ae] leading-none mt-0.5">
                  {isAdmin ? "Admin Console" : "Member Portal"}
                </span>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={toggleCollapsed}
              title="Expand sidebar"
              aria-label="Expand sidebar"
              className="p-2 rounded-xl text-[#0755ae] hover:bg-blue-50"
            >
              <PanelLeftOpen className="w-5 h-5" />
            </button>
          )}

          {isMobile ? (
            <button
              type="button"
              aria-label="Close navigation"
              onClick={() => setSidebarOpen(false)}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
            >
              <X className="w-5 h-5" />
            </button>
          ) : (
            !isRail && (
              <button
                type="button"
                onClick={toggleCollapsed}
                title="Collapse sidebar"
                aria-label="Collapse sidebar"
                className="p-1.5 rounded-lg text-slate-400 hover:text-[#0755ae] hover:bg-blue-50"
              >
                <PanelLeftClose className="w-4 h-4" />
              </button>
            )
          )}
        </div>

        <ModuleNav
          key={`${location.pathname}-${isRail ? "rail" : "full"}`}
          collapsed={isRail}
          close={() => setSidebarOpen(false)}
        />

        <div className="shrink-0 p-3.5 border-t border-slate-100 bg-slate-50/40">
          {!isRail ? (
            <>
              <div className="flex items-center gap-3 mb-3">
                <div className="w-9 h-9 rounded-full bg-gradient-to-br from-[#063d82] to-[#0b6cd0] text-white flex items-center justify-center font-semibold text-xs shrink-0 shadow-sm ring-2 ring-blue-100">
                  {(user?.name || "U").slice(0, 2).toUpperCase()}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-[#0b264a] truncate">
                    {user?.name}
                  </p>
                  <p className="text-xs text-slate-500 truncate">{user?.email}</p>
                </div>
                {(isAdmin || user?.role === "member") && (
                  <NavLink
                    to={isAdmin ? "/admin/password" : "/member/password"}
                    onClick={() => setSidebarOpen(false)}
                    aria-label="Change password"
                    title="Change password"
                    className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-blue-100 bg-blue-50 text-[#0755ae] hover:bg-blue-100 transition-colors"
                  >
                    <KeyRound size={16} aria-hidden="true" />
                  </NavLink>
                )}
              </div>
              <button
                type="button"
                onClick={handleLogout}
                className="w-full flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign Out
              </button>
            </>
          ) : (
            <div className="flex flex-col items-center gap-2">
              <div
                title={user?.name}
                className="w-9 h-9 rounded-full bg-gradient-to-br from-[#063d82] to-[#0b6cd0] text-white flex items-center justify-center font-semibold text-xs shadow-sm"
              >
                {(user?.name || "U").slice(0, 2).toUpperCase()}
              </div>
              <button
                type="button"
                onClick={handleLogout}
                title="Sign Out"
                aria-label="Sign Out"
                className="p-2 rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div
      className={`workspace min-h-screen flex ${isCompact ? "compact" : ""}`}
    >
      <ScrollProgressBar />

      <aside className="hidden lg:block shrink-0 sticky top-0 h-dvh z-30">
        {renderSidebar(false)}
      </aside>

      <AnimatePresence>
        {sidebarOpen && (
          <div className="fixed inset-0 z-50 flex lg:hidden">
            <m.div
              className="fixed inset-0 bg-slate-900/45 backdrop-blur-[2px]"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              onClick={() => setSidebarOpen(false)}
            />
            <m.div
              className="relative z-50 h-dvh"
              initial={{ x: -272 }}
              animate={{ x: 0 }}
              exit={{ x: -272 }}
              transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
            >
              {renderSidebar(true)}
            </m.div>
          </div>
        )}
      </AnimatePresence>

      <div className="flex-1 flex flex-col min-w-0">
        <div className="lg:hidden bg-white px-5 pt-3 pb-1 flex gap-3 items-center font-bold text-[#092854] border-b border-slate-100">
          <PMK />
          <span>DailyFlow</span>
        </div>

        <header className="border-b border-slate-200/80 px-4 sm:px-8 h-16 flex items-center justify-between gap-4 sticky top-0 z-20">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              aria-label="Open navigation"
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden p-2 rounded-lg text-slate-600 hover:bg-slate-100"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <Crumb />
              <h1 className="text-base sm:text-lg font-semibold truncate">
                {title}
              </h1>
              {subtitle && (
                <p className="text-xs text-slate-500 truncate hidden sm:block">
                  {subtitle}
                </p>
              )}
            </div>
          </div>
          {action && <div className="shrink-0">{action}</div>}
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          <PageTransition transitionKey={location.pathname}>
            {children}
          </PageTransition>
        </main>
      </div>
    </div>
  );
}
