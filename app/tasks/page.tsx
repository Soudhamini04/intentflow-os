import type { Metadata } from "next";
import { Suspense } from "react";
import { TasksView } from "@/components/tasks/tasks-view";
import { demoProjects, demoTasks, demoTeamMembers } from "@/lib/demo-data";

export const metadata: Metadata = {
  title: "Tasks",
  description:
    "Task tracking, prioritization, and assignment table for the SpectoV workspace.",
};

export default function TasksPage() {
  return (
    <div className="flex flex-col gap-6 p-4 sm:p-6 lg:p-8">
      {/* Page Header */}
      <div className="flex flex-col gap-1 border-b border-line pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-medium tracking-tight text-ink">
            Workspace Tasks
          </h1>
          <p className="mt-1 text-sm text-muted">
            Track, filter, and inspect project deliverables, priorities, and deadlines.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="rounded-[4px] border border-line bg-surface px-2.5 py-1 font-mono text-[11px] text-muted">
            {demoTasks.length} synthetic tasks
          </span>
        </div>
      </div>

      <Suspense
        fallback={
          <div className="flex h-32 items-center justify-center rounded-[6px] border border-line bg-surface font-mono text-sm text-muted">
            Loading tasks...
          </div>
        }
      >
        <TasksView
          tasks={demoTasks}
          projects={demoProjects}
          members={demoTeamMembers}
        />
      </Suspense>
    </div>
  );
}
