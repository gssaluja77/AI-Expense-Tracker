import {
  LayoutDashboard,
  ListChecks,
  PieChart,
  MessageSquareText,
  Settings,
  Repeat,
  ClipboardCheck,
  Users,
  type LucideIcon,
} from "lucide-react";

export interface NavItem {
  href: string;
  /** Use for active-state matching when `href` includes a query string. */
  activePath?: string;
  label: string;
  /** Label for the phone tab bar. */
  shortLabel?: string;
  icon: LucideIcon;
  /** Shown in the phone tab bar (room for 4); the rest is under "More". */
  tab?: boolean;
  /** On computers it sits under the profile picture instead of the top menu. */
  inAccountMenu?: boolean;
}

/** Primary app navigation. Reused by TopNav (computer) + BottomNav (phone). */
export const NAV_ITEMS: NavItem[] = [
  { href: "/dashboard", label: "Overview", icon: LayoutDashboard, tab: true },
  { href: "/dashboard/transactions", label: "Transactions", icon: ListChecks, tab: true },
  { href: "/dashboard/budgets", label: "Budgets", icon: PieChart },
  { href: "/dashboard/subscriptions", label: "Subscriptions", icon: Repeat },
  { href: "/dashboard/splits", label: "Splits", icon: Users },
  { href: "/dashboard/inbox", label: "To review", shortLabel: "Review", icon: ClipboardCheck, tab: true },
  {
    href: "/dashboard/chat?new=1",
    activePath: "/dashboard/chat",
    label: "Chat",
    icon: MessageSquareText,
    tab: true,
  },
  { href: "/dashboard/settings", label: "Settings", icon: Settings, inAccountMenu: true },
];

export function isActiveNav(item: NavItem, pathname: string): boolean {
  const match = item.activePath ?? item.href;
  return match === "/dashboard" ? pathname === match : pathname.startsWith(match);
}
