import type { Metadata } from "next";
import { Suspense } from "react";
import { IntentStaging } from "@/components/operations/intent-staging";

export const metadata: Metadata = {
  title: "Intent Command Center",
  description:
    "Intent ingestion, normalization, and compilation staging for SpectoV SNH'26.",
};

export default function IntentPage() {
  return (
    <div className="flex flex-col gap-6 p-4 sm:p-6 lg:p-8">
      {/* Header */}
      <div className="flex flex-col gap-1 border-b border-line pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-medium tracking-tight text-ink">
            Intent Command Center
          </h1>
          <p className="mt-1 text-sm text-muted">
            Translate high-level workspace intent into deterministic, verified execution graphs.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="rounded-[4px] border border-line bg-surface px-2.5 py-1 font-mono text-[11px] text-muted">
            Status: Staging Mode
          </span>
        </div>
      </div>

      <Suspense
        fallback={
          <div className="flex h-32 items-center justify-center rounded-[6px] border border-line bg-surface font-mono text-sm text-muted">
            Loading command center...
          </div>
        }
      >
        <IntentStaging />
      </Suspense>
    </div>
  );
}
