"use client";

import { PanelLeft } from "lucide-react";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/cn";
import { focusRing } from "@/components/shell/focus";
import { SidebarNav } from "@/components/shell/sidebar-nav";
import { Wordmark } from "@/components/shell/wordmark";
import { WorkspaceIdentity } from "@/components/shell/workspace-identity";

type SidebarProps = {
  collapsed: boolean;
  onToggle: () => void;
};

export function Sidebar({ collapsed, onToggle }: SidebarProps) {
  const pathname = usePathname();

  return (
    <aside
      className={cn(
        "hidden h-full shrink-0 flex-col overflow-hidden border-r border-line bg-canvas md:flex",
        "transition-[width] duration-150 ease-out motion-reduce:transition-none",
        collapsed ? "w-12" : "w-56",
      )}
    >
      <div
        className={cn(
          "flex h-12 shrink-0 items-center border-b border-line",
          collapsed ? "justify-center" : "px-4",
        )}
      >
        <Wordmark compact={collapsed} current={pathname === "/"} />
      </div>
      <div className="shrink-0 border-b border-line px-2">
        <WorkspaceIdentity collapsed={collapsed} />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <SidebarNav id="app-sidebar" collapsed={collapsed} />
      </div>
      <div className="shrink-0 border-t border-line p-2">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={!collapsed}
          aria-controls="app-sidebar"
          aria-keyshortcuts="["
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          className={cn(
            "flex h-8 w-full items-center rounded-[4px] text-[13px] text-muted hover:bg-surface hover:text-ink",
            focusRing,
            collapsed ? "justify-center" : "gap-2 px-2",
          )}
        >
          <PanelLeft className="size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          {collapsed ? null : (
            <>
              <span className="flex-1 text-left">Collapse</span>
              <kbd className="font-mono text-[11px] text-muted">[</kbd>
            </>
          )}
        </button>
      </div>
    </aside>
  );
}
