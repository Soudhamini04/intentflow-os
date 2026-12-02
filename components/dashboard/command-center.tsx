"use client";

import { ArrowRight, CornerDownLeft, Sparkles } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { focusRing } from "@/components/shell/focus";
import { demoExampleObjectives } from "@/lib/demo-data";
import { cn } from "@/lib/cn";

export function CommandCenter() {
  const router = useRouter();
  const [intentQuery, setIntentQuery] = useState("");
  const [activeSuggestion, setActiveSuggestion] = useState<string | null>(null);

  const handleSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const query = intentQuery.trim();
    if (!query) return;
    // Transfer staged objective to the Intent Command Center without pretending to execute it
    router.push(`/intent?objective=${encodeURIComponent(query)}`);
  };

  const selectSuggestion = (text: string) => {
    setIntentQuery(text);
    setActiveSuggestion(text);
  };

  return (
    <div className="rounded-[6px] border border-line bg-surface p-4 sm:p-5">
      <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <span className="grid size-5 place-items-center rounded bg-accent/15 text-accent">
              <Sparkles className="size-3" />
            </span>
            <h2 className="text-[14px] font-medium text-ink">
              Intent Command Center
            </h2>
            <span className="rounded-[4px] border border-line bg-surface-elevated px-2 py-0.5 text-[10px] font-medium text-muted">
              Intent Staging
            </span>
          </div>
          <p className="mt-1 text-[12px] text-muted">
            Describe a workspace objective in natural language. Staged objectives
            are routed to the intent pipeline for inspection.
          </p>
        </div>
        <div className="mt-2 flex items-center gap-1.5 text-[11px] text-muted sm:mt-0">
          <span>Focus:</span>
          <kbd className="rounded border border-line bg-surface-elevated px-1.5 py-0.5 font-mono text-[10px] text-ink">
            {typeof navigator !== "undefined" &&
            /Mac|iPod|iPhone|iPad/.test(navigator.userAgent)
              ? "⌘K"
              : "Ctrl+K"}
          </kbd>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="mt-4">
        <div className="relative flex items-center">
          <input
            id="intent-command-input"
            type="text"
            value={intentQuery}
            onChange={(e) => {
              setIntentQuery(e.target.value);
              setActiveSuggestion(null);
            }}
            placeholder="e.g. Find overdue high-priority tasks across all projects..."
            className={cn(
              "h-11 w-full rounded-[4px] border border-line bg-canvas px-3.5 pr-28 text-[13px] text-ink placeholder:text-muted/70",
              focusRing,
            )}
          />
          <div className="absolute right-1.5 flex items-center gap-1.5">
            <button
              type="submit"
              disabled={!intentQuery.trim()}
              className={cn(
                "flex h-8 items-center gap-1.5 rounded-[4px] bg-accent px-3 text-[12px] font-medium text-canvas transition-opacity disabled:cursor-not-allowed disabled:opacity-40",
                focusRing,
              )}
            >
              <span>Stage Intent</span>
              <CornerDownLeft className="size-3.5" />
            </button>
          </div>
        </div>
      </form>

      {/* Contextual Example Objectives */}
      <div className="mt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] font-medium uppercase tracking-wider text-muted">
            Contextual Objectives
          </span>
          <span className="text-[11px] text-muted">Click to populate</span>
        </div>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {demoExampleObjectives.map((obj) => {
            const isSelected = activeSuggestion === obj.text || intentQuery === obj.text;
            return (
              <button
                key={obj.id}
                type="button"
                onClick={() => selectSuggestion(obj.text)}
                className={cn(
                  "flex items-center gap-1.5 rounded-[4px] border px-2.5 py-1 text-left text-[12px] transition-colors",
                  focusRing,
                  isSelected
                    ? "border-accent bg-accent/10 text-ink"
                    : "border-line bg-surface-elevated text-muted hover:border-line hover:text-ink",
                )}
                title={obj.description}
              >
                <span>{obj.label}</span>
                <ArrowRight className="size-3 opacity-60" />
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
