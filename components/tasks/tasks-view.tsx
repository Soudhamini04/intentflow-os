"use client";

import {
  ArrowUpDown,
  Filter,
  RotateCcw,
  Search,
} from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import { focusRing } from "@/components/shell/focus";
import { TaskDrawer } from "@/components/tasks/task-drawer";
import { Avatar } from "@/components/ui/avatar";
import { PriorityBadge, StatusBadge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { getDaysOverdue, isTaskOverdue } from "@/lib/metrics";
import type { Priority, Project, Role, Task, TeamMember } from "@/lib/types";
import { cn } from "@/lib/cn";

type TasksViewProps = {
  tasks: Task[];
  projects: Project[];
  members: TeamMember[];
  referenceDate?: string;
  userRole?: Role;
  currentMemberId?: string | null;
  isAuthenticated?: boolean;
};

type SortField = "dueDate" | "priority" | "identifier" | "title" | "status";
type SortDirection = "asc" | "desc";

const priorityWeight: Record<Priority, number> = {
  urgent: 4,
  high: 3,
  medium: 2,
  low: 1,
};

export function TasksView({
  tasks,
  projects,
  members,
  referenceDate,
  userRole = "viewer",
  currentMemberId = null,
  isAuthenticated = false,
}: TasksViewProps) {
  const searchParams = useSearchParams();
  const initialSearch = searchParams.get("search") ?? "";
  const initialProject = searchParams.get("project") ?? "all";
  const initialPriority = searchParams.get("priority") ?? "all";

  const [search, setSearch] = useState(initialSearch);
  const [projectFilter, setProjectFilter] = useState(initialProject);
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [priorityFilter, setPriorityFilter] = useState<string>(initialPriority);
  const [assigneeFilter, setAssigneeFilter] = useState<string>("all");
  const [sortField, setSortField] = useState<SortField>("dueDate");
  const [sortDirection, setSortDirection] = useState<SortDirection>("asc");
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);

  const selectedTask = useMemo(
    () => (selectedTaskId ? tasks.find((t) => t.id === selectedTaskId) ?? null : null),
    [tasks, selectedTaskId],
  );

  const projectMap = useMemo(
    () => new Map(projects.map((p) => [p.id, p])),
    [projects],
  );
  const memberMap = useMemo(
    () => new Map(members.map((m) => [m.id, m])),
    [members],
  );

  const resetFilters = () => {
    setSearch("");
    setProjectFilter("all");
    setStatusFilter("all");
    setPriorityFilter("all");
    setAssigneeFilter("all");
    setSortField("dueDate");
    setSortDirection("asc");
  };

  const isFiltered =
    search !== "" ||
    projectFilter !== "all" ||
    statusFilter !== "all" ||
    priorityFilter !== "all" ||
    assigneeFilter !== "all";

  // Filter and sort tasks
  const filteredTasks = useMemo(() => {
    return tasks
      .filter((task) => {
        // Search filter
        if (search) {
          const q = search.toLowerCase();
          const matchTitle = task.title.toLowerCase().includes(q);
          const matchId = task.identifier.toLowerCase().includes(q);
          const matchDesc = task.description.toLowerCase().includes(q);
          if (!matchTitle && !matchId && !matchDesc) return false;
        }

        // Project filter
        if (projectFilter !== "all" && task.projectId !== projectFilter) {
          return false;
        }

        // Status filter
        if (statusFilter !== "all" && task.status !== statusFilter) {
          return false;
        }

        // Priority filter
        if (priorityFilter !== "all" && task.priority !== priorityFilter) {
          return false;
        }

        // Assignee filter
        if (assigneeFilter === "unassigned") {
          if (task.assigneeId !== null) return false;
        } else if (assigneeFilter !== "all") {
          if (task.assigneeId !== assigneeFilter) return false;
        }

        return true;
      })
      .sort((a, b) => {
        let diff = 0;
        if (sortField === "dueDate") {
          diff = a.dueDate.localeCompare(b.dueDate);
        } else if (sortField === "priority") {
          diff = priorityWeight[b.priority] - priorityWeight[a.priority];
        } else if (sortField === "identifier") {
          diff = a.identifier.localeCompare(b.identifier);
        } else if (sortField === "title") {
          diff = a.title.localeCompare(b.title);
        } else if (sortField === "status") {
          diff = a.status.localeCompare(b.status);
        }
        return sortDirection === "asc" ? diff : -diff;
      });
  }, [
    tasks,
    search,
    projectFilter,
    statusFilter,
    priorityFilter,
    assigneeFilter,
    sortField,
    sortDirection,
  ]);

  const toggleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDirection((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortField(field);
      setSortDirection("asc");
    }
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Search & Filter Toolbar */}
      <div className="rounded-[6px] border border-line bg-surface p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          {/* Search Bar */}
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by ID, title, or keywords..."
              className={cn(
                "h-9 w-full rounded-[4px] border border-line bg-canvas pl-9 pr-3 text-[13px] text-ink placeholder:text-muted/70",
                focusRing,
              )}
            />
          </div>

          {/* Filter Dropdowns */}
          <div className="flex flex-wrap items-center gap-2">
            {/* Project Filter */}
            <select
              value={projectFilter}
              onChange={(e) => setProjectFilter(e.target.value)}
              className={cn(
                "h-9 rounded-[4px] border border-line bg-canvas px-2.5 text-[12px] text-ink",
                focusRing,
              )}
              aria-label="Filter by project"
            >
              <option value="all">All Projects</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.key} · {p.name}
                </option>
              ))}
            </select>

            {/* Status Filter */}
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className={cn(
                "h-9 rounded-[4px] border border-line bg-canvas px-2.5 text-[12px] text-ink",
                focusRing,
              )}
              aria-label="Filter by status"
            >
              <option value="all">All Statuses</option>
              <option value="backlog">Backlog</option>
              <option value="todo">Todo</option>
              <option value="in_progress">In Progress</option>
              <option value="in_review">In Review</option>
              <option value="completed">Completed</option>
            </select>

            {/* Priority Filter */}
            <select
              value={priorityFilter}
              onChange={(e) => setPriorityFilter(e.target.value)}
              className={cn(
                "h-9 rounded-[4px] border border-line bg-canvas px-2.5 text-[12px] text-ink",
                focusRing,
              )}
              aria-label="Filter by priority"
            >
              <option value="all">All Priorities</option>
              <option value="urgent">Urgent</option>
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
            </select>

            {/* Assignee Filter */}
            <select
              value={assigneeFilter}
              onChange={(e) => setAssigneeFilter(e.target.value)}
              className={cn(
                "h-9 rounded-[4px] border border-line bg-canvas px-2.5 text-[12px] text-ink",
                focusRing,
              )}
              aria-label="Filter by assignee"
            >
              <option value="all">All Assignees</option>
              <option value="unassigned">Unassigned Only</option>
              {members.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} ({m.initials})
                </option>
              ))}
            </select>

            {/* Reset Button */}
            {isFiltered && (
              <button
                type="button"
                onClick={resetFilters}
                className={cn(
                  "flex h-9 items-center gap-1.5 rounded-[4px] border border-line bg-surface-elevated px-2.5 text-[12px] text-muted hover:text-ink",
                  focusRing,
                )}
                title="Reset all filters"
              >
                <RotateCcw className="size-3" />
                <span>Reset</span>
              </button>
            )}
          </div>
        </div>

        {/* Status Bar */}
        <div className="mt-3 flex items-center justify-between border-t border-line pt-2 text-[11px] text-muted">
          <span>
            Showing <strong className="text-ink">{filteredTasks.length}</strong> of{" "}
            {tasks.length} workspace tasks
          </span>
          <span>
            Sorted by: {sortField} ({sortDirection})
          </span>
        </div>
      </div>

      {/* Task Table */}
      {filteredTasks.length === 0 ? (
        <EmptyState
          icon={Filter}
          title="No tasks match the selected filters"
          description="Try adjusting your keywords or clearing the active project, status, and assignee filters."
          action={
            <button
              type="button"
              onClick={resetFilters}
              className={cn(
                "rounded-[4px] bg-accent px-3 py-1.5 text-[12px] font-medium text-canvas",
                focusRing,
              )}
            >
              Clear Filters
            </button>
          }
        />
      ) : (
        <div className="overflow-hidden rounded-[6px] border border-line bg-surface">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[12px]">
              <thead className="border-b border-line bg-surface-elevated/60 text-muted">
                <tr>
                  <th
                    className="cursor-pointer px-4 py-3 font-mono text-[11px] font-normal hover:text-ink min-w-[90px] whitespace-nowrap"
                    onClick={() => toggleSort("identifier")}
                  >
                    <div className="flex items-center gap-1">
                      <span>ID</span>
                      <ArrowUpDown className="size-3" />
                    </div>
                  </th>
                  <th
                    className="cursor-pointer px-4 py-3 font-medium hover:text-ink min-w-[220px]"
                    onClick={() => toggleSort("title")}
                  >
                    <div className="flex items-center gap-1">
                      <span>Title</span>
                      <ArrowUpDown className="size-3" />
                    </div>
                  </th>
                  <th className="px-4 py-3 font-medium min-w-[100px] whitespace-nowrap">Project</th>
                  <th
                    className="cursor-pointer px-4 py-3 font-medium hover:text-ink min-w-[100px] whitespace-nowrap"
                    onClick={() => toggleSort("priority")}
                  >
                    <div className="flex items-center gap-1">
                      <span>Priority</span>
                      <ArrowUpDown className="size-3" />
                    </div>
                  </th>
                  <th
                    className="cursor-pointer px-4 py-3 font-medium hover:text-ink min-w-[110px] whitespace-nowrap"
                    onClick={() => toggleSort("status")}
                  >
                    <div className="flex items-center gap-1">
                      <span>Status</span>
                      <ArrowUpDown className="size-3" />
                    </div>
                  </th>
                  <th className="px-4 py-3 font-medium min-w-[140px] whitespace-nowrap">Assignee</th>
                  <th
                    className="cursor-pointer px-4 py-3 text-right font-medium hover:text-ink min-w-[110px] whitespace-nowrap"
                    onClick={() => toggleSort("dueDate")}
                  >
                    <div className="flex items-center justify-end gap-1">
                      <span>Deadline</span>
                      <ArrowUpDown className="size-3" />
                    </div>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {filteredTasks.map((task) => {
                  const project = projectMap.get(task.projectId);
                  const assignee = task.assigneeId
                    ? memberMap.get(task.assigneeId)
                    : null;
                  const isOverdue = isTaskOverdue(task, referenceDate);
                  const daysOverdue = getDaysOverdue(task, referenceDate);
                  const isSelected = selectedTask?.id === task.id;

                  return (
                    <tr
                      key={task.id}
                      onClick={() => setSelectedTaskId(task.id)}
                      className={cn(
                        "cursor-pointer transition-colors hover:bg-surface-elevated",
                        isSelected && "bg-surface-elevated",
                      )}
                    >
                      <td className="px-4 py-3 font-mono text-[11px] text-muted whitespace-nowrap">
                        {task.identifier}
                      </td>
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedTaskId(task.id);
                          }}
                          className={cn(
                            "text-left font-medium text-ink hover:text-accent",
                            focusRing,
                          )}
                        >
                          {task.title}
                        </button>
                        <div className="mt-0.5 line-clamp-1 max-w-md text-[11px] text-muted">
                          {task.description}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <span className="rounded-[3px] border border-line bg-surface-elevated px-1.5 py-0.5 font-mono text-[10px] text-muted">
                          {project?.key ?? "—"}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <PriorityBadge priority={task.priority} />
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge status={task.status} />
                      </td>
                      <td className="px-4 py-3">
                        {assignee ? (
                          <div className="flex items-center gap-2">
                            <Avatar
                              initials={assignee.initials}
                              name={assignee.name}
                              size="sm"
                            />
                            <span className="truncate text-ink">
                              {assignee.name}
                            </span>
                          </div>
                        ) : (
                          <span className="font-mono text-[11px] text-error">
                            Unassigned
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="font-mono text-[11px] text-ink">
                          {task.dueDate}
                        </div>
                        {isOverdue && (
                          <div className="font-mono text-[10px] text-error">
                            +{daysOverdue}d overdue
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Task Drawer */}
      <TaskDrawer
        task={selectedTask}
        project={selectedTask ? projectMap.get(selectedTask.projectId) : undefined}
        assignee={
          selectedTask && selectedTask.assigneeId
            ? memberMap.get(selectedTask.assigneeId)
            : null
        }
        members={members}
        referenceDate={referenceDate}
        userRole={userRole}
        currentMemberId={currentMemberId}
        isAuthenticated={isAuthenticated}
        onClose={() => setSelectedTaskId(null)}
      />
    </div>
  );
}

