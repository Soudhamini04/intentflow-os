import "server-only";
import { createHash, createHmac, randomBytes } from "node:crypto";

type ApprovalStep = {
  step_order: number;
  action_id: string;
  input_payload: Record<string, unknown>;
};

export function canonicalWorkflowDigest(
  snapshotDigest: string,
  steps: ApprovalStep[],
): string {
  const canonical = [...steps]
    .sort((a, b) => a.step_order - b.step_order)
    .map((step) =>
      [
        step.step_order,
        step.action_id,
        step.input_payload.taskId ?? "",
        step.input_payload.newAssigneeId ?? "",
        step.input_payload.newStatus ?? "",
        step.input_payload.expectedUpdatedAt ?? "",
      ].join(":"),
    )
    .join("|");

  return createHash("sha256")
    .update(`${snapshotDigest}||${canonical}`)
    .digest("hex");
}

export function createWorkflowApproval(
  actorId: string,
  snapshotDigest: string,
  steps: ApprovalStep[],
) {
  const secret = process.env.WORKFLOW_APPROVAL_SECRET;

  if (!secret || secret.length < 32) {
    throw new Error(
      "Workflow approval secret is not configured (requires at least 32 characters).",
    );
  }

  if (!actorId || actorId.trim().length === 0) {
    throw new Error("Authenticated actor ID is required for workflow approval.");
  }

  if (!snapshotDigest || snapshotDigest.trim().length < 16) {
    throw new Error("Valid snapshot digest is required for workflow approval.");
  }

  if (!Array.isArray(steps) || steps.length === 0) {
    throw new Error("At least one workflow step is required for approval.");
  }

  const nonce = randomBytes(24).toString("hex");
  const expiresAt = Math.floor(Date.now() / 1000) + 300;
  const digest = canonicalWorkflowDigest(snapshotDigest, steps);

  const payload = [
    actorId,
    digest,
    snapshotDigest,
    nonce,
    expiresAt,
  ].join("|");

  const signature = createHmac("sha256", secret)
    .update(payload)
    .digest("hex");

  return {
    p_confirmation_nonce: nonce,
    p_approval_expires_at: new Date(expiresAt * 1000).toISOString(),
    p_server_approval_signature: signature,
  };
}
