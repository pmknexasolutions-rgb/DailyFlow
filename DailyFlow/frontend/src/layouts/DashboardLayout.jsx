import { PMK } from "../components/Brand";
import { useState } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import {
  BarChart3,
  BookOpen, CalendarClock, ContactRound,
  CalendarCheck2,
  Network,
  LayoutDashboard,
  ListTodo,
  LogOut,
  KeyRound,
  Menu,
  Users,
  X,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { isAdminRole } from "../components/ProtectedRoute";

export function DashboardLayout({ children, title, subtitle, action }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const isAdmin = isAdminRole(user?.role);
  const adminBase = location.pathname.startsWith("/manager") ? "/manager" : "/admin";

  const navItems = isAdmin
    ? [
        { to: adminBase, label: "Overview", icon: LayoutDashboard, end: true },
        { to: `${adminBase}/tasks`, label: "Tasks", icon: ListTodo },
        { to: `${adminBase}/reports`, label: "Reports", icon: BarChart3 },
        { to: `${adminBase}/members`, label: "People", icon: Users },
      ]
    : [{ to: "/member", label: "My dashboard", icon: LayoutDashboard, end: true }];

  navItems.push({ to: "/teams", label: isAdmin ? "Teams" : "My team", icon: Network });
  navItems.push({ to: "/attendance", label: "Attendance", icon: CalendarCheck2 });
  navItems.push({to:"/requests", label:"Leave & permissions", icon:CalendarClock}, {to:"/showcase", label:"Company projects", icon:BookOpen});
  if (user.role === "admin") navItems.push({to:"/directory", label:"Directory", icon:ContactRound});

  const handleLogout = async () => {
    await logout();
    navigate("/login");
  };

  const sidebarContent = (
    <div className="pmk-sidebar flex flex-col bg-white border-r border-slate-200 w-64">
      <div className="flex items-center justify-between px-5 h-20 border-b border-slate-100">
        <div className="flex items-center gap-2.5">
          <PMK/>
          <div className="border-l border-slate-200 pl-3">
            <span className="font-bold text-slate-900 tracking-tight">DailyFlow</span>
            <span className="block text-[11px] font-medium text-indigo-600 leading-none">
              {isAdmin ? "Admin Console" : "Member"}
            </span>
          </div>
        </div>
        <button
          type="button"
          aria-label="Close navigation" onClick={() => setSidebarOpen(false)}
          className="lg:hidden p-1.5 rounded-lg text-slate-400 hover:text-slate-600"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav className="min-h-0 flex-1 overflow-y-auto p-3 space-y-1">
        <p className="px-3.5 pb-3 text-[10px] font-bold uppercase tracking-[.18em] text-blue-200">Workspace</p>
        {navItems.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              onClick={() => setSidebarOpen(false)}
              className={({ isActive }) =>
                `flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                  isActive
                    ? "bg-indigo-50 text-indigo-700"
                    : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                }`
              }
            >
              <Icon className="w-4 h-4 shrink-0" />
              {item.label}
            </NavLink>
          );
        })}
      </nav>

      <div className="shrink-0 p-4 border-t border-slate-100">
        <div className="flex items-center gap-3 mb-3">
          <div className="w-9 h-9 rounded-full bg-indigo-100 text-indigo-700 flex items-center justify-center font-semibold text-sm shrink-0">
            {(user?.name || "U").slice(0, 2).toUpperCase()}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-slate-900 truncate">{user?.name}</p>
            <p className="text-xs text-slate-500 truncate">{user?.email}</p>
          </div>
          {(isAdmin || user.role === "member") && (
            <NavLink
              to={isAdmin ? "/admin/password" : "/member/password"}
              onClick={() => setSidebarOpen(false)}
              aria-label="Change password"
              title="Change password"
              className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-white/20 bg-white/5 text-blue-100 transition-colors hover:bg-white/15 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lime-300 aria-[current=page]:bg-white aria-[current=page]:text-blue-800 lg:size-9"
            >
              <KeyRound size={17} aria-hidden="true" />
            </NavLink>
          )}
        </div>
        <button
          type="button"
          onClick={handleLogout}
          className="w-full flex items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
        >
          <LogOut className="w-3.5 h-3.5" />
          Sign Out
        </button>
      </div>
    </div>
  );

  return (
    <div className="workspace min-h-screen flex bg-slate-50">
      <aside className="hidden lg:block shrink-0 sticky top-0 h-dvh">{sidebarContent}</aside>

      {sidebarOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setSidebarOpen(false)}
          />
          <div className="relative z-50">{sidebarContent}</div>
        </div>
      )}

      <div className="flex-1 flex flex-col min-w-0">
        <div className="lg:hidden bg-white px-5 pt-3 flex gap-3 items-center font-bold text-slate-900"><PMK/> DailyFlow</div>
        <header className="bg-white border-b border-slate-200/80 px-4 sm:px-8 h-16 flex items-center justify-between gap-4 sticky top-0 z-20">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              aria-label="Open navigation" onClick={() => setSidebarOpen(true)}
              className="lg:hidden p-2 rounded-lg text-slate-500 hover:bg-slate-100"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-semibold text-slate-900 truncate">
                {title}
              </h1>
              {subtitle && (
                <p className="text-xs text-slate-500 truncate hidden sm:block">{subtitle}</p>
              )}
            </div>
          </div>
          {action && <div className="shrink-0">{action}</div>}
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
