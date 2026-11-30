import {
  Command,
  FolderKanban,
  LayoutDashboard,
  ListChecks,
  ScrollText,
  Users,
  Workflow,
  type LucideIcon,
} from "lucide-react";

export const workspace = {
  name: "SpectoV",
  edition: "SNH'26",
  initials: "SV",
} as const;

export const navSections = [
  { id: "work", label: "Work" },
  { id: "operate", label: "Operate" },
] as const;

export type NavSectionId = (typeof navSections)[number]["id"];

export type NavHref =
  | "/"
  | "/projects"
  | "/tasks"
  | "/team"
  | "/intent"
  | "/workflows"
  | "/audit";

export type NavItem = {
  href: NavHref;
  label: string;
  description: string;
  status: string;
  section: NavSectionId;
  icon: LucideIcon;
};

export const routes = [
  {
    href: "/",
    label: "Overview",
    description:
      "A summary of the SpectoV SNH'26 workspace. Project, task, and activity data calculated dynamically.",
    status: "Demo dataset active.",
    section: "work",
    icon: LayoutDashboard,
  },
  {
    href: "/projects",
    label: "Projects",
    description:
      "Strategic initiatives tracking autonomous navigation, protocol tooling, and deterministic verification.",
    status: "3 initiatives loaded.",
    section: "work",
    icon: FolderKanban,
  },
  {
    href: "/tasks",
    label: "Tasks",
    description:
      "Work tracked against workspace projects with search, filtering, and priority management.",
    status: "20 tasks loaded.",
    section: "work",
    icon: ListChecks,
  },
  {
    href: "/team",
    label: "Team",
    description:
      "Team members, roles, availability, and capacity allocation for SpectoV SNH'26.",
    status: "5 members active.",
    section: "work",
    icon: Users,
  },
  {
    href: "/intent",
    label: "Intent Command Center",
    description:
      "Translate natural-language intent into deterministic, verified execution graphs.",
    status: "Staging mode active.",
    section: "operate",
    icon: Command,
  },
  {
    href: "/workflows",
    label: "Workflow Runs",
    description:
      "Inspect autonomous workflow execution graphs, recovery traces, and telemetry.",
    status: "Runtime standby.",
    section: "operate",
    icon: Workflow,
  },
  {
    href: "/audit",
    label: "Audit Logs",
    description:
      "Chronological audit trail recording actor actions, policy enforcements, and state mutations.",
    status: "Specification standby.",
    section: "operate",
    icon: ScrollText,
  },
] as const satisfies readonly NavItem[];

export function getRoute(href: NavHref): NavItem {
  const route = routes.find((item) => item.href === href);
  if (!route) {
    throw new Error(`Unknown route: ${href}`);
  }
  return route;
}

export function getRouteByPathname(pathname: string): NavItem | undefined {
  return routes.find((item) => item.href === pathname);
}
