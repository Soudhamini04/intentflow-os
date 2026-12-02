"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useId, type KeyboardEvent } from "react";
import { cn } from "@/lib/cn";
import { navSections, routes } from "@/lib/navigation";
import { focusRing } from "@/components/shell/focus";

type SidebarNavProps = {
  id?: string;
  collapsed?: boolean;
  onNavigate?: () => void;
};

export function SidebarNav({
  id,
  collapsed = false,
  onNavigate,
}: SidebarNavProps) {
  const pathname = usePathname();
  const baseId = useId();

  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (
      event.key !== "ArrowDown" &&
      event.key !== "ArrowUp" &&
      event.key !== "Home" &&
      event.key !== "End"
    ) {
      return;
    }

    const links = Array.from(
      event.currentTarget.querySelectorAll<HTMLAnchorElement>("a[href]"),
    );
    const index = links.indexOf(document.activeElement as HTMLAnchorElement);
    if (index < 0 || links.length === 0) {
      return;
    }

    event.preventDefault();
    const nextIndex =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? links.length - 1
          : event.key === "ArrowDown"
            ? (index + 1) % links.length
            : (index - 1 + links.length) % links.length;

    links[nextIndex]?.focus();
  }

  return (
    <nav
      id={id}
      aria-label="Primary"
      onKeyDown={onKeyDown}
      className="flex flex-col gap-4 px-2 py-2"
    >
      {navSections.map((section) => {
        const labelId = `${baseId}-${section.id}`;
        const items = routes.filter((item) => item.section === section.id);

        return (
          <div key={section.id} className="flex flex-col gap-1">
            <p
              id={labelId}
              className={cn(
                "px-2 text-[11px] font-medium uppercase tracking-wider leading-4 text-muted",
                collapsed && "sr-only",
              )}
            >
              {section.label}
            </p>
            {collapsed ? (
              <div className="mx-1 border-t border-line" aria-hidden="true" />
            ) : null}
            <ul aria-labelledby={labelId} className="flex flex-col gap-1">
              {items.map((item) => {
                const active = pathname === item.href;
                const Icon = item.icon;

                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      aria-current={active ? "page" : undefined}
                      title={collapsed ? item.label : undefined}
                      onClick={onNavigate}
                      className={cn(
                        "relative flex h-8 items-center gap-2 rounded-[4px] px-2 text-[13px] text-muted hover:bg-surface hover:text-ink",
                        focusRing,
                        active && "bg-surface text-ink",
                        collapsed && "justify-center px-0",
                      )}
                    >
                      {active ? (
                        <span
                          className="absolute inset-y-2 left-0 w-0.5 bg-accent"
                          aria-hidden="true"
                        />
                      ) : null}
                      <Icon
                        className={cn(
                          "size-4 shrink-0",
                          active ? "text-accent" : "text-muted",
                        )}
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                      <span className={cn("truncate", collapsed && "sr-only")}>
                        {item.label}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </nav>
  );
}
