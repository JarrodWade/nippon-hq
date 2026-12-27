import type { Bootstrap } from "@/lib/contract";
import { placement, planPlacement, type JourneyDay } from "@/lib/journey";

export type Order = { id: string; patch: NonNullable<ReturnType<typeof placement>> };

// Mirror orderSlot: only the moving idea changes anchor, peers get 1-based ranks.
export function applyOrder(data: Bootstrap, { id, patch }: Order): Bootstrap {
  // A collaborative refresh may arrive before PATCH settles. Never bring a
  // newly unscheduled item back from the backlog or move its former peers.
  const moving = data.ideas.find(idea => idea.id === id);
  if (!moving || moving.startTime || moving.scheduledDate !== patch.scheduledDate) return data;
  const ranks = new Map(patch.slotOrder.map((key, i) => [key, i + 1]));
  const ideas = data.ideas.map(idea => {
    const sortOrder = ranks.get(idea.id);
    if (!sortOrder || idea.startTime || idea.scheduledDate !== patch.scheduledDate) return idea;
    return idea.id === id
      ? { ...idea, sortOrder, scheduledDate: patch.scheduledDate, afterKey: patch.afterKey }
      : { ...idea, sortOrder };
  });
  return { ...data, ideas };
}

type Intent = { date: string; id: string; index: number };

// Each PATCH writes a whole slot. Serialize saves, projecting all later moves on
// top of the last confirmed rows. A rejected move then drops out of the projection
// without rolling back other dates, unrelated edits or earlier successful writes.
export function createOrderQueue({
  save, publish, settled,
}: {
  save: (order: Order) => Promise<{ changeId: number | null }>;
  publish: (pending: Order[], committed?: Order) => void;
  settled: (last: { changeId: number | null } | null, failed: boolean) => void;
}) {
  const confirmed = new Map<string, JourneyDay>();
  const queue: Intent[] = [];

  function project() {
    const days = new Map(confirmed);
    return queue.map(({ date, id, index }) => {
      const day = days.get(date)!;
      const plan = planPlacement(day, id, index);
      // After rollback a later move may already be in its intended position.
      if (!plan) return null;
      const next = { date, items: plan.rows };
      days.set(date, next);
      return { order: { id, patch: plan.patch }, next };
    });
  }

  function update(committed?: Order) {
    const moves = project();
    publish(moves.flatMap(move => move ? [move.order] : []), committed);
    return moves[0];
  }

  async function drain() {
    let last = null;
    let failed = false;
    let move = update();
    while (queue.length) {
      let committed: Order | undefined;
      if (move) {
        try {
          last = await save(move.order);
          confirmed.set(move.next.date, move.next);
          committed = move.order;
        } catch {
          failed = true;
        }
      }
      queue.shift();
      move = update(committed);
    }
    confirmed.clear();
    settled(last, failed);
  }

  return (day: JourneyDay, id: string, index: number) => {
    if (!placement(day, id, index)) return;
    if (!confirmed.has(day.date)) confirmed.set(day.date, day);
    queue.push({ date: day.date, id, index });
    if (queue.length === 1) void drain();
    else update();
  };
}
