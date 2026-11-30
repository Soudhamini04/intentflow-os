"use client";

import {
  ArrowRight,
  Cpu,
  Layers,
  Lock,
  ShieldCheck,
  Terminal,
} from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { focusRing } from "@/components/shell/focus";
import { demoExampleObjectives } from "@/lib/demo-data";
import { cn } from "@/lib/cn";

export function IntentStaging() {
  const searchParams = useSearchParams();
  const initialObjective = searchParams.get("objective") ?? "";

  const [objective, setObjective] = useState(
    initialObjective || "Find overdue high-priority tasks across all projects.",
  );

  const pipelineStages = [
    {
      step: 1,
      title: "Intent Ingestion & Normalization",
      description:
        "Parses natural-language objectives into normalized intent tokens, entity references, and constraint bounds.",
      status: "Configured (Phase 2 Gemini Integration)",
      icon: Terminal,
    },
    {
      step: 2,
      title: "Capability & Graph Resolution",
      description:
        "Resolves targeted workspace resources (tasks, projects, team members) and builds the directed dependency graph.",
      status: "Ready for Dispatch",
      icon: Layers,
    },
    {
      step: 3,
      title: "Permission & Safety Boundary Gate",
      description:
        "Enforces actor permission levels (Manager, Member, Viewer) before authorizing workspace state modifications.",
      status: "Policy Enforced",
      icon: Lock,
    },
    {
      step: 4,
      title: "Deterministic Action Verification",
      description:
        "Validates post-execution invariants and emits structured outcome assertions back to the caller.",
      status: "Specification Ready",
      icon: ShieldCheck,
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      {/* Notice Banner */}
      <div className="rounded-[6px] border border-line bg-surface p-4 sm:p-5">
        <div className="flex items-start gap-3">
          <div className="grid size-6 shrink-0 place-items-center rounded bg-accent/20 text-accent">
            <Cpu className="size-3.5" />
          </div>
          <div>
            <h2 className="text-[14px] font-medium text-ink">
              Phase 1 Intent Staging Console
            </h2>
            <p className="mt-1 text-[12px] leading-relaxed text-muted">
              Objectives entered on the dashboard or typed below are transferred to this
              command staging environment. Real execution via the Gemini 2.0 SDK and
              browser action dispatch is scheduled for Phase 2. No AI actions are executed
              in Phase 1.
            </p>
          </div>
        </div>
      </div>

      {/* Objective Input / Staging Area */}
      <div className="rounded-[6px] border border-line bg-surface p-4 sm:p-5">
        <div className="flex items-center justify-between">
          <span className="font-mono text-[11px] uppercase tracking-wider text-muted">
            Staged Objective
          </span>
          <span className="rounded bg-accent/10 px-2 py-0.5 font-mono text-[10px] text-accent">
            Staged in Memory
          </span>
        </div>

        <div className="mt-3">
          <textarea
            rows={3}
            value={objective}
            onChange={(e) => setObjective(e.target.value)}
            placeholder="Enter an objective in natural language..."
            className={cn(
              "w-full rounded-[4px] border border-line bg-canvas p-3 font-mono text-[13px] text-ink placeholder:text-muted/70",
              focusRing,
            )}
          />
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-muted">Preset Objectives:</span>
            {demoExampleObjectives.slice(0, 3).map((ex) => (
              <button
                key={ex.id}
                type="button"
                onClick={() => setObjective(ex.text)}
                className={cn(
                  "rounded-[4px] border border-line bg-surface-elevated px-2 py-1 font-mono text-[10px] text-muted hover:border-line hover:text-ink",
                  focusRing,
                )}
              >
                {ex.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled
              className="flex items-center gap-1.5 rounded-[4px] border border-line bg-surface-elevated px-3 py-1.5 font-mono text-[11px] text-muted cursor-not-allowed opacity-60"
              title="Execution runtime activates in Phase 2"
            >
              <span>Compile & Execute (Phase 2)</span>
              <ArrowRight className="size-3" />
            </button>
          </div>
        </div>
      </div>

      {/* 4-Stage Intent Compilation Pipeline */}
      <div className="rounded-[6px] border border-line bg-surface p-4 sm:p-5">
        <h3 className="text-[14px] font-medium text-ink">
          Intent Compilation Pipeline Architecture
        </h3>
        <p className="mt-0.5 text-[12px] text-muted">
          Execution lifecycle specification for WebIntentOS (Problem ID: SNH-WD-05)
        </p>

        <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
          {pipelineStages.map((stage) => {
            const Icon = stage.icon;

            return (
              <div
                key={stage.step}
                className="flex flex-col justify-between rounded-[4px] border border-line bg-surface-elevated p-4"
              >
                <div>
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[11px] font-medium text-accent">
                      Stage 0{stage.step}
                    </span>
                    <Icon className="size-4 text-muted" />
                  </div>
                  <h4 className="mt-2 text-[13px] font-medium text-ink">
                    {stage.title}
                  </h4>
                  <p className="mt-1 text-[11px] leading-relaxed text-muted">
                    {stage.description}
                  </p>
                </div>
                <div className="mt-4 border-t border-line/60 pt-2 font-mono text-[10px] text-muted">
                  {stage.status}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
