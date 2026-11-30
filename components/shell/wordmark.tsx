import Link from "next/link";
import { cn } from "@/lib/cn";
import { focusRing } from "@/components/shell/focus";

type WordmarkProps = {
  compact?: boolean;
  current?: boolean;
};

export function Wordmark({ compact = false, current = false }: WordmarkProps) {
  return (
    <Link
      href="/"
      aria-label="IntentFlow OS, home"
      aria-current={current ? "page" : undefined}
      className={cn(
        "flex h-8 items-center gap-2 rounded-[4px] text-ink",
        focusRing,
        compact && "w-8 justify-center",
      )}
    >
      <svg
        width="16"
        height="16"
        viewBox="0 0 16 16"
        fill="none"
        aria-hidden="true"
        className="shrink-0"
      >
        <rect
          x="1"
          y="1"
          width="14"
          height="14"
          rx="3"
          stroke="#27272A"
          strokeWidth="1"
        />
        <path d="M4 8H8.25" stroke="#A1A1AA" strokeWidth="1.25" />
        <path
          d="M7.75 5.25 11.25 8 7.75 10.75"
          stroke="#818CF8"
          strokeWidth="1.25"
        />
      </svg>
      <span className={cn("truncate text-[13px] font-medium tracking-tight", compact && "sr-only")}>
        IntentFlow
        <span className="ml-1 font-mono text-[11px] font-normal text-muted">OS</span>
      </span>
    </Link>
  );
}
