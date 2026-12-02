import { ArrowUpRight, Users } from "lucide-react";
import Link from "next/link";
import { focusRing } from "@/components/shell/focus";
import { Avatar } from "@/components/ui/avatar";
import { AvailabilityBadge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { getMemberWorkload } from "@/lib/metrics";
import type { Task, TeamMember } from "@/lib/types";
import { cn } from "@/lib/cn";

type TeamWorkloadProps = {
  members: TeamMember[];
  tasks: Task[];
  referenceDate?: string;
};

export function TeamWorkload({ members, tasks, referenceDate }: TeamWorkloadProps) {
  return (
    <div className="rounded-[6px] border border-line bg-surface p-4 sm:p-5">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-[14px] font-medium text-ink">Team Capacity</h3>
          <p className="mt-0.5 text-[12px] text-muted">
            Workload distribution and developer availability
          </p>
        </div>
        <Link
          href="/team"
          className={cn(
            "flex items-center gap-1 rounded-[4px] px-2 py-1 text-[12px] text-muted hover:bg-surface-elevated hover:text-ink",
            focusRing,
          )}
        >
          <span>Directory</span>
          <ArrowUpRight className="size-3.5" />
        </Link>
      </div>

      <div className="mt-4 flex flex-col divide-y divide-line">
        {members.length === 0 ? (
          <EmptyState
            icon={Users}
            title="No team members loaded"
            description="Developer workload and capacity data will appear once team profiles are available."
          />
        ) : (
          members.map((member) => {
            const stats = getMemberWorkload(member, tasks, referenceDate);

            return (
              <div key={member.id} className="py-2.5 first:pt-0 last:pb-0">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <Avatar initials={member.initials} name={member.name} size="sm" />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate text-[13px] font-medium text-ink">
                          {member.name}
                        </span>
                        {member.isAssignable === false && (<span className="rounded border border-line bg-surface-elevated px-1.5 py-0.5 text-[10px] font-medium text-muted">Non-assignable</span>)}
                        {stats.isOverloaded && (
                          <span className="rounded bg-error/15 px-1.5 py-0.5 text-[10px] font-medium text-error">
                            Overloaded
                          </span>
                        )}
                      </div>
                      <span className="block truncate text-[11px] text-muted">
                        {member.title}
                      </span>
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <AvailabilityBadge availability={member.availability} />
                  </div>
                </div>

                {/* Workload Capacity Meter */}
                <div className="mt-2 flex items-center gap-2">
                  <div className="h-1 flex-1 overflow-hidden rounded-full bg-surface-elevated">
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
                  <span className="whitespace-nowrap font-mono text-[10px] text-muted">
                    {stats.activeCount}/{member.maxCapacity} active
                  </span>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
