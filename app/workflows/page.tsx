import type { Metadata } from "next";
import { WorkflowsStaging } from "@/components/operations/workflows-staging";

export const metadata: Metadata = {
  title: "Workflow Runs",
  description:
    "Autonomous execution queue and workflow pipeline monitoring for SpectoV SNH'26.",
};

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
            Engine: Standby Mode
          </span>
        </div>
      </div>

      <WorkflowsStaging />
    </div>
  );
}
