import { cn } from "@/lib/cn";
import { workspace } from "@/lib/navigation";

type WorkspaceIdentityProps = {
  collapsed?: boolean;
};

export function WorkspaceIdentity({ collapsed = false }: WorkspaceIdentityProps) {
  return (
    <div
      className={cn(
        "flex items-center py-2",
        collapsed ? "justify-center" : "gap-2 px-2",
      )}
    >
      <span
        className="grid size-6 shrink-0 place-items-center rounded-[4px] border border-line font-mono text-[10px] leading-none text-muted"
        aria-hidden="true"
      >
        {workspace.initials}
      </span>
      <span className={cn("min-w-0", collapsed && "sr-only")}>
        <span className="block truncate text-[13px] leading-4 text-ink">
          {workspace.name}
        </span>
        <span className="block truncate font-mono text-[11px] leading-4 text-muted">
          {workspace.edition}
        </span>
      </span>
    </div>
  );
}
