import type { Metadata } from "next";
import { Suspense } from "react";
import { IntentWorkbench } from "@/components/operations/intent-workbench";
import { getCurrentUserContext } from "@/lib/data/auth";
import { getWorkspaceData } from "@/lib/data/workspace";
import { getWorkflowHistoryData } from "@/lib/data/workflows";
import { interpretObjectiveWithGemini } from "@/lib/intent/gemini";
import { planShortestValidWorkflow, type WorkflowPlan } from "@/lib/intent/planner";
import { listActionRegistryMetadata } from "@/lib/intent/registry";
import type { InterpretedIntent } from "@/lib/intent/schema";
import { buildWorkspaceSnapshot } from "@/lib/intent/snapshot";
import { getRequestTimeContext } from "@/lib/server-date";

export const metadata: Metadata = {
  title: "Intent Command Center",
  description:
    "AI Intent interpretation, shortest-valid-workflow planning, confirmation, and verified execution for SpectoV SNH'26.",
};

async function IntentWorkbenchLoader({
  searchParamsPromise,
}: {
  searchParamsPromise: Promise<{ objective?: string }>;
}) {
  const [resolvedParams, { referenceDate }, userContext, historyData] =
    await Promise.all([
      searchParamsPromise,
      getRequestTimeContext(),
      getCurrentUserContext(),
      getWorkflowHistoryData(),
    ]);

  const queryObjective = resolvedParams.objective?.trim() ?? "";

  let initialIntent: InterpretedIntent | null = null;
  let initialPlan: WorkflowPlan | null = null;

  if (queryObjective.length >= 3) {
    const workspace = await getWorkspaceData();
    if (!workspace.error) {
      initialIntent = await interpretObjectiveWithGemini(queryObjective);
      const snapshot = buildWorkspaceSnapshot({
        projects: workspace.projects,
        tasks: workspace.tasks,
        members: workspace.members,
        referenceDate,
      });
      initialPlan = planShortestValidWorkflow({
        intent: initialIntent,
        snapshot,
        actorRole: userContext.role,
        currentMemberId: userContext.profile?.teamMemberId ?? null,
      });
    }
  }

  return (
    <IntentWorkbench
      initialObjective={queryObjective}
      initialIntent={initialIntent}
      initialPlan={initialPlan}
      actorRole={userContext.role}
      isAuthenticated={userContext.isAuthenticated}
      hasActiveProfile={Boolean(userContext.profile)}
      actorEmail={userContext.user?.email ?? null}
      initialGateStatus={historyData.gateStatus}
      initialRuns={historyData.runs}
      actionRegistry={listActionRegistryMetadata()}
    />
  );
}

export default function IntentPage({
  searchParams,
}: {
  searchParams: Promise<{ objective?: string }>;
}) {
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
            Phase 3 · Intent Engine
          </span>
        </div>
      </div>

      <Suspense
        fallback={
          <div className="flex h-40 items-center justify-center rounded-[6px] border border-line bg-surface font-mono text-sm text-muted">
            Loading Intent Engine...
          </div>
        }
      >
        <IntentWorkbenchLoader searchParamsPromise={searchParams} />
      </Suspense>
    </div>
  );
}
