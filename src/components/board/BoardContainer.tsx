"use client";

import { useMemo, useRef, useState } from "react";
import { useDragToPan } from "@/hooks/useDragToPan";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  useSensor,
  useSensors,
  closestCenter,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { arrayMove } from "@dnd-kit/sortable";
import { useCreateTask, useTasks } from "@/hooks/useTasks";
import {
  useCreateTodoList,
  useDeleteTodoList,
  useTodoLists,
} from "@/hooks/useTodoLists";
import { usePeople } from "@/hooks/usePeople";
import { apiFetch } from "@/lib/http/client";
import { taskKeys } from "@/lib/query/keys";
import { BoardColumn } from "@/components/board/BoardColumn";
import { BoardCard } from "@/components/board/BoardCard";
import { BoardCardDetailDialog } from "@/components/board/BoardCardDetailDialog";
import { CreateTodoListDialog } from "@/components/board/CreateTodoListDialog";
import { TaskForm } from "@/components/board/TaskForm";
import { Dialog } from "@/components/ui/Dialog";
import { Button } from "@/components/ui/Button";
import { Switch } from "@/components/ui/Switch";
import { Skeleton } from "@/components/ui/Skeleton";
import { EmptyState } from "@/components/ui/EmptyState";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { useToast } from "@/components/ui/Toast";
import type { TaskWithLabels } from "@/lib/api/entity-types";
import type { TaskPayload, TodoListPayload } from "@/lib/api/schemas";

const UNSORTED_ID = "unsorted";

type ColumnsState = Record<string, TaskWithLabels[]>;

function groupTasksByColumn(tasks: TaskWithLabels[], listIds: string[]): ColumnsState {
  const columns: ColumnsState = {};
  for (const listId of listIds) columns[listId] = [];
  columns[UNSORTED_ID] = [];

  const byPosition = (a: TaskWithLabels, b: TaskWithLabels) => a.position - b.position;
  for (const task of [...tasks].sort(byPosition)) {
    if (!task.list_id) {
      columns[UNSORTED_ID].push(task);
      continue;
    }
    // A list_id that isn't one of ours belongs to a course-scoped list (the
    // global Board only fetches personal lists) — its cards live on the
    // course's own detail page, not here, so they're dropped rather than
    // falling into Miscellaneous.
    if (task.list_id in columns) columns[task.list_id].push(task);
  }
  return columns;
}

function findColumnId(
  itemId: string,
  columns: ColumnsState,
): string | undefined {
  if (itemId in columns) return itemId;
  return Object.keys(columns).find((colId) =>
    columns[colId].some((task) => task.id === itemId),
  );
}

/** Tasks are also Board Cards now (board merge, supabase/migrations/0029_board_merge.sql) — replaces the old flat /tasks list and Course To-Do board with one Trello-like view. */
export function BoardContainer() {
  const { data: tasksData, isLoading: tasksLoading } = useTasks({ limit: 100 });
  const { data: todoListsData, isLoading: todoListsLoading } = useTodoLists({
    limit: 100,
    courseId: "none",
  });
  const { data: peopleData } = usePeople();
  const createTask = useCreateTask();
  const createTodoList = useCreateTodoList();
  const queryClient = useQueryClient();
  const { showToast } = useToast();

  // Memoized: groupTasksByColumn's useMemo below depends on this reference
  // staying stable across renders while todoListsData hasn't changed —
  // `?? []` inline would hand it a fresh array every render (notably while
  // still loading), defeating that memo and looping the render-phase
  // setColumns sync below forever.
  const lists = useMemo(() => todoListsData?.rows ?? [], [todoListsData]);
  const peopleById = useMemo(
    () =>
      new Map(peopleData?.rows.map((person) => [person.id, person.name]) ?? []),
    [peopleData],
  );

  const serverColumns = useMemo(
    () =>
      groupTasksByColumn(
        tasksData?.rows ?? [],
        lists.map((list) => list.id),
      ),
    [tasksData, lists],
  );
  const [columns, setColumns] = useState<ColumnsState>(serverColumns);
  // Adopt fresh server data during render (React's "derive state from props" pattern).
  const [lastServerColumns, setLastServerColumns] = useState(serverColumns);
  if (lastServerColumns !== serverColumns) {
    setLastServerColumns(serverColumns);
    setColumns(serverColumns);
  }

  const [activeId, setActiveId] = useState<string | null>(null);
  const dragStartSnapshotRef = useRef<ColumnsState | null>(null);

  const [showCompleted, setShowCompleted] = useState(false);

  const [isCreateListOpen, setCreateListOpen] = useState(false);
  const [createCardListId, setCreateCardListId] = useState<
    string | null | undefined
  >(undefined);
  const [openCardId, setOpenCardId] = useState<string | null>(null);
  const [deleteListTarget, setDeleteListTarget] = useState<{
    id: string;
    name: string;
  } | null>(null);
  // Bound to whichever list is currently targeted for deletion (or "" when
  // none is — harmless, since mutate is only ever called while a target is
  // set and the confirm dialog is open).
  const deleteTodoList = useDeleteTodoList(deleteListTarget?.id ?? "");

  const scrollRowRef = useRef<HTMLDivElement>(null);
  const dragPan = useDragToPan(scrollRowRef, [lists.length]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
  );

  const persistPositions = useMutation({
    mutationFn: async (
      updates: Array<{
        taskId: string;
        list_id: string | null;
        position: number;
      }>,
    ) => {
      await Promise.all(
        updates.map((update) =>
          apiFetch(`/api/tasks/${update.taskId}`, {
            method: "PATCH",
            body: { list_id: update.list_id, position: update.position },
          }),
        ),
      );
    },
    onError: () => showToast("Could not save the new card order", "error"),
    onSettled: () => queryClient.invalidateQueries({ queryKey: taskKeys.all }),
  });

  function handleDragStart(event: DragStartEvent) {
    dragStartSnapshotRef.current = columns;
    setActiveId(event.active.id as string);
  }

  function handleDragOver(event: DragOverEvent) {
    const { active, over } = event;
    if (!over) return;
    const activeItemId = active.id as string;
    const overItemId = over.id as string;
    if (activeItemId === overItemId) return;

    setColumns((prev) => {
      const activeColId = findColumnId(activeItemId, prev);
      const overColId = findColumnId(overItemId, prev);
      if (!activeColId || !overColId || activeColId === overColId) return prev;

      const activeTasks = [...prev[activeColId]];
      const activeIndex = activeTasks.findIndex(
        (task) => task.id === activeItemId,
      );
      if (activeIndex === -1) return prev;
      const [moved] = activeTasks.splice(activeIndex, 1);

      const overTasks = [...prev[overColId]];
      const overIndex = overTasks.findIndex((task) => task.id === overItemId);
      overTasks.splice(overIndex >= 0 ? overIndex : overTasks.length, 0, moved);

      return { ...prev, [activeColId]: activeTasks, [overColId]: overTasks };
    });
  }

  function handleDragEnd(event: DragEndEvent) {
    setActiveId(null);
    const { active, over } = event;
    const startSnapshot = dragStartSnapshotRef.current;
    dragStartSnapshotRef.current = null;
    if (!over || !startSnapshot) return;

    const activeItemId = active.id as string;
    const overItemId = over.id as string;

    setColumns((prev) => {
      const activeColId = findColumnId(activeItemId, prev);
      if (!activeColId) return prev;

      let finalColumns = prev;
      const overColId = findColumnId(overItemId, prev);
      if (overColId === activeColId) {
        const tasks = prev[activeColId];
        const activeIndex = tasks.findIndex((task) => task.id === activeItemId);
        const overIndex = tasks.findIndex((task) => task.id === overItemId);
        if (
          activeIndex !== -1 &&
          overIndex !== -1 &&
          activeIndex !== overIndex
        ) {
          finalColumns = {
            ...prev,
            [activeColId]: arrayMove(tasks, activeIndex, overIndex),
          };
        }
      }

      const changedColumnIds = new Set<string>();
      for (const colId of new Set([
        ...Object.keys(startSnapshot),
        ...Object.keys(finalColumns),
      ])) {
        const before = (startSnapshot[colId] ?? [])
          .map((task) => task.id)
          .join(",");
        const after = (finalColumns[colId] ?? [])
          .map((task) => task.id)
          .join(",");
        if (before !== after) changedColumnIds.add(colId);
      }

      if (changedColumnIds.size > 0) {
        const updates = [...changedColumnIds].flatMap((colId) =>
          (finalColumns[colId] ?? []).map((task, index) => ({
            taskId: task.id,
            list_id: colId === UNSORTED_ID ? null : colId,
            position: index,
          })),
        );
        persistPositions.mutate(updates);
      }

      return finalColumns;
    });
  }

  const handleCreateList = async (values: TodoListPayload) => {
    try {
      await createTodoList.mutateAsync(values);
      showToast("List created", "success");
      setCreateListOpen(false);
    } catch {
      showToast("Could not create list", "error");
    }
  };

  const handleCreateCard = async (values: TaskPayload) => {
    try {
      await createTask.mutateAsync(values);
      showToast("Card created", "success");
      setCreateCardListId(undefined);
    } catch {
      showToast("Could not create card", "error");
    }
  };

  const handleConfirmDeleteList = async () => {
    if (!deleteListTarget) return;
    try {
      const result = await deleteTodoList.mutateAsync();
      showToast(
        result.cascade.itemsDeleted > 0
          ? `List deleted — ${result.cascade.itemsDeleted} card(s) deleted.`
          : "List deleted.",
        "success",
      );
    } catch {
      showToast("Could not delete list", "error");
    } finally {
      setDeleteListTarget(null);
    }
  };

  const visibleColumns = useMemo(() => {
    if (showCompleted) return columns;
    const filtered: ColumnsState = {};
    for (const [colId, tasks] of Object.entries(columns)) {
      filtered[colId] = tasks.filter((task) => task.status === "Open");
    }
    return filtered;
  }, [columns, showCompleted]);

  const isLoading = tasksLoading || todoListsLoading;
  const activeTask = activeId
    ? Object.values(columns)
        .flat()
        .find((task) => task.id === activeId)
    : undefined;

  return (
    // Bleeds to the page edges, but only up to the section tabs above (the layout's gap-4), never over them.
    <div className="board-atmosphere -mx-6 -mb-6 -mt-4 flex flex-col gap-4 px-6 pb-6 pt-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="font-mono text-xs uppercase tracking-wide text-text-eyebrow">
            Board
          </p>
          <h1 className="mt-1 font-display text-2xl font-semibold text-text-primary">
            Your cards, organized
          </h1>
        </div>
        <div className="flex items-center gap-4">
          <Switch
            checked={showCompleted}
            onCheckedChange={setShowCompleted}
            label="Show completed"
          />
          <div className="flex items-center gap-2">
            <Button variant="secondary" onClick={() => setCreateCardListId(null)}>
              + New card
            </Button>
            <Button onClick={() => setCreateListOpen(true)}>+ New list</Button>
          </div>
        </div>
      </div>

      {isLoading ? (
        <div className="flex gap-3 overflow-x-auto pb-2">
          {[1, 2, 3].map((n) => (
            <Skeleton key={n} className="h-72 w-72 shrink-0" />
          ))}
        </div>
      ) : lists.length === 0 && (columns[UNSORTED_ID] ?? []).length === 0 ? (
        <EmptyState
          title="Board is empty"
          description="Create a list, or add a card straight to Miscellaneous."
        />
      ) : (
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragStart={handleDragStart}
          onDragOver={handleDragOver}
          onDragEnd={handleDragEnd}
        >
          <div className="relative">
            <div
              ref={scrollRowRef}
              onMouseDown={dragPan.onMouseDown}
              className={`scrollbar-hide flex h-[75vh] items-stretch gap-3 overflow-x-auto pb-2 ${dragPan.isPanning ? "cursor-grabbing select-none" : "cursor-grab"}`}
            >
              {lists.map((list) => (
                <BoardColumn
                  key={list.id}
                  id={list.id}
                  name={list.name}
                  tasks={visibleColumns[list.id] ?? []}
                  peopleById={peopleById}
                  isUnsorted={false}
                  onAddCard={() => setCreateCardListId(list.id)}
                  onDeleteList={() =>
                    setDeleteListTarget({ id: list.id, name: list.name })
                  }
                  isDeletingList={deleteTodoList.isPending}
                  onOpenCard={setOpenCardId}
                />
              ))}
              <BoardColumn
                id={UNSORTED_ID}
                name="Miscellaneous"
                tasks={visibleColumns[UNSORTED_ID] ?? []}
                peopleById={peopleById}
                isUnsorted
                onAddCard={() => setCreateCardListId(null)}
                onOpenCard={setOpenCardId}
              />
            </div>
            {dragPan.canScrollLeft && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 left-0 w-10 bg-gradient-to-r from-bg-void to-transparent"
              />
            )}
            {dragPan.canScrollRight && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 right-0 w-10 bg-gradient-to-l from-bg-void to-transparent"
              />
            )}
          </div>

          <DragOverlay>
            {activeTask ? (
              <BoardCard
                task={activeTask}
                personName={
                  activeTask.person_id
                    ? peopleById.get(activeTask.person_id)
                    : undefined
                }
                onOpenCard={() => {}}
              />
            ) : null}
          </DragOverlay>
        </DndContext>
      )}

      <CreateTodoListDialog
        open={isCreateListOpen}
        onClose={() => setCreateListOpen(false)}
        onSubmit={handleCreateList}
      />

      <Dialog
        open={createCardListId !== undefined}
        onClose={() => setCreateCardListId(undefined)}
        title="New card"
      >
        <TaskForm
          defaultListId={createCardListId}
          onSubmit={handleCreateCard}
          onCancel={() => setCreateCardListId(undefined)}
          submitLabel="Create card"
        />
      </Dialog>

      <BoardCardDetailDialog
        taskId={openCardId}
        onClose={() => setOpenCardId(null)}
        onOpenTask={setOpenCardId}
      />

      <ConfirmDialog
        open={deleteListTarget !== null}
        onClose={() => setDeleteListTarget(null)}
        onConfirm={handleConfirmDeleteList}
        title={`Delete "${deleteListTarget?.name}"?`}
        description="Its cards will be deleted too, not moved to Miscellaneous."
        confirmLabel="Delete"
        isConfirming={deleteTodoList.isPending}
      />
    </div>
  );
}
