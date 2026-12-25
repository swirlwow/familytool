"use client";
import "@/app/family-harmony.css";

import { useEffect, useState } from "react";
import { BellRing, CreditCard } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { supabase } from "@/lib/supabaseClient";
import type { User as SupabaseUser } from "@supabase/supabase-js";
import {
  PanelsTopLeft,
  Calculator,
  CalendarDays,
  Plus, Minus,
  DatabaseBackup,
  House,
  Wallet,
  ChartNoAxesColumnIncreasing,
  Settings,
  LayoutDashboard,
  Receipt,
  ShoppingBasket,
  StickyNote, Library,
  Tags,
  ChartPie,
  User,
  PanelLeft,
} from "lucide-react";
import BottomNav from "./BottomNav";

const NAV_GROUPS = [
  {
    title: "帳務工具",
    icon: Wallet,
    items: [
      { name: "記帳管理", href: "/ledger", icon: LayoutDashboard },
      { name: "拆帳管理", href: "/settlement", icon: Calculator },
      { name: "信用卡管理", href: "/cards", icon: CreditCard },
      { name: "到期提醒", href: "/reminders", icon: BellRing },
      { name: "帳單管理", href: "/bills", icon: Receipt },
      { name: "記帳設定", href: "/settings/categories", icon: Tags },
      { name: "資料備份", href: "/settings/backup", icon: DatabaseBackup },
    ],
  },
  {
    title: "投資工具",
    icon: ChartNoAxesColumnIncreasing,
    items: [
      { name: "股票管理", href: "/investments", icon: ChartPie },
    ],
  },
  {
    title: "生活工具",
    icon: CalendarDays,
    items: [
      { name: "行事曆", href: "/calendar", icon: CalendarDays },
      { name: "待購清單", href: "/shopping", icon: ShoppingBasket },
      { name: "我的資料庫", href: "/library", icon: Library },
      { name: "便條紙", href: "/stickies", icon: StickyNote },
    ],
  },
];

/** The menu group that contains the page being shown. */
function groupOf(pathname: string) {
  return NAV_GROUPS.find((group) => group.items.some(({ href }) => isActiveHref(href, pathname)))?.title;
}

function isActiveHref(href: string, pathname: string) {
  if (href === "/settings/categories") return ["/settings/categories", "/settings/payment-methods", "/settings/merchants", "/settings/payers"].includes(pathname);
  return pathname === href || pathname.startsWith(`${href}/`);
}

export default function AppShell({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [user, setUser] = useState<SupabaseUser | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const canCollapseSidebar = pathname === "/calendar";
  const isSidebarCollapsed = canCollapseSidebar && sidebarCollapsed;
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(() => {
    const group = groupOf(pathname);
    return new Set(group ? [group] : []);
  });
  const [shownPath, setShownPath] = useState(pathname);
  if (shownPath !== pathname) {
    // Moving to another page opens its group; groups the person opened or closed are otherwise left alone.
    setShownPath(pathname);
    const group = groupOf(pathname);
    if (group && !expandedGroups.has(group)) setExpandedGroups(new Set(expandedGroups).add(group));
  }

  useEffect(() => {
    supabase.auth.getUser().then(({ data: { user } }) => setUser(user));
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_OUT") {
        setUser(null);
        router.replace("/login");
      } else if (event === "SIGNED_IN") {
        setUser(session?.user ?? null);
      }
    });
    return () => subscription.unsubscribe();
  }, [router]);

  const handleLogout = async () => {
    try {
      const { error } = await supabase.auth.signOut();
      if (error) throw error;
    } catch (error) {
      console.error("登出失敗:", error);
    }
  };

  const isActive = (href: string) => isActiveHref(href, pathname);

  const toggleGroup = (title: string) => setExpandedGroups((current) => {
    const next = new Set(current);
    if (next.has(title)) next.delete(title); else next.add(title);
    return next;
  });

  if (pathname === "/login") return <>{children}</>;

  return (
    <div className={`drawer family-shell${isSidebarCollapsed ? " family-sidebar-collapsed" : " lg:drawer-open"}`}>
      {canCollapseSidebar && <div className="family-sidebar-floating">
        <button type="button" aria-label={isSidebarCollapsed ? "展開選單" : "收合選單"} title={isSidebarCollapsed ? "展開選單" : "收合選單"} aria-expanded={!isSidebarCollapsed} aria-controls="family-navigation" onClick={() => { setSidebarCollapsed(current => !current); setDrawerOpen(false); }}>
          <PanelLeft size={18} aria-hidden="true" />
        </button>
      </div>}
      <input id="app-drawer" type="checkbox" className="drawer-toggle" checked={drawerOpen} onChange={event => setDrawerOpen(event.target.checked)} />
      <div className="drawer-content flex min-h-screen min-w-0 flex-col">
        <div className="family-content min-w-0 flex-1 pb-24 lg:pb-0">{children}</div>
        <BottomNav onMore={() => setDrawerOpen(true)} expanded={drawerOpen} />
      </div>

      <div className="drawer-side z-50">
        <label htmlFor="app-drawer" className="drawer-overlay" aria-label="關閉導覽"></label>
        <aside id="family-navigation" className="family-sidebar flex min-h-full w-[236px] flex-col px-[18px] py-7" onKeyDown={event => { if (event.key === "Escape") setDrawerOpen(false); }}>
          <Link href="/" className="family-brand" aria-label="回到 FAMILYTOOL 首頁" onClick={() => setDrawerOpen(false)}>
            <span><strong>FAMILYTOOL</strong></span>
          </Link>

          <div className="family-sidebar-scroll">
          <Link href="https://shift-leave-manager.vercel.app/" target="_blank" rel="noreferrer" className="shift-shortcut">
            <House aria-hidden="true" />
            <span><strong>值班休假</strong><small>開啟管理工具</small></span>
            <PanelsTopLeft aria-hidden="true" />
          </Link>

          <nav className="family-nav" aria-label="主要導覽">
            {NAV_GROUPS.map((group) => {
              const expanded = expandedGroups.has(group.title);
              const GroupIcon = group.icon;
              return (
                <div key={group.title} className={`family-nav-group${expanded ? " expanded" : ""}`}>
                  <button type="button" className="family-nav-group-toggle" aria-expanded={expanded} aria-controls={`nav-${group.title}`} onClick={() => toggleGroup(group.title)}>
                    <span className="family-nav-group-label"><GroupIcon aria-hidden="true" /><span>{group.title}</span></span>{expanded?<Minus aria-hidden="true"/>:<Plus aria-hidden="true"/>}
                  </button>
                  <div id={`nav-${group.title}`} className="family-nav-group-items" hidden={!expanded}>
                    {group.items.map(({ name, href, icon: Icon }) => (
                      <Link key={href} href={href} aria-current={isActive(href) ? "page" : undefined} onClick={() => setDrawerOpen(false)} className={isActive(href) ? "family-nav-link active" : "family-nav-link"}>
                        <Icon aria-hidden="true" /><span>{name}</span>
                      </Link>
                    ))}
                  </div>
                </div>
              );
            })}
          </nav>

          {user && (
            <div className="family-user">
              <div><User aria-hidden="true" /><span title={user.email}>{user.email}</span></div>
              <button onClick={handleLogout}><Settings aria-hidden="true" />登出</button>
            </div>
          )}
          </div>
          <div className="family-sidebar-garden" aria-hidden="true" />
        </aside>
      </div>
    </div>
  );
}
