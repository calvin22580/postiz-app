// OURS (2026-12-22): one owner in one tab is never refused (QA R14-003).
// While a card's move, deletion or editor save waits for the server, and then
// for the calendar to reload, the card is held: it can't be dragged, opened or
// deleted again, and it says it's saving. A held card never sends the copy the
// server has just replaced, so only a teammate's change is ever refused.
export type CardHold = 'moving' | 'deleting';

// A card can be held by more than one action at once; the latest one names it.
const holds = new Map<string, CardHold[]>();
const listeners = new Set<() => void>();
export const subscribeHolds = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};
const notify = () => listeners.forEach(listener => listener());

export function cardHeld(id?: string) {
  const held = id ? holds.get(id) : undefined;
  return held?.[held.length - 1];
}

function take(ids: (string | undefined)[], hold: CardHold) {
  const taken = [...new Set(ids)].filter((id): id is string => !!id);
  taken.forEach(id => holds.set(id, [...(holds.get(id) || []), hold]));
  if (taken.length) notify();
  let released = false;
  return { taken: taken.length, release() {
    if (released) return;
    released = true;
    taken.forEach(id => {
      const rest = holds.get(id)?.slice(0, -1) || [];
      if (rest.length) holds.set(id, rest);
      else holds.delete(id);
    });
    if (taken.length) notify();
  } };
}

// Holds the cards for the length of `work`.
export async function holdCards<T>(ids: (string | undefined)[], hold: CardHold, work: () => Promise<T>) {
  const { release } = take(ids, hold);
  try {
    return await work();
  } finally {
    release();
  }
}

// The calendar's reloads (reloadCalendarView). A reload started while an
// earlier one is still out can make SWR drop the earlier one's result, so a
// hold waits for every reload started after it.
let started = 0;
const reloading = new Set<number>();
const waiting = new Set<{ after: number; done: () => void }>();

// Told after each reload, for what sits beside the calendar and is read apart
// from it (next.post.note.tsx).
const reloaded = new Set<() => void>();
export const subscribeReloads = (listener: () => void) => {
  reloaded.add(listener);
  return () => { reloaded.delete(listener); };
};

export function calendarReloading(reload: PromiseLike<unknown>) {
  const reloadNumber = ++started;
  reloading.add(reloadNumber);
  const settled = () => {
    reloading.delete(reloadNumber);
    waiting.forEach(waiter => {
      if (started > waiter.after && ![...reloading].some(n => n > waiter.after)) waiter.done();
    });
    reloaded.forEach(listener => listener());
  };
  Promise.resolve(reload).then(settled, settled);
}

// Holds the cards until the next calendar reload has settled, so they show
// what the server now has. Never longer than `ms`, in case the reload hangs.
// Call it before starting the reload.
export function holdUntilReloaded(ids: (string | undefined)[], hold: CardHold, ms = 15000) {
  const { taken, release } = take(ids, hold);
  if (!taken) return;
  const waiter = { after: started, done: () => {
    clearTimeout(timer);
    waiting.delete(waiter);
    release();
  } };
  const timer = setTimeout(waiter.done, ms);
  waiting.add(waiter);
}
