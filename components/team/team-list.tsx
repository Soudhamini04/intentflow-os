import { ArrowRight, Mail, MapPin } from "lucide-react";
import Link from "next/link";
import { focusRing } from "@/components/shell/focus";
import { Avatar } from "@/components/ui/avatar";
import { AvailabilityBadge, RoleBadge } from "@/components/ui/badge";
import { getMemberWorkload } from "@/lib/metrics";
import type { Task, TeamMember } from "@/lib/types";
import { cn } from "@/lib/cn";

type TeamListProps = {
  members: TeamMember[];
  tasks: Task[];
  referenceDate?: string;
};

export function TeamList({ members, tasks, referenceDate }: TeamListProps) {
  return (
    <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
      {members.map((member) => {
        const stats = getMemberWorkload(member, tasks, referenceDate);

        return (
          <div
            key={member.id}
            className="flex flex-col justify-between rounded-[6px] border border-line bg-surface p-5 transition-colors hover:border-line"
          >
            <div>
              {/* Header */}
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <Avatar
                    initials={member.initials}
                    name={member.name}
                    size="lg"
                  />
                  <div>
                    <h3 className="text-base font-medium text-ink">
                      {member.name}
                    </h3>
                    <p className="text-[12px] text-muted">{member.title}</p>
                  </div>
                </div>
                <RoleBadge role={member.role} />
              </div>

              {/* Status and Department */}
              <div className="mt-4 flex flex-wrap items-center gap-2">
                <AvailabilityBadge availability={member.availability} />
                <span className="rounded-[4px] border border-line bg-surface-elevated px-2 py-0.5 font-mono text-[10px] text-muted">
                  {member.department}
                </span>
                {stats.isOverloaded && (
                  <span className="rounded-[4px] border border-error/30 bg-error/10 px-2 py-0.5 font-mono text-[10px] text-error">
                    Workload Exceeded
                  </span>
                )}
              </div>

              {/* Workload Capacity Meter */}
              <div className="mt-5 rounded-[4px] border border-line bg-surface-elevated p-3">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-medium text-ink">Capacity Utilization</span>
                  <span className="font-mono text-muted">
                    {stats.activeCount} / {member.maxCapacity} active tasks
                  </span>
                </div>
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-surface">
                  <div
                    className={cn(
                      "h-full transition-all duration-300",
                      stats.isOverloaded
                        ? "bg-error"
                        : member.availability === "unavailable"
                          ? "bg-muted"
                          : "bg-accent",
                    )}
                    style={{
                      width: `${Math.min(100, stats.capacityUtilization)}%`,
                    }}
                  />
                </div>
                <div className="mt-2.5 flex items-center justify-between text-[10px] font-mono text-muted">
                  <span>{stats.completedCount} completed</span>
                  <span>{stats.overdueCount > 0 ? `${stats.overdueCount} overdue` : "0 overdue"}</span>
                </div>
              </div>

              {/* Contact info */}
              <div className="mt-4 space-y-1.5 text-[12px] text-muted">
                <div className="flex items-center gap-2">
                  <Mail className="size-3.5" />
                  <span className="font-mono text-[11px] text-ink">{member.email}</span>
                </div>
                <div className="flex items-center gap-2">
                  <MapPin className="size-3.5" />
                  <span className="font-mono text-[11px]">{member.timezone}</span>
                </div>
              </div>
            </div>

            {/* Action */}
            <div className="mt-6 border-t border-line pt-4">
              <Link
                href={`/tasks?assignee=${member.id}`}
                className={cn(
                  "flex items-center justify-between rounded-[4px] border border-line bg-surface-elevated px-3 py-2 text-[12px] text-ink hover:border-accent hover:text-accent",
                  focusRing,
                )}
              >
                <span>View {member.initials}&apos;s tasks ({stats.assignedCount})</span>
                <ArrowRight className="size-3.5" />
              </Link>
            </div>
          </div>
        );
      })}
    </div>
  );
}
