import * as Y from 'yjs';

import { LivePage, fromBase64, toBase64, type LivePageApi, type NumberedUpdate } from '@/lib/wiki/live-page';

/**
 * A stand-in for the API and gateway: numbers each edit, keeps the log, can fold it into a
 * snapshot, and relays edits to every connected page (optionally dropping some, like a lost
 * message).
 */
class FakeServer {
  log: NumberedUpdate[] = [];
  state: string | null = null;
  stateSeq = 0;
  pages: LivePage[] = [];
  drop = false;

  api(): LivePageApi {
    return {
      load: async () => ({ state: this.state, stateSeq: this.stateSeq, updates: this.log.filter((u) => u.seq > this.stateSeq) }),
      append: async (data) => {
        const seq = (this.log.at(-1)?.seq ?? this.stateSeq) + 1;
        this.log.push({ seq, data });
        if (!this.drop) for (const p of this.pages) p.receive(seq, data);
        return seq;
      },
      since: async (after) => {
        if (after < this.stateSeq) throw Object.assign(new Error('compacted'), { code: 'compacted' });
        return this.log.filter((u) => u.seq > after);
      },
      snapshot: async (state, upToSeq) => {
        if (upToSeq < this.stateSeq) throw Object.assign(new Error('stale'), { code: 'stale_snapshot' });
        this.state = state;
        this.stateSeq = upToSeq;
        this.log = this.log.filter((u) => u.seq > upToSeq);
      },
      token: async () => ({ token: 't', topic: 'page:p' }),
    };
  }

  open(canEdit = true) {
    const page = new LivePage(
      { state: this.state, stateSeq: this.stateSeq, updates: this.log.filter((u) => u.seq > this.stateSeq) },
      this.api(),
      canEdit,
      { flushMs: 0, snapshotIdleMs: 10_000 },
    );
    page.getContent = () => ({ json: { type: 'doc' }, text: text(page) });
    this.pages.push(page);
    return page;
  }
}

const text = (p: LivePage) => p.doc.getText('t').toString();
const settle = () => new Promise((r) => setTimeout(r, 20));

describe('live page sync', () => {
  it('merges two people typing at once', async () => {
    const server = new FakeServer();
    const a = server.open();
    const b = server.open();
    a.doc.getText('t').insert(0, 'Hello');
    await settle();
    b.doc.getText('t').insert(5, ' world');
    a.doc.getText('t').insert(0, '» ');
    await settle();
    expect(text(a)).toBe('» Hello world');
    expect(text(b)).toBe(text(a));
    expect(a.lastSeq).toBe(server.log.length);
  });

  it('fills a gap from the API when a relayed edit goes missing', async () => {
    const server = new FakeServer();
    const a = server.open();
    const b = server.open();
    server.drop = true;
    a.doc.getText('t').insert(0, 'lost ');
    await settle();
    server.drop = false;
    a.doc.getText('t').insert(5, 'and found');
    await settle();
    expect(text(b)).toBe('lost and found');
  });

  it('opens from a snapshot plus later edits, and reloads when it fell behind a snapshot', async () => {
    const server = new FakeServer();
    const a = server.open();
    a.doc.getText('t').insert(0, 'one');
    await settle();
    await a.saveSnapshot();
    expect(server.stateSeq).toBe(1);
    a.doc.getText('t').insert(3, ' two');
    await settle();
    const late = server.open();
    expect(text(late)).toBe('one two');

    // A reader that missed edits folded into a newer snapshot merges the whole page again.
    const behind = server.open();
    server.drop = true;
    a.doc.getText('t').insert(7, ' three');
    await settle();
    await a.saveSnapshot();
    server.drop = false;
    await behind.catchUp();
    expect(text(behind)).toBe('one two three');
  });

  it('never sends anything for someone who can only view', async () => {
    const server = new FakeServer();
    const viewer = server.open(false);
    const editor = server.open();
    editor.doc.getText('t').insert(0, 'read me');
    await settle();
    expect(text(viewer)).toBe('read me');
    const before = server.log.length;
    Y.applyUpdate(viewer.doc, Y.encodeStateAsUpdate(new Y.Doc()));
    await settle();
    expect(server.log.length).toBe(before);
  });

  it('round-trips binary through base64', () => {
    const bytes = new Uint8Array(70_000).map((_, i) => i % 256);
    expect(fromBase64(toBase64(bytes))).toEqual(bytes);
  });
});
