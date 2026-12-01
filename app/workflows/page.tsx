import type { Metadata } from "next";
import { Suspense } from "react";
import { WorkflowsStaging } from "@/components/operations/workflows-staging";
import { getWorkflowHistoryData } from "@/lib/data/workflows";
import { getRequestTimeContext } from "@/lib/server-date";

export const metadata: Metadata = {
  title: "Workflow Runs",
  description:
    "Autonomous execution queue and workflow pipeline monitoring for SpectoV SNH'26.",
};

async function WorkflowsHistoryContent() {
  await getRequestTimeContext();
  const { runs, gateStatus, error } = await getWorkflowHistoryData();

  return (
    <>
      {error && (
        <div className="rounded-[4px] border border-error/30 bg-error/10 p-3 text-[12px] text-error">
          Workflow history error: {error}
        </div>
      )}
      <WorkflowsStaging runs={runs} gateStatus={gateStatus} />
    </>
  );
}

export default function WorkflowsPage() {
  return (
    <div className="flex flex-col gap-6 p-4 sm:p-6 lg:p-8">
      {/* Header */}
      <div className="flex flex-col gap-1 border-b border-line pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-medium tracking-tight text-ink">
            Workflow Execution Runs
          </h1>
          <p className="mt-1 text-sm text-muted">
            Inspect autonomous workflow execution graphs, recovery traces, and real-time step telemetry.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="rounded-[4px] border border-line bg-surface px-2.5 py-1 font-mono text-[11px] text-muted">
            Engine: Phase 3 Active
          </span>
        </div>
      </div>

      <Suspense
        fallback={
          <div className="flex h-36 items-center justify-center rounded-[6px] border border-line bg-surface font-mono text-sm text-muted">
            Loading workflow runs...
          </div>
        }
      >
        <WorkflowsHistoryContent />
      </Suspense>
    </div>
  );
}
