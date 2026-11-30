import { ScrollText } from "lucide-react";

export function AuditStaging() {
  const genesisEvent = {
    id: "EVT-0001",
    timestamp: "2026-11-30T09:00:00Z",
    actor: "system.genesis",
    action: "WORKSPACE_INITIALIZED",
    target: "SpectoV SNH'26 Workspace",
    details: "IntentFlow OS initialized with centralized synthetic demo dataset.",
    status: "RECORDED",
  };

  const schemaFields = [
    {
      field: "event_id",
      type: "string (UUID)",
      description: "Unique chronological event identifier generated at ingestion.",
    },
    {
      field: "timestamp",
      type: "ISO-8601",
      description: "Precise UTC timestamp recorded at action dispatch.",
    },
    {
      field: "actor_id",
      type: "string",
      description: "Authenticated workspace member or system agent issuing intent.",
    },
    {
      field: "action_type",
      type: "enum",
      description: "Standardized action verb (e.g. TASK_REASSIGN, INTENT_DISPATCH).",
    },
    {
      field: "payload_diff",
      type: "JSON",
      description: "Structured before-and-after state transition diff.",
    },
    {
      field: "outcome_status",
      type: "enum",
      description: "Status indicator (SUCCESS, REJECTED_BY_POLICY, FAILED).",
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
              Phase 1 Audit Log Specification & Standby
            </h2>
            <p className="mt-1 text-[12px] leading-relaxed text-muted">
              The audit logging system is configured to capture chronological workspace
              events once the workflow runtime and verified actions are activated in
              Phase 2. To preserve integrity, no synthetic action events are fabricated.
              Only the system genesis initialization is recorded.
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
              Chronological log of workspace state modifications
            </p>
          </div>
          <span className="rounded bg-surface-elevated px-2 py-0.5 font-mono text-[11px] text-muted">
            1 Recorded Event
          </span>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-[12px]">
            <thead>
              <tr className="border-b border-line text-muted">
                <th className="pb-2 font-mono text-[11px] font-normal">Event ID</th>
                <th className="pb-2 font-mono text-[11px] font-normal">Timestamp</th>
                <th className="pb-2 font-medium">Actor</th>
                <th className="pb-2 font-medium">Action</th>
                <th className="pb-2 font-medium">Target</th>
                <th className="pb-2 text-right font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              <tr className="group hover:bg-surface-elevated/50">
                <td className="py-3 font-mono text-[11px] text-accent">
                  {genesisEvent.id}
                </td>
                <td className="py-3 font-mono text-[11px] text-muted">
                  {genesisEvent.timestamp}
                </td>
                <td className="py-3 font-mono text-[11px] text-ink">
                  {genesisEvent.actor}
                </td>
                <td className="py-3">
                  <span className="rounded-[3px] border border-line bg-surface-elevated px-1.5 py-0.5 font-mono text-[10px] text-ink">
                    {genesisEvent.action}
                  </span>
                </td>
                <td className="py-3 text-muted">{genesisEvent.target}</td>
                <td className="py-3 text-right">
                  <span className="rounded bg-success/15 px-2 py-0.5 font-mono text-[10px] text-success">
                    {genesisEvent.status}
                  </span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      {/* Audit Schema Specification */}
      <div className="rounded-[6px] border border-line bg-surface p-4 sm:p-5">
        <h3 className="text-[14px] font-medium text-ink">
          Audit Event Schema Specification
        </h3>
        <p className="mt-0.5 text-[12px] text-muted">
          Formal field contract for Phase 2 action event streaming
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
