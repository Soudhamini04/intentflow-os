import { cn } from "@/lib/cn";
import type { Availability, Priority, Role, TaskStatus } from "@/lib/types";

export function PriorityBadge({ priority }: { priority: Priority }) {
  const configs: Record<
    Priority,
    { label: string; dotClass: string; textClass: string; bgClass: string }
  > = {
    urgent: {
      label: "Urgent",
      dotClass: "bg-error",
      textClass: "text-error",
      bgClass: "border-error/20 bg-error/10",
    },
    high: {
      label: "High",
      dotClass: "bg-warning",
      textClass: "text-warning",
      bgClass: "border-warning/20 bg-warning/10",
    },
    medium: {
      label: "Medium",
      dotClass: "bg-accent",
      textClass: "text-accent",
      bgClass: "border-accent/20 bg-accent/10",
    },
    low: {
      label: "Low",
      dotClass: "bg-muted",
      textClass: "text-muted",
      bgClass: "border-line bg-surface",
    },
  };

  const config = configs[priority];

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-[4px] border px-2 py-0.5 font-mono text-[11px] leading-4 font-medium",
        config.bgClass,
        config.textClass,
      )}
    >
      <span className={cn("size-1.5 shrink-0 rounded-full", config.dotClass)} />
      {config.label}
    </span>
  );
}

export function StatusBadge({ status }: { status: TaskStatus }) {
  const configs: Record<
    TaskStatus,
    { label: string; textClass: string; bgClass: string }
  > = {
    backlog: {
      label: "Backlog",
      textClass: "text-muted",
      bgClass: "border-line bg-surface",
    },
    todo: {
      label: "Todo",
      textClass: "text-ink",
      bgClass: "border-line bg-surface-elevated",
    },
    in_progress: {
      label: "In Progress",
      textClass: "text-accent",
      bgClass: "border-accent/25 bg-accent/10",
    },
    in_review: {
      label: "In Review",
      textClass: "text-warning",
      bgClass: "border-warning/25 bg-warning/10",
    },
    completed: {
      label: "Completed",
      textClass: "text-success",
      bgClass: "border-success/25 bg-success/10",
    },
  };

  const config = configs[status];

  return (
    <span
      className={cn(
        "inline-flex items-center rounded-[4px] border px-2 py-0.5 font-mono text-[11px] leading-4 font-medium",
        config.bgClass,
        config.textClass,
      )}
    >
      {config.label}
    </span>
  );
}

export function AvailabilityBadge({
  availability,
}: {
  availability: Availability;
}) {
  const configs: Record<
    Availability,
    { label: string; dotClass: string; textClass: string }
  > = {
    available: {
      label: "Available",
      dotClass: "bg-success",
      textClass: "text-success",
    },
    busy: {
      label: "Busy / Overloaded",
      dotClass: "bg-warning",
      textClass: "text-warning",
    },
    unavailable: {
      label: "Unavailable / Leave",
      dotClass: "bg-muted",
      textClass: "text-muted",
    },
  };

  const config = configs[availability];

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-[4px] border border-line bg-surface px-2 py-0.5 font-mono text-[11px] leading-4",
        config.textClass,
      )}
    >
      <span className={cn("size-1.5 shrink-0 rounded-full", config.dotClass)} />
      {config.label}
    </span>
  );
}

export function RoleBadge({ role }: { role: Role }) {
  const labels: Record<Role, string> = {
    manager: "Manager",
    member: "Member",
    viewer: "Viewer",
  };

  return (
    <span className="inline-flex items-center rounded-[4px] border border-line bg-surface px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-muted">
      {labels[role]}
    </span>
  );
}
