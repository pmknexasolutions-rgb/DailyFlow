import { Link, NavLink, useLocation } from "react-router-dom";
import { useState } from "react";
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
  const { user } = useAuth(),
    admin = isAdminRole(user.role),
    business = user.role === "admin";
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
      matches(to) || children?.some(([, url]) => matches(url)),
  );
}
export function Crumb() {
  const list = useModules(),
    current = useCurrent(list);
  return current?.[3] ? (
    <p className="hidden sm:flex gap-2 text-xs text-slate-500 mb-1">
      <Link to={list[0][2]}>Home</Link> › {current[0]}
    </p>
  ) : null;
}
export function ModuleNav({ close }) {
  const list = useModules(),
    current = useCurrent(list);
  const [open, set] = useState(current?.[0]);
  return (
    <nav className="modules min-h-0 flex-1 overflow-y-auto px-3 pb-3">
      {list.map(([label, Icon, to, children]) => (
        <div key={label}>
          {["Home", "Support"].includes(label) && (
            <p>{label === "Home" ? "Business" : "Management"}</p>
          )}
          {children ? (
            <>
              <button
                className={current?.[0] === label ? "selected" : ""}
                aria-expanded={open === label}
                onClick={() => set(open === label ? null : label)}
              >
                <Icon size={17} />
                {label}
                <ChevronDown
                  size={15}
                  className={"ml-auto " + (open === label ? "rotate-180" : "")}
                />
              </button>
              {open === label && (
                <section>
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
                </section>
              )}
            </>
          ) : (
            <NavLink to={to} end onClick={close}>
              <Icon size={17} />
              {label}
            </NavLink>
          )}
        </div>
      ))}
    </nav>
  );
}
export function Launchpad() {
  const list = useModules();
  return (
    <div className="launcher">
      {list.slice(1, -1).map(([label, Icon, to, children]) => (
        <Link key={to} to={to}>
          <Icon size={18} />
          <span>{label}</span>
          <ArrowUpRight size={14} className="ml-auto opacity-60" />
        </Link>
      ))}
    </div>
  );
}
