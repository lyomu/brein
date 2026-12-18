import type { Channel, Socket } from 'phoenix';
import { Presence } from 'phoenix';
import * as Y from 'yjs';
import { Awareness, applyAwarenessUpdate, encodeAwarenessUpdate, removeAwarenessStates } from 'y-protocols/awareness';

/** Marks changes that came from elsewhere, so they aren't sent back out. */
const REMOTE = Symbol('remote');

export type NumberedUpdate = { seq: number; data: string };
export type PageState = { state?: string | null; stateSeq: number; updates: NumberedUpdate[] };

/** What the sync needs from the API; injected so it can be tested without one. */
export interface LivePageApi {
  load(): Promise<PageState>;
  append(update: string): Promise<number>;
  /** Edits after `after`; rejects with { code: 'compacted' } when they were folded into a snapshot. */
  since(after: number): Promise<NumberedUpdate[]>;
  snapshot(state: string, upToSeq: number, content: string, text: string): Promise<void>;
  token(): Promise<{ token: string; topic: string }>;
}

export type SaveStatus = 'saved' | 'saving' | 'offline';

/** Where unsent edits are kept on this device, so a reload or dropped connection doesn't lose them. */
export interface PendingStore {
  load(): Promise<string | null>;
  save(update: string | null): Promise<void>;
}
export type Viewer = { membershipId: string; name: string; editing: boolean };

export function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

export function fromBase64(text: string): Uint8Array {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/**
 * One open wiki page (ADR 0012). Local edits go to the API, which numbers them and relays them
 * to everyone else through the gateway. Edits from others are applied in number order; a gap
 * (a missed message) is filled from the API. Cursors travel as Yjs awareness over the page
 * channel. Editors save a snapshot a few seconds after they stop typing.
 */
export class LivePage {
  readonly doc = new Y.Doc();
  readonly awareness = new Awareness(this.doc);
  /** Highest edit number applied with nothing missing below it. */
  lastSeq: number;

  /** Readable content for snapshots; the editor provides it. */
  getContent?: () => { json: unknown; text: string };
  onStatus?: (status: SaveStatus) => void;
  onViewers?: (viewers: Viewer[]) => void;
  onPageEvent?: (type: string) => void;

  private early = new Map<number, string>();
  private pending: Uint8Array[] = [];
  private inFlight: Uint8Array[] | null = null;
  private flushTimer?: ReturnType<typeof setTimeout>;
  private sending = false;
  private retryDelay = 1000;
  private editedSinceSnapshot = false;
  private snapshotTimer?: ReturnType<typeof setTimeout>;
  private lastSnapshotAt = Date.now();
  private catchingUp = false;
  private channel?: Channel;
  private token = '';
  private destroyed = false;

  constructor(
    initial: PageState,
    private readonly api: LivePageApi,
    readonly canEdit: boolean,
    private readonly options: { flushMs?: number; snapshotIdleMs?: number; snapshotMaxMs?: number; store?: PendingStore } = {},
  ) {
    this.lastSeq = initial.stateSeq;
    this.applyState(initial);
    this.doc.on('update', (update: Uint8Array, origin: unknown) => {
      if (origin === REMOTE || !this.canEdit) return;
      this.pending.push(update);
      this.persist();
      this.editedSinceSnapshot = true;
      this.scheduleFlush();
      this.scheduleSnapshot();
    });
    this.awareness.on('update', ({ added, updated, removed }: AwarenessChange, origin: unknown) => {
      if (origin === REMOTE || !this.channel) return;
      const changed = [...added, ...updated, ...removed];
      if (changed.includes(this.doc.clientID)) this.sendAwareness([this.doc.clientID]);
    });
  }

  /** Keeps the unsent edits on this device (as one merged update), or clears them when all are sent. */
  private persist() {
    const store = this.options.store;
    if (!store) return;
    const all = [...(this.inFlight ?? []), ...this.pending];
    void store.save(all.length ? toBase64(Y.mergeUpdates(all)) : null).catch(() => undefined);
  }

  /**
   * Re-queues edits saved on this device that never reached the server (a reload or lost
   * connection). Yjs merges are safe to repeat, so edits that did arrive are harmless. Returns how
   * many were found; they are only sent if this person can still edit the page.
   */
  async restorePending(): Promise<boolean> {
    const stored = await this.options.store?.load().catch(() => null);
    if (!stored || this.destroyed) return false;
    if (this.canEdit) Y.applyUpdate(this.doc, fromBase64(stored)); // a local change: the update handler queues it
    return true;
  }

  /** Applies a stored state and its later edits (merging is safe to repeat). */
  private applyState(state: PageState) {
    if (state.state) Y.applyUpdate(this.doc, fromBase64(state.state), REMOTE);
    this.lastSeq = Math.max(this.lastSeq, state.stateSeq);
    for (const u of state.updates) this.receive(u.seq, u.data);
  }

  /** An edit numbered by the API: applied now if it's next, held if one is missing before it. */
  receive(seq: number, data: string) {
    if (seq <= this.lastSeq) return;
    if (seq !== this.lastSeq + 1) {
      this.early.set(seq, data);
      void this.catchUp();
      return;
    }
    Y.applyUpdate(this.doc, fromBase64(data), REMOTE);
    this.lastSeq = seq;
    let next = this.early.get(this.lastSeq + 1);
    while (next !== undefined) {
      this.early.delete(this.lastSeq + 1);
      Y.applyUpdate(this.doc, fromBase64(next), REMOTE);
      this.lastSeq += 1;
      next = this.early.get(this.lastSeq + 1);
    }
    for (const s of this.early.keys()) if (s <= this.lastSeq) this.early.delete(s);
  }

  /** Fetches edits we missed; if they were folded into a snapshot, merges the whole page again. */
  async catchUp() {
    if (this.catchingUp || this.destroyed) return;
    this.catchingUp = true;
    try {
      for (const u of await this.api.since(this.lastSeq)) this.receive(u.seq, u.data);
    } catch (e) {
      if ((e as { code?: string }).code === 'compacted') this.applyState(await this.api.load());
    } finally {
      this.catchingUp = false;
    }
  }

  private scheduleFlush() {
    clearTimeout(this.flushTimer);
    this.flushTimer = setTimeout(() => void this.flush(), this.options.flushMs ?? 40);
  }

  /** Sends queued local edits as one merged update; retries with backoff while offline. */
  async flush() {
    if (this.sending || this.pending.length === 0 || this.destroyed) return;
    this.sending = true;
    const batch = this.pending;
    this.pending = [];
    this.inFlight = batch;
    const data = toBase64(Y.mergeUpdates(batch));
    this.onStatus?.('saving');
    let seq: number;
    try {
      seq = await this.api.append(data);
    } catch {
      this.sending = false;
      this.inFlight = null;
      this.pending = [...batch, ...this.pending];
      this.onStatus?.('offline');
      clearTimeout(this.flushTimer);
      this.flushTimer = setTimeout(() => void this.flush(), this.retryDelay);
      this.retryDelay = Math.min(this.retryDelay * 2, 30_000);
      return;
    }
    this.sending = false;
    this.inFlight = null;
    this.retryDelay = 1000;
    this.receive(seq, data);
    this.persist();
    if (this.pending.length) this.scheduleFlush();
    else this.onStatus?.('saved');
  }

  private scheduleSnapshot() {
    clearTimeout(this.snapshotTimer);
    const overdue = Date.now() - this.lastSnapshotAt > (this.options.snapshotMaxMs ?? 30_000);
    this.snapshotTimer = setTimeout(() => void this.saveSnapshot(), overdue ? 0 : (this.options.snapshotIdleMs ?? 3000));
  }

  /** Saves the merged state with readable content, covering every edit applied so far. */
  async saveSnapshot() {
    if (!this.canEdit || !this.editedSinceSnapshot || !this.getContent) return;
    await this.flush();
    const { json, text } = this.getContent();
    this.editedSinceSnapshot = false;
    this.lastSnapshotAt = Date.now();
    try {
      await this.api.snapshot(toBase64(Y.encodeStateAsUpdate(this.doc)), this.lastSeq, JSON.stringify(json), text);
    } catch (e) {
      // A newer snapshot from someone else is fine; anything else is retried with the next one.
      if ((e as { code?: string }).code !== 'stale_snapshot') this.editedSinceSnapshot = true;
    }
  }

  /** Joins the page's live channel: others' edits, cursors and who has the page open. */
  connect(socket: Socket, me: { name: string; color: string }) {
    this.awareness.setLocalStateField('user', me);
    const refresh = async () => {
      try {
        const t = await this.api.token();
        this.token = t.token;
        return t.topic;
      } catch {
        return null;
      }
    };
    void refresh().then((topic) => {
      if (!topic || this.destroyed) return;
      const channel = socket.channel(topic, () => ({ token: this.token }));
      this.channel = channel;
      channel.on('update', (m: { seq: number; update: string }) => this.receive(m.seq, m.update));
      channel.on('awareness', (m: { update: string }) => applyAwarenessUpdate(this.awareness, fromBase64(m.update), REMOTE));
      channel.on('event', (e: { type: string }) => this.onPageEvent?.(e.type));
      const presence = new Presence(channel);
      presence.onSync(() => {
        const viewers: Viewer[] = [];
        presence.list((id, { metas }) => {
          const meta = metas[0] as { name?: string; editing?: boolean } | undefined;
          viewers.push({ membershipId: id, name: meta?.name ?? '', editing: Boolean(meta?.editing) });
        });
        this.onViewers?.(viewers);
      });
      // Someone new needs our cursor now, not at the next 15-second renewal.
      presence.onJoin(() => this.sendAwareness([this.doc.clientID]));
      channel.onError(() => void refresh());
      channel
        .join()
        .receive('ok', () => {
          void this.catchUp();
          this.sendAwareness([this.doc.clientID]);
        })
        .receive('error', () => void refresh());
    });
  }

  private sendAwareness(clients: number[]) {
    if (!this.channel) return;
    this.channel.push('awareness', { update: toBase64(encodeAwarenessUpdate(this.awareness, clients)) });
  }

  /** Sends what's left, saves a last snapshot, and leaves the channel. */
  destroy() {
    void this.flush().then(() => this.saveSnapshot());
    removeAwarenessStates(this.awareness, [this.doc.clientID], 'local');
    this.destroyed = true;
    clearTimeout(this.snapshotTimer);
    this.channel?.leave();
    this.awareness.destroy();
  }
}

type AwarenessChange = { added: number[]; updated: number[]; removed: number[] };
