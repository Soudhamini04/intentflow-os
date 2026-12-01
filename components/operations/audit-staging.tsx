import { ScrollText } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import type { AuditLogEntry } from "@/lib/types";

type AuditStagingProps = {
  logs?: AuditLogEntry[];
};

export function AuditStaging({ logs = [] }: AuditStagingProps) {
  const schemaFields = [
    {
      field: "id",
      type: "UUID",
      description: "Unique chronological event identifier generated at row insertion.",
    },
    {
      field: "timestamp",
      type: "TIMESTAMPTZ",
      description: "Precise UTC timestamp recorded at action execution.",
    },
    {
      field: "actor_id / actor_email",
      type: "UUID / TEXT",
      description: "Authenticated workspace member or system agent issuing the action.",
    },
    {
      field: "action_type",
      type: "TEXT",
      description: "Standardized action verb (e.g. TASK_REASSIGNED, TASK_STATUS_UPDATED).",
    },
    {
      field: "payload_diff",
      type: "JSONB",
      description: "Structured before-and-after state transition diff.",
    },
    {
      field: "outcome_status",
      type: "TEXT",
      description: "Execution outcome status (e.g. SUCCESS, FAILED).",
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      {/* Notice Banner */}
      <div className="rounded-[6px] border border-line bg-surface p-4 sm:p-5">
        <div className="flex items-start gap-3">
          <div className="grid size-6 shrink-0 place-items-center rounded bg-accent/20 text-accent">
            <ScrollText className="size-3.5" />
          </div>
          <div>
            <h2 className="text-[14px] font-medium text-ink">
              Verified Audit Log Stream
            </h2>
            <p className="mt-1 text-[12px] leading-relaxed text-muted">
              Live audit events captured directly from the database <code className="font-mono text-ink">audit_logs</code> table.
              All records are generated server-side within the same atomic transaction as the underlying state mutation.
              No synthetic or fabricated audit events are displayed.
            </p>
          </div>
        </div>
      </div>

      {/* Audit Log Table */}
      <div className="rounded-[6px] border border-line bg-surface p-4 sm:p-5">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-[14px] font-medium text-ink">
              Workspace Audit Stream
            </h3>
            <p className="mt-0.5 text-[12px] text-muted">
              Live chronological log of verified workspace state mutations
            </p>
          </div>
          <span className="rounded bg-surface-elevated px-2 py-0.5 font-mono text-[11px] text-muted">
            {logs.length} Recorded {logs.length === 1 ? "Event" : "Events"}
          </span>
        </div>

        <div className="mt-4">
          {logs.length === 0 ? (
            <EmptyState
              icon={ScrollText}
              title="No audit events recorded yet"
              description="Audit records are emitted automatically by database functions upon verified task reassignments, status transitions, and workflow executions."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[12px]">
                <thead>
                  <tr className="border-b border-line text-muted">
                    <th className="pb-2 font-mono text-[11px] font-normal">Timestamp</th>
                    <th className="pb-2 font-medium">Actor</th>
                    <th className="pb-2 font-medium">Role</th>
                    <th className="pb-2 font-medium">Action</th>
                    <th className="pb-2 font-medium">Target</th>
                    <th className="pb-2 font-medium">State Diff (Before → After)</th>
                    <th className="pb-2 text-right font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {logs.map((log) => (
                    <tr key={log.id} className="group hover:bg-surface-elevated/50">
                      <td className="py-3 pr-3 font-mono text-[11px] text-muted whitespace-nowrap">
                        {log.timestamp.slice(0, 19).replace("T", " ")}
                      </td>
                      <td className="py-3 pr-3 text-ink">
                        {log.actorEmail || "System Agent"}
                      </td>
                      <td className="py-3 pr-3">
                        <span className="rounded bg-surface-elevated px-1.5 py-0.5 font-mono text-[10px] text-muted uppercase">
                          {log.actorRole || "system"}
                        </span>
                      </td>
                      <td className="py-3 pr-3">
                        <span className="rounded-[3px] border border-line bg-surface-elevated px-1.5 py-0.5 font-mono text-[10px] text-ink">
                          {log.actionType}
                        </span>
                      </td>
                      <td className="py-3 pr-3 text-muted font-mono text-[11px]">
                        {log.targetId || "—"}
                      </td>
                      <td className="py-3 pr-3 font-mono text-[10px] text-muted max-w-xs">
                        {Object.keys(log.payloadDiff).length > 0 ? (
                          <code className="block truncate" title={JSON.stringify(log.payloadDiff)}>
                            {JSON.stringify(log.payloadDiff)}
                          </code>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="py-3 text-right">
                        <span
                          className={
                            log.outcomeStatus === "SUCCESS"
                              ? "rounded bg-success/15 px-2 py-0.5 font-mono text-[10px] text-success"
                              : "rounded bg-error/15 px-2 py-0.5 font-mono text-[10px] text-error"
                          }
                        >
                          {log.outcomeStatus}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Audit Schema Specification */}
      <div className="rounded-[6px] border border-line bg-surface p-4 sm:p-5">
        <h3 className="text-[14px] font-medium text-ink">
          Audit Event Schema Specification
        </h3>
        <p className="mt-0.5 text-[12px] text-muted">
          Formal field contract stored in PostgreSQL for event traceability
        </p>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-[12px]">
            <thead>
              <tr className="border-b border-line text-muted">
                <th className="pb-2 font-mono text-[11px] font-normal">Field Name</th>
                <th className="pb-2 font-mono text-[11px] font-normal">Data Type</th>
                <th className="pb-2 font-medium">Specification & Intended Use</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {schemaFields.map((field) => (
                <tr key={field.field}>
                  <td className="py-2.5 font-mono text-[11px] text-accent">
                    {field.field}
                  </td>
                  <td className="py-2.5 font-mono text-[11px] text-muted">
                    {field.type}
                  </td>
                  <td className="py-2.5 text-muted">{field.description}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
