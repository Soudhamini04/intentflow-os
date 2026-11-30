import { ArrowRight, Workflow } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";

export function WorkflowsStaging() {
  const dagNodes = [
    { id: "1", title: "Objective Input", type: "Input", status: "Armed" },
    { id: "2", title: "DOM Tree Normalizer", type: "Transform", status: "Armed" },
    { id: "3", title: "Action Path Planner", type: "LLM Plan", status: "Standby" },
    { id: "4", title: "Permission Sandbox", type: "Security", status: "Active" },
    { id: "5", title: "Browser Dispatcher", type: "Runtime", status: "Standby" },
    { id: "6", title: "Outcome Verifier", type: "Assertion", status: "Standby" },
  ];

  return (
    <div className="flex flex-col gap-6">
      {/* Notice Banner */}
      <div className="rounded-[6px] border border-line bg-surface p-4 sm:p-5">
        <div className="flex items-start gap-3">
          <div className="grid size-6 shrink-0 place-items-center rounded bg-accent/20 text-accent">
            <Workflow className="size-3.5" />
          </div>
          <div>
            <h2 className="text-[14px] font-medium text-ink">
              Phase 1 Workflow Runtime Standby
            </h2>
            <p className="mt-1 text-[12px] leading-relaxed text-muted">
              Workflow execution engine is currently inactive. In Phase 2, autonomous
              navigation graphs, browser step execution, and live recovery will be
              dispatched here. Zero workflow runs are recorded in Phase 1 to maintain data
              integrity.
            </p>
          </div>
        </div>
      </div>

      {/* Execution Queue Standby */}
      <div className="rounded-[6px] border border-line bg-surface p-4 sm:p-5">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-[14px] font-medium text-ink">
              Execution Dispatch Queue
            </h3>
            <p className="mt-0.5 text-[12px] text-muted">
              Active, queued, and completed autonomous workflow jobs
            </p>
          </div>
          <span className="rounded bg-surface-elevated px-2 py-0.5 font-mono text-[11px] text-muted">
            0 Active Jobs
          </span>
        </div>

        <div className="mt-5">
          <EmptyState
            icon={Workflow}
            title="Workflow dispatch queue is idle"
            description="No workflow runs have been dispatched. Execution jobs will begin streaming once Phase 2 agent adapters are enabled."
          />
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
              Directed acyclic graph (DAG) topology planned for WebIntentOS action navigation
            </p>
          </div>
          <span className="font-mono text-[11px] text-muted">Linear 6-Node Graph</span>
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
                  <span className="size-1.5 rounded-full bg-muted" />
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
