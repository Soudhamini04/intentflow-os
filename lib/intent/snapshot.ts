import { createHash } from "node:crypto";
import { getDaysOverdue, isTaskOverdue } from "../date";
import type { Priority, Project, Task, TeamMember } from "../types";
import type { InterpretedIntent } from "./schema";

export type WorkspaceSnapshot = {
  projects: Project[];
  tasks: Task[];
  members: TeamMember[];
  referenceDate: string;
  capturedAt: string;
  snapshotDigest: string;
};

export type SnapshotDriftItem = {
  kind: "task_added" | "task_removed" | "task_changed" | "member_changed";
  id: string;
  label: string;
  summary: string;
};

export type StaleStateCheck = {
  isStale: boolean;
  expectedDigest: string;
  actualDigest: string;
  reason?: string;
  drifts?: SnapshotDriftItem[];
};

const PRIORITY_WEIGHT: Record<Priority, number> = {
  urgent: 4,
  high: 3,
  medium: 2,
  low: 1,
};

export function computeWorkspaceSnapshotDigest(params: {
  tasks: Task[];
  members: TeamMember[];
  referenceDate: string;
}): string {
  const canonicalTasks = [...params.tasks]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((t) => ({
      id: t.id,
      identifier: t.identifier,
      assigneeId: t.assigneeId,
      priority: t.priority,
      status: t.status,
      dueDate: t.dueDate,
      updatedAt: t.updatedAt,
    }));

  const canonicalMembers = [...params.members]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((m) => ({
      id: m.id,
      availability: m.availability,
      maxCapacity: m.maxCapacity,
      currentWorkload: m.currentWorkload,
      isAssignable: m.isAssignable ?? true,
    }));

  return createHash("sha256")
    .update(
      JSON.stringify({
        referenceDate: params.referenceDate,
        tasks: canonicalTasks,
        members: canonicalMembers,
      }),
    )
    .digest("hex");
}

export function buildWorkspaceSnapshot(params: {
  projects: Project[];
  tasks: Task[];
  members: TeamMember[];
  referenceDate: string;
  capturedAt?: string;
}): WorkspaceSnapshot {
  const snapshotDigest = computeWorkspaceSnapshotDigest({
    tasks: params.tasks,
    members: params.members,
    referenceDate: params.referenceDate,
  });

  return {
    projects: params.projects,
    tasks: params.tasks,
    members: params.members,
    referenceDate: params.referenceDate,
    capturedAt: params.capturedAt ?? new Date().toISOString(),
    snapshotDigest,
  };
}

export function detectStaleSnapshot(
  expectedDigest: string,
  currentSnapshot: WorkspaceSnapshot,
): StaleStateCheck {
  if (expectedDigest === currentSnapshot.snapshotDigest) {
    return {
      isStale: false,
      expectedDigest,
      actualDigest: currentSnapshot.snapshotDigest,
    };
  }

  return {
    isStale: true,
    expectedDigest,
    actualDigest: currentSnapshot.snapshotDigest,
    reason:
      "Workspace tasks or team capacity changed since this workflow plan was generated. Re-interpret or re-plan against the latest snapshot before executing.",
  };
}

export function diffWorkspaceSnapshots(
  before: WorkspaceSnapshot,
  after: WorkspaceSnapshot,
): SnapshotDriftItem[] {
  const drifts: SnapshotDriftItem[] = [];
  const beforeTaskMap = new Map(before.tasks.map((t) => [t.id, t]));
  const afterTaskMap = new Map(after.tasks.map((t) => [t.id, t]));
  const afterMemberMap = new Map(after.members.map((m) => [m.id, m]));
  const beforeMemberMap = new Map(before.members.map((m) => [m.id, m]));

  for (const afterTask of after.tasks) {
    const prev = beforeTaskMap.get(afterTask.id);
    if (!prev) {
      drifts.push({
        kind: "task_added",
        id: afterTask.id,
        label: afterTask.identifier,
        summary: `New task ${afterTask.identifier} appeared in workspace.`,
      });
      continue;
    }

    const changes: string[] = [];
    if (prev.assigneeId !== afterTask.assigneeId) {
      const prevName = prev.assigneeId
        ? beforeMemberMap.get(prev.assigneeId)?.name ?? prev.assigneeId
        : "Unassigned";
      const nextName = afterTask.assigneeId
        ? afterMemberMap.get(afterTask.assigneeId)?.name ?? afterTask.assigneeId
        : "Unassigned";
      changes.push(`assignee ${prevName} → ${nextName}`);
    }
    if (prev.status !== afterTask.status) {
      changes.push(`status ${prev.status} → ${afterTask.status}`);
    }
    if (prev.priority !== afterTask.priority) {
      changes.push(`priority ${prev.priority} → ${afterTask.priority}`);
    }
    if (prev.dueDate !== afterTask.dueDate) {
      changes.push(`dueDate ${prev.dueDate} → ${afterTask.dueDate}`);
    }
    if (changes.length === 0 && prev.updatedAt !== afterTask.updatedAt) {
      changes.push(`updatedAt changed (${prev.updatedAt} → ${afterTask.updatedAt})`);
    }
    if (changes.length > 0) {
      drifts.push({
        kind: "task_changed",
        id: afterTask.id,
        label: afterTask.identifier,
        summary: `${afterTask.identifier}: ${changes.join(", ")}`,
      });
    }
  }

  for (const prevTask of before.tasks) {
    if (!afterTaskMap.has(prevTask.id)) {
      drifts.push({
        kind: "task_removed",
        id: prevTask.id,
        label: prevTask.identifier,
        summary: `Task ${prevTask.identifier} was removed from workspace.`,
      });
    }
  }

  for (const afterMember of after.members) {
    const prev = beforeMemberMap.get(afterMember.id);
    if (!prev) continue;
    const changes: string[] = [];
    if (prev.availability !== afterMember.availability) {
      changes.push(
        `availability ${prev.availability} → ${afterMember.availability}`,
      );
    }
    if ((prev.isAssignable ?? true) !== (afterMember.isAssignable ?? true)) {
      changes.push(
        `assignable ${prev.isAssignable ?? true} → ${afterMember.isAssignable ?? true}`,
      );
    }
    if (
      prev.currentWorkload !== afterMember.currentWorkload ||
      prev.maxCapacity !== afterMember.maxCapacity
    ) {
      changes.push(
        `workload ${prev.currentWorkload}/${prev.maxCapacity} → ${afterMember.currentWorkload}/${afterMember.maxCapacity}`,
      );
    }
    if (changes.length > 0) {
      drifts.push({
        kind: "member_changed",
        id: afterMember.id,
        label: afterMember.name,
        summary: `${afterMember.name}: ${changes.join(", ")}`,
      });
    }
  }

  return drifts;
}

export function filterMatchingTasks(
  intent: InterpretedIntent,
  snapshot: WorkspaceSnapshot,
): Task[] {
  const projectKeyById = new Map(
    snapshot.projects.map((p) => [p.id, p.key.toUpperCase()]),
  );
  const memberById = new Map(snapshot.members.map((m) => [m.id, m]));
  const filters = intent.taskFilters;

  return snapshot.tasks
    .filter((task) => {
      if (filters.taskIdentifiers.length > 0) {
        const idSet = new Set(
          filters.taskIdentifiers.map((id) => id.toUpperCase()),
        );
        if (!idSet.has(task.identifier.toUpperCase())) return false;
      }

      if (filters.projectKeys.length > 0) {
        const keySet = new Set(filters.projectKeys.map((k) => k.toUpperCase()));
        const projKey = projectKeyById.get(task.projectId);
        if (!projKey || !keySet.has(projKey)) return false;
      }

      if (filters.priorities.length > 0) {
        if (!filters.priorities.includes(task.priority)) return false;
      }

      if (filters.statuses.length > 0) {
        if (!filters.statuses.includes(task.status)) return false;
      }

      if (filters.excludeCompleted && task.status === "completed") {
        return false;
      }

      if (filters.overdueOnly && !isTaskOverdue(task, snapshot.referenceDate)) {
        return false;
      }

      if (filters.unassignedOnly && task.assigneeId !== null) {
        return false;
      }

      if (filters.unavailableAssigneeOnly) {
        if (!task.assigneeId) return false;
        const assignee = memberById.get(task.assigneeId);
        if (!assignee || assignee.availability !== "unavailable") {
          return false;
        }
      }

      return true;
    })
    .sort((a, b) => {
      const pDiff = PRIORITY_WEIGHT[b.priority] - PRIORITY_WEIGHT[a.priority];
      if (pDiff !== 0) return pDiff;
      const oDiff =
        getDaysOverdue(b, snapshot.referenceDate) -
        getDaysOverdue(a, snapshot.referenceDate);
      if (oDiff !== 0) return oDiff;
      return a.identifier.localeCompare(b.identifier);
    });
}

export type EligibleDeveloperOption = {
  member: TeamMember;
  currentLoad: number;
  remainingCapacity: number;
};

export function getEligibleDevelopers(
  snapshot: WorkspaceSnapshot,
  projectedLoads: Record<string, number> = {},
): EligibleDeveloperOption[] {
  return snapshot.members
    .map((member) => {
      const currentLoad =
        projectedLoads[member.id] ?? member.currentWorkload;
      const remainingCapacity = Math.max(0, member.maxCapacity - currentLoad);
      return {
        member,
        currentLoad,
        remainingCapacity,
      };
    })
    .filter(
      (entry) =>
        entry.member.availability === "available" &&
        entry.member.isAssignable !== false &&
        entry.remainingCapacity > 0,
    )
    .sort((a, b) => {
      if (a.currentLoad !== b.currentLoad) {
        return a.currentLoad - b.currentLoad;
      }
      if (b.remainingCapacity !== a.remainingCapacity) {
        return b.remainingCapacity - a.remainingCapacity;
      }
      const nameDiff = a.member.name.localeCompare(b.member.name);
      if (nameDiff !== 0) return nameDiff;
      return a.member.id.localeCompare(b.member.id);
    });
}
