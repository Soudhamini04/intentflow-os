"use client";

import { Menu } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { focusRing } from "@/components/shell/focus";
import { cn } from "@/lib/cn";
import { getRouteByPathname, workspace } from "@/lib/navigation";

type TopbarProps = {
  mobileOpen: boolean;
  onOpenMobile: () => void;
};

export function Topbar({ mobileOpen, onOpenMobile }: TopbarProps) {
  const router = useRouter();
  const pathname = usePathname();
  const route = getRouteByPathname(pathname);
  const currentLabel = route?.label ?? "IntentFlow OS";
  const onHome = pathname === "/";

  return (
    <header className="flex h-12 shrink-0 items-center gap-2 border-b border-line bg-canvas px-4">
      <button
        type="button"
        className={cn(
          "grid size-8 place-items-center rounded-[4px] text-muted hover:bg-surface hover:text-ink md:hidden",
          focusRing,
        )}
        aria-label="Open navigation"
        aria-expanded={mobileOpen}
        aria-controls="mobile-nav"
        onClick={onOpenMobile}
      >
        <Menu className="size-4" strokeWidth={1.75} aria-hidden="true" />
      </button>
      <nav aria-label="Breadcrumb" className="min-w-0 flex-1">
        <ol className="flex min-w-0 items-center gap-2 text-[13px] leading-4">
          <li className="truncate text-muted">
            {onHome ? (
              workspace.name
            ) : (
              <Link href="/" className={cn("rounded-[4px] hover:text-ink", focusRing)}>
                {workspace.name}
              </Link>
            )}
          </li>
          <li aria-hidden="true" className="text-muted">
            /
          </li>
          <li className="truncate text-ink" aria-current="page">
            {currentLabel}
          </li>
        </ol>
      </nav>
      <div className="flex shrink-0 items-center gap-2">
        <span
          title="Running with centralized synthetic demo dataset for SpectoV SNH'26"
          className="hidden items-center gap-1.5 rounded-[4px] border border-line bg-surface px-2 py-1 font-mono text-[11px] text-muted sm:inline-flex"
        >
          <span className="size-1.5 rounded-full bg-accent" />
          Demo Mode
        </span>
        <button
          type="button"
          onClick={() => {
            if (pathname === "/") {
              const el = document.getElementById("intent-command-input");
              el?.focus();
            } else {
              router.push("/intent");
            }
          }}
          className={cn(
            "flex items-center gap-1.5 rounded-[4px] border border-line bg-surface px-2 py-1 font-mono text-[11px] text-muted hover:border-accent/40 hover:text-ink",
            focusRing,
          )}
          title="Trigger Intent Command Center (Ctrl+K or Cmd+K)"
        >
          <span className="hidden md:inline">Command</span>
          <kbd className="rounded bg-surface-elevated px-1 py-0.5 text-[10px] text-ink">
            {typeof navigator !== "undefined" &&
            /Mac|iPod|iPhone|iPad/.test(navigator.userAgent)
              ? "⌘K"
              : "Ctrl+K"}
          </kbd>
        </button>
      </div>
    </header>
  );
}
