import {
  LayoutDashboard,
  ListChecks,
  PieChart,
  MessageSquareText,
  Settings,
  Repeat,
  Inbox,
  Users,
  type LucideIcon,
} from "lucide-react";

export interface NavItem {
  href: string;
  /** Use for active-state matching when `href` includes a query string. */
  activePath?: string;
  label: string;
  /** Label for the cramped mobile bottom bar. */
  shortLabel?: string;
  icon: LucideIcon;
  /** Hide from the mobile bottom bar (it only fits ~6 items). */
  desktopOnly?: boolean;
}

/** Primary app navigation. Reused by Sidebar (desktop) + BottomNav (mobile). */
export const NAV_ITEMS: NavItem[] = [
  { href: "/dashboard", label: "Overview", icon: LayoutDashboard },
  { href: "/dashboard/transactions", label: "Transactions", icon: ListChecks },
  { href: "/dashboard/budgets", label: "Budgets", icon: PieChart },
  { href: "/dashboard/subscriptions", label: "Subscriptions", shortLabel: "Subs", icon: Repeat },
  { href: "/dashboard/splits", label: "Splits", icon: Users, desktopOnly: true },
  { href: "/dashboard/inbox", label: "Email inbox", icon: Inbox, desktopOnly: true },
  {
    href: "/dashboard/chat?new=1",
    activePath: "/dashboard/chat",
    label: "Chat",
    icon: MessageSquareText,
  },
  { href: "/dashboard/settings", label: "Settings", icon: Settings },
];
