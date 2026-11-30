import { Clock } from "lucide-react";
import { Avatar } from "@/components/ui/avatar";
import type { ActivityEvent, TeamMember } from "@/lib/types";

type RecentActivityProps = {
  feed: ActivityEvent[];
  members: TeamMember[];
};

export function RecentActivity({ feed, members }: RecentActivityProps) {
  const memberMap = new Map(members.map((m) => [m.id, m]));

  const formatRelativeTime = (isoString: string) => {
    const diff = new Date("2026-11-30T16:00:00Z").getTime() - new Date(isoString).getTime();
    const hours = Math.floor(diff / (1000 * 60 * 60));
    if (hours < 24) return `${hours}h ago`;
    const days = Math.floor(hours / 24);
    return `${days}d ago`;
  };

  return (
    <div className="rounded-[6px] border border-line bg-surface p-4 sm:p-5">
      <div className="flex items-center gap-2">
        <Clock className="size-4 text-muted" />
        <h3 className="text-[14px] font-medium text-ink">Recent Activity</h3>
      </div>
      <p className="mt-0.5 text-[12px] text-muted">
        Chronological log of workspace updates and status transitions
      </p>

      <div className="mt-4 flex flex-col divide-y divide-line">
        {feed.map((event) => {
          const actor = memberMap.get(event.actorId);

          return (
            <div key={event.id} className="flex items-start gap-3 py-2.5 first:pt-0 last:pb-0">
              <Avatar
                initials={actor?.initials ?? "??"}
                name={actor?.name ?? "System"}
                size="sm"
                className="mt-0.5"
              />
              <div className="min-w-0 flex-1">
                <p className="text-[12px] leading-5 text-ink">
                  {event.summary}
                </p>
                <span className="font-mono text-[10px] text-muted">
                  {formatRelativeTime(event.timestamp)}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
