import { ArrowRight, CheckCircle2, Clock, Lock, Workflow, XCircle } from "lucide-react";
import Link from "next/link";
import { EmptyState } from "@/components/ui/empty-state";
import type { WorkflowRunWithSteps } from "@/lib/data/workflows";
import type { MutationGateStatus } from "@/lib/intent/executor";

type WorkflowsStagingProps = {
  runs?: WorkflowRunWithSteps[];
  gateStatus?: MutationGateStatus;
};

export function WorkflowsStaging({
  runs = [],
  gateStatus,
}: WorkflowsStagingProps) {
  const dagNodes = [
    { id: "1", title: "Intent Interpreter", type: "Gemini + Zod", status: "Active" },
    { id: "2", title: "Snapshot & Digest", type: "Anti-TOCTOU", status: "Active" },
    { id: "3", title: "Shortest-Path Planner", type: "Bounded UCS", status: "Active" },
    { id: "4", title: "RBAC & Mutation Gate", type: "Security", status: "Enforced" },
    { id: "5", title: "Controlled RPC Runner", type: "PostgreSQL", status: gateStatus?.liveMutationsEnabled ? "Verified" : "Gated" },
    { id: "6", title: "Outcome Verifier", type: "Assertion", status: "Active" },
  ];

  return (
    <div className="flex flex-col gap-6">
      {/* Status Banner */}
      <div className="rounded-[6px] border border-line bg-surface p-4 sm:p-5">
        <div className="flex items-start gap-3">
          <div className="grid size-6 shrink-0 place-items-center rounded bg-accent/20 text-accent">
            <Workflow className="size-3.5" />
          </div>
          <div>
            <h2 className="text-[14px] font-medium text-ink">
              Phase 3 Workflow Execution History &amp; Runtime Ledger
            </h2>
            <p className="mt-1 text-[12px] leading-relaxed text-muted">
              Persisted workflow runs and step traces captured from{" "}
              <code className="font-mono text-ink">workflow_runs</code> and{" "}
              <code className="font-mono text-ink">workflow_steps</code>.{" "}
              {gateStatus?.reason ??
                "All workflow mutations require verified SQL migrations, Manager authorization, and explicit confirmation."}
            </p>
          </div>
        </div>
      </div>

      {/* Persisted Workflow Runs */}
      <div className="rounded-[6px] border border-line bg-surface p-4 sm:p-5">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-[14px] font-medium text-ink">
              Persisted Workflow Runs
            </h3>
            <p className="mt-0.5 text-[12px] text-muted">
              Verified autonomous workflow executions and step-level postcondition telemetry
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span className="rounded bg-surface-elevated px-2 py-0.5 font-mono text-[11px] text-muted">
              {runs.length} {runs.length === 1 ? "Run" : "Runs"}
            </span>
            <Link
              href="/intent"
              className="rounded-[4px] border border-line bg-surface-elevated px-2.5 py-1 font-mono text-[11px] text-ink hover:border-accent/50"
            >
              Open Intent Console →
            </Link>
          </div>
        </div>

        <div className="mt-5">
          {runs.length === 0 ? (
            <EmptyState
              icon={Workflow}
              title="No persisted workflow runs recorded yet"
              description="Preview and confirm a workflow from the Intent Command Center once SQL migrations and authorization checks are verified."
            />
          ) : (
            <div className="space-y-4">
              {runs.map((run) => (
                <div
                  key={run.id}
                  className="rounded-[6px] border border-line bg-surface-elevated p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[11px] font-medium text-accent">
                        Run #{run.runNumber}
                      </span>
                      <span className="font-mono text-[10px] text-muted">
                        {run.createdAt.slice(0, 19).replace("T", " ")}
                      </span>
                    </div>
                    <span
                      className={
                        run.status === "completed"
                          ? "inline-flex items-center gap-1 rounded bg-success/15 px-2 py-0.5 font-mono text-[10px] text-success"
                          : run.status === "failed"
                            ? "inline-flex items-center gap-1 rounded bg-error/15 px-2 py-0.5 font-mono text-[10px] text-error"
                            : "inline-flex items-center gap-1 rounded bg-warning/15 px-2 py-0.5 font-mono text-[10px] text-warning"
                      }
                    >
                      {run.status === "completed" ? (
                        <CheckCircle2 className="size-3" />
                      ) : run.status === "failed" ? (
                        <XCircle className="size-3" />
                      ) : (
                        <Clock className="size-3" />
                      )}
                      {run.status.toUpperCase()}
                    </span>
                  </div>

                  <p className="mt-2 text-[13px] font-medium text-ink">
                    {run.objective}
                  </p>

                  {run.errorMessage && (
                    <p className="mt-1.5 font-mono text-[11px] text-error">
                      Error: {run.errorMessage}
                    </p>
                  )}

                  {run.steps.length > 0 && (
                    <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                      {run.steps.map((step) => (
                        <div
                          key={step.id}
                          className="rounded-[4px] border border-line bg-canvas p-2.5 text-[11px]"
                        >
                          <div className="flex items-center justify-between font-mono text-[10px]">
                            <span className="text-muted">
                              Step 0{step.stepOrder}
                            </span>
                            <span
                              className={
                                step.status === "completed"
                                  ? "text-success"
                                  : step.status === "failed"
                                    ? "text-error"
                                    : "text-muted"
                              }
                            >
                              {step.status}
                            </span>
                          </div>
                          <p className="mt-1 font-medium text-ink">
                            {step.actionName}
                          </p>
                          {step.expectedPostcondition && (
                            <p className="mt-0.5 text-[10px] text-muted line-clamp-2">
                              {step.expectedPostcondition}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* DAG Workflow Pipeline Topology */}
      <div className="rounded-[6px] border border-line bg-surface p-4 sm:p-5">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-[14px] font-medium text-ink">
              Execution Graph Pipeline Specification
            </h3>
            <p className="mt-0.5 text-[12px] text-muted">
              Deterministic workflow pipeline with RBAC gate, controlled RPC execution, and post-action verification
            </p>
          </div>
          <span className="inline-flex items-center gap-1 font-mono text-[11px] text-muted">
            <Lock className="size-3" />
            6-Stage Verified Pipeline
          </span>
        </div>

        <div className="mt-6 flex flex-col gap-2 md:flex-row md:items-center md:justify-between overflow-x-auto pb-2">
          {dagNodes.map((node, i) => (
            <div key={node.id} className="flex items-center gap-2">
              <div className="flex min-w-[140px] flex-col rounded-[4px] border border-line bg-surface-elevated p-3">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[10px] text-muted">
                    Node 0{node.id}
                  </span>
                  <span className="font-mono text-[10px] text-accent">
                    {node.type}
                  </span>
                </div>
                <h4 className="mt-1.5 text-[12px] font-medium text-ink">
                  {node.title}
                </h4>
                <div className="mt-2 flex items-center gap-1.5">
                  <span className="size-1.5 rounded-full bg-accent" />
                  <span className="font-mono text-[10px] text-muted">
                    {node.status}
                  </span>
                </div>
              </div>
              {i < dagNodes.length - 1 && (
                <ArrowRight className="hidden size-4 shrink-0 text-line md:block" />
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
