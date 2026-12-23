import { z } from "zod";
import { changeMachine } from "./change-machine.ts";
import { taskConflicts, type PlanData } from "./planning.ts";
import { reorderList } from "./reorder-list.ts";
import { canMoveTask, resolveTimeMove } from "./reorder-tasks.ts";
import { scheduleChanges, taskChanges } from "./task-changes.ts";

const id = z.string().uuid();
const start = z.iso.datetime().refine(value => Date.parse(value) % 1800000 === 0);
const drag = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("time"), sourceId: id, start, mode: z.enum(["move","shift","swap"]), targetId: id.optional() }),
  z.strictObject({ kind: z.literal("machine"), sourceId: id, equipmentId: id, start }),
  z.strictObject({ kind: z.literal("list"), sourceId: id, targetId: id, after: z.boolean() }),
]);
export type DragMove = z.infer<typeof drag>;
export const dragSchema = z.array(drag).min(1).max(100);

export function applyDrag(data: PlanData, move: DragMove): PlanData {
  const source = data.tasks.find(task => task.id === move.sourceId);
  if (!source || !canMoveTask(source) || source.actualStart || data.logs.some(log => log.taskId === source.id)) {
    throw new Error("移動できるのは実績がなく、固定されていない未着手の予定だけです。");
  }
  if (move.kind === "list") return reorderList(data, move.sourceId, move.targetId, move.after);
  if (move.kind === "machine") return changeMachine(data, move.sourceId, move.equipmentId, move.start);
  return resolveTimeMove(data, move.sourceId, move.start, move.mode, move.targetId);
}

// The browser supplies gestures only. Recalculate from the current DB snapshot on the server.
export function replayDrags(data: PlanData, moves: DragMove[]) {
  const result = moves.reduce(applyDrag, data);
  if (!scheduleChanges(data.tasks, result.tasks).length) return [];
  if (taskConflicts(result.tasks).length) throw new Error("設備の重複があるため保存できません。");
  const before = new Map(data.tasks.map(task => [task.id, task]));
  return result.tasks.flatMap(task => {
    const old = before.get(task.id);
    if (!old) throw new Error("予定の追加は管理者のみです。");
    const fields = taskChanges(old, task);
    if (!fields.length) return [];
    if (old.status !== "pending" || old.actualStart || data.logs.some(log => log.taskId === old.id) ||
        (old.fixed && fields.some(field => field !== "加工順"))) {
      throw new Error("実績のある予定や固定予定は移動できません。");
    }
    const { id, equipmentId, earliestStart, plannedStart, plannedEnd, priority, segments } = task;
    return [{ id, equipmentId, earliestStart, plannedStart, plannedEnd, priority, segments }];
  });
}
