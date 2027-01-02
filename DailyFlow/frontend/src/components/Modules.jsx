import { Link, NavLink, useLocation } from "react-router-dom";
import { useState } from "react";
import { AnimatePresence, m } from "framer-motion";
import {
  Home,
  Users,
  Wallet,
  ShoppingBag,
  Store,
  Boxes,
  Factory,
  BadgeCheck,
  FolderKanban,
  Headphones,
  Settings,
  ChevronDown,
  ArrowUpRight,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { isAdminRole } from "./ProtectedRoute";

export const accounts = {
  reports: "Financial Reports",
  transactions: "Income & expenses",
  payables: "Payables",
  receivables: "Receivables",
  assets: "Assets",
};

function useModules() {
  const { user } = useAuth();
  const admin = isAdminRole(user.role);
  const business = user.role === "admin";
  const home = admin ? "/admin" : "/member";

  return [
    ["Home", Home, home],
    [
      "HR",
      Users,
      "/attendance",
      [
        ["Attendance", "/attendance"],
        ["Leave & permissions", "/requests"],
        ...(admin ? [["Directory", "/directory"]] : []),
      ],
    ],
    ...(user.role === "member"
      ? [
          [
            "Accounting",
            Wallet,
            "/accounting/payables",
            [
              ["Payables", "/accounting/payables"],
              ["Receivables", "/accounting/receivables"],
            ],
          ],
        ]
      : []),
    ...(business
      ? [
          [
            "Accounting",
            Wallet,
            "/accounting/reports",
            Object.entries(accounts).map(([slug, label]) => [
              label,
              "/accounting/" + slug,
            ]),
          ],
          ["Buying", ShoppingBag, "/buying"],
          ["Selling", Store, "/selling"],
          ["Stock", Boxes, "/stock"],
          ["Manufacturing", Factory, "/manufacturing"],
          ["Quality", BadgeCheck, "/quality"],
        ]
      : []),
    [
      "Projects",
      FolderKanban,
      "/teams",
      [
        [admin ? "Teams" : "My team", "/teams"],
        ["Company projects", "/showcase"],
        ...(admin
          ? [
              ["Tasks", "/admin/tasks"],
              ["Reports", "/admin/reports"],
            ]
          : [["My tasks", home]]),
      ],
    ],
    ["Support", Headphones, "/support"],
    ["Settings", Settings, "/settings"],
  ];
}

function useCurrent(list) {
  const path = useLocation().pathname.replace(/^\/manager/, "/admin");
  const matches = (to) =>
    to === path ||
    ((to.split("/").length > 2 || to === "/teams") &&
      path.startsWith(to + "/"));
  return list.find(
    ([, , to, children]) =>
      matches(to) || children?.some(([, url]) => matches(url))
  );
}

export function Crumb() {
  const list = useModules();
  const current = useCurrent(list);
  return current?.[3] ? (
    <p className="hidden sm:flex gap-2 text-xs text-slate-500 mb-0.5">
      <Link to={list[0][2]} className="hover:text-[#0755ae] transition-colors">
        Home
      </Link>{" "}
      <span aria-hidden="true">›</span> <span>{current[0]}</span>
    </p>
  ) : null;
}

export function ModuleNav({ close, collapsed = false }) {
  const list = useModules();
  const current = useCurrent(list);
  const [open, setOpen] = useState(current?.[0]);

  return (
    <nav
      className="modules min-h-0 flex-1 overflow-y-auto px-3 pb-3"
      aria-label="Workspace modules"
    >
      {list.map(([label, Icon, to, children]) => {
        const isOpen = open === label && !collapsed;
        const isSelected = current?.[0] === label;

        return (
          <div key={label}>
            {["Home", "Support"].includes(label) && (
              <p>{label === "Home" ? "Business" : "Management"}</p>
            )}
            {children && !collapsed ? (
              <>
                <button
                  type="button"
                  title={label}
                  className={isSelected ? "selected" : ""}
                  aria-expanded={isOpen}
                  onClick={() => setOpen(open === label ? null : label)}
                >
                  <Icon size={17} className="shrink-0" />
                  <span className="truncate">{label}</span>
                  <ChevronDown
                    size={15}
                    className={`ml-auto shrink-0 transition-transform duration-200 ${
                      isOpen ? "rotate-180" : ""
                    }`}
                  />
                </button>
                <AnimatePresence initial={false}>
                  {isOpen && (
                    <m.section
                      key="submenu"
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: "auto" }}
                      exit={{ opacity: 0, height: 0 }}
                      transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                      style={{ overflow: "hidden" }}
                    >
                      {children.map(([name, url]) => (
                        <NavLink
                          key={url}
                          end={url === "/member"}
                          to={url}
                          onClick={close}
                        >
                          {name}
                        </NavLink>
                      ))}
                    </m.section>
                  )}
                </AnimatePresence>
              </>
            ) : (
              <NavLink
                to={to}
                end={!children}
                title={collapsed ? label : undefined}
                aria-label={collapsed ? label : undefined}
                onClick={close}
                className={collapsed && isSelected ? "selected" : undefined}
              >
                <Icon size={17} className="shrink-0" />
                {!collapsed && <span className="truncate">{label}</span>}
              </NavLink>
            )}
          </div>
        );
      })}
    </nav>
  );
}

export function Launchpad() {
  const list = useModules();
  return (
    <div className="launcher" aria-label="Quick module launcher">
      {list.slice(1, -1).map(([label, Icon, to]) => (
        <Link key={to} to={to} title={`Open ${label}`}>
          <Icon size={18} className="shrink-0" />
          <span className="truncate">{label}</span>
          <ArrowUpRight size={14} className="ml-auto opacity-55 shrink-0" />
        </Link>
      ))}
    </div>
  );
}
