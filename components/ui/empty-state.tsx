import { LucideIcon } from "lucide-react";
import { cn } from "@/lib/cn";

type EmptyStateProps = {
  icon?: LucideIcon;
  title: string;
  description: string;
  className?: string;
  action?: React.ReactNode;
};

export function EmptyState({
  icon: Icon,
  title,
  description,
  className,
  action,
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center rounded-[6px] border border-dashed border-line p-8 text-center",
        className,
      )}
    >
      {Icon && (
        <div className="mb-3 grid size-9 place-items-center rounded-[4px] border border-line bg-surface text-muted">
          <Icon className="size-4" strokeWidth={1.5} />
        </div>
      )}
      <h3 className="text-[13px] font-medium text-ink">{title}</h3>
      <p className="mt-1 max-w-sm text-[12px] text-muted">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
