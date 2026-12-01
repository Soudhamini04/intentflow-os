import type { Metadata } from "next";
import { AuditStaging } from "@/components/operations/audit-staging";
import { getLiveAuditLogs } from "@/lib/data/workspace";

export const metadata: Metadata = {
  title: "Audit Logs",
  description:
    "Chronological audit trail and event ledger specification for SpectoV SNH'26.",
};

export default async function AuditPage() {
  const { logs, error } = await getLiveAuditLogs();

  return (
    <div className="flex flex-col gap-6 p-4 sm:p-6 lg:p-8">
      {/* Header */}
      <div className="flex flex-col gap-1 border-b border-line pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-medium tracking-tight text-ink">
            Workspace Audit Ledger
          </h1>
          <p className="mt-1 text-sm text-muted">
            Chronological audit trail recording actor actions, policy enforcements, and verified state mutations.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="rounded-[4px] border border-line bg-surface px-2.5 py-1 font-mono text-[11px] text-muted">
            Status: {error ? "Database Disconnected" : "Live Stream Ready"}
          </span>
        </div>
      </div>

      {error && (
        <div className="rounded-[4px] border border-error/30 bg-error/10 p-3 text-[12px] text-error">
          Audit stream error: {error}
        </div>
      )}

      <AuditStaging logs={logs} />
    </div>
  );
}
