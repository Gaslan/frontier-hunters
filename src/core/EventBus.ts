export type EventListener<TPayload> = (payload: TPayload) => void;

type StoredListener = (payload: unknown) => void;

export class EventBus<TEvents extends object> {
  private readonly listeners = new Map<keyof TEvents, Set<StoredListener>>();

  public on<K extends keyof TEvents>(
    event: K,
    listener: EventListener<TEvents[K]>
  ): () => void {
    let bucket = this.listeners.get(event);
    if (!bucket) {
      bucket = new Set<StoredListener>();
      this.listeners.set(event, bucket);
    }
    const stored = listener as StoredListener;
    bucket.add(stored);

    return () => {
      this.off(event, listener);
    };
  }

  public off<K extends keyof TEvents>(
    event: K,
    listener: EventListener<TEvents[K]>
  ): void {
    const bucket = this.listeners.get(event);
    if (!bucket) {
      return;
    }
    bucket.delete(listener as StoredListener);
    if (bucket.size === 0) {
      this.listeners.delete(event);
    }
  }

  public emit<K extends keyof TEvents>(event: K, payload: TEvents[K]): void {
    const bucket = this.listeners.get(event);
    if (!bucket) {
      return;
    }
    for (const listener of bucket) {
      listener(payload);
    }
  }

  public clear(): void {
    this.listeners.clear();
  }
}
