/** Minimal typed event bus shared by the simulation, renderer and UI. */

export type Unsubscribe = () => void;

export class EventBus {
  private readonly handlers = new Map<string, Set<(payload?: unknown) => void>>();

  on<T = unknown>(event: string, handler: (payload: T) => void): Unsubscribe {
    let set = this.handlers.get(event);
    if (!set) {
      set = new Set();
      this.handlers.set(event, set);
    }
    set.add(handler as (payload?: unknown) => void);
    return () => this.off(event, handler);
  }

  off<T = unknown>(event: string, handler: (payload: T) => void): void {
    const set = this.handlers.get(event);
    if (!set) return;
    set.delete(handler as (payload?: unknown) => void);
    if (set.size === 0) this.handlers.delete(event);
  }

  emit<T = unknown>(event: string, payload?: T): void {
    const set = this.handlers.get(event);
    if (!set) return;
    for (const handler of [...set]) {
      try {
        handler(payload as unknown);
      } catch (err) {
        console.error(`[EventBus] handler for "${event}" failed`, err);
      }
    }
  }
}
