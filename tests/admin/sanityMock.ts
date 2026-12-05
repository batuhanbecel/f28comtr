import { vi } from 'vitest';

/**
 * Recording stand-in for the Sanity client used by lib/admin tests. Nothing
 * here touches the network: transactions and patches only record their
 * operations so tests can assert them.
 */

export type Op = [string, ...unknown[]];

export interface PatchRecorder {
  ops: Op[];
  ifRevisionId(rev: string): PatchRecorder;
  set(v: Record<string, unknown>): PatchRecorder;
  unset(v: string[]): PatchRecorder;
  setIfMissing(v: Record<string, unknown>): PatchRecorder;
  insert(...args: unknown[]): PatchRecorder;
  inc(v: Record<string, number>): PatchRecorder;
  commit: ReturnType<typeof vi.fn>;
}

export function patchRecorder(): PatchRecorder {
  const p: PatchRecorder = {
    ops: [],
    ifRevisionId: (rev) => (p.ops.push(['ifRevisionId', rev]), p),
    set: (v) => (p.ops.push(['set', v]), p),
    unset: (v) => (p.ops.push(['unset', v]), p),
    setIfMissing: (v) => (p.ops.push(['setIfMissing', v]), p),
    insert: (...args) => (p.ops.push(['insert', ...args]), p),
    inc: (v) => (p.ops.push(['inc', v]), p),
    commit: vi.fn(async () => ({})),
  };
  return p;
}

export interface TxRecorder {
  ops: Op[];
  commit: ReturnType<typeof vi.fn>;
}

export function makeClient() {
  const transactions: TxRecorder[] = [];
  const patches: { id: string; patch: PatchRecorder }[] = [];
  const state = { commitError: null as unknown };
  const fetch = vi.fn();
  const getDocument = vi.fn();
  const createIfNotExists = vi.fn(async () => ({}));

  const transaction = () => {
    const rec: TxRecorder = {
      ops: [],
      commit: vi.fn(async () => {
        if (state.commitError) throw state.commitError;
        return {};
      }),
    };
    transactions.push(rec);
    const tx = {
      create: (d: unknown) => (rec.ops.push(['create', d]), tx),
      createIfNotExists: (d: unknown) => (rec.ops.push(['createIfNotExists', d]), tx),
      createOrReplace: (d: unknown) => (rec.ops.push(['createOrReplace', d]), tx),
      delete: (id: string) => (rec.ops.push(['delete', id]), tx),
      patch: (id: string, fn?: (p: PatchRecorder) => PatchRecorder) => {
        const p = patchRecorder();
        fn?.(p);
        rec.ops.push(['patch', id, p.ops]);
        return tx;
      },
      commit: rec.commit,
    };
    return tx;
  };

  const patch = (id: string) => {
    const p = patchRecorder();
    patches.push({ id, patch: p });
    return p;
  };

  return { client: { fetch, getDocument, createIfNotExists, transaction, patch }, transactions, patches, state };
}
