'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import type { DocStatus, SaveResult } from '@/lib/admin/types';

export type SaveState = 'idle' | 'dirty' | 'saving' | 'saved' | 'error';

export interface ActionOutcome<T> {
  ok: boolean;
  error?: string;
  /** discard: the published values to reset the form to (null = document gone). */
  values?: T | null;
}

export interface DocumentEditor<T> {
  values: T;
  setField: <K extends keyof T>(key: K, value: T[K]) => void;
  status: DocStatus;
  saveState: SaveState;
  savedAt: Date | null;
  error: string | null;
  publishing: boolean;
  /** Has the document been written at least once (false for a fresh "new" form)? */
  exists: boolean;
  flush: () => Promise<boolean>;
  publishNow: () => Promise<boolean>;
  discardNow: () => Promise<ActionOutcome<T>>;
  /** Set the badge after a server-side status change (e.g. 'draft' after Yayından kaldır). */
  setStatus: (status: DocStatus) => void;
}

/** A failed autosave is retried once automatically after this delay. */
export const SAVE_RETRY_MS = 5000;

const snap = (v: unknown) => JSON.stringify(v ?? null);

/**
 * Form state + debounced autosave to the draft (field-level: only top-level
 * keys that changed since the last successful save are sent), publish and
 * discard. Saves run one at a time; edits during a save are sent next.
 */
export function useDocumentEditor<T extends Record<string, unknown>>({
  initial,
  initialStatus,
  exists: initialExists = true,
  save,
  publish,
  discard,
  delay = 1200,
}: {
  initial: T;
  initialStatus: DocStatus;
  exists?: boolean;
  save: (changed: Partial<T>) => Promise<SaveResult>;
  publish: () => Promise<ActionOutcome<T>>;
  discard?: () => Promise<ActionOutcome<T>>;
  delay?: number;
}): DocumentEditor<T> {
  const [values, setValues] = useState<T>(initial);
  const [status, setStatus] = useState<DocStatus>(initialStatus);
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const [savedAt, setSavedAt] = useState<Date | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [exists, setExists] = useState(initialExists);

  const valuesRef = useRef<T>(initial);
  const savedRef = useRef<Record<string, string> | null>(null);
  const chain = useRef<Promise<boolean>>(Promise.resolve(true));
  const timer = useRef<number | null>(null);
  const retryTimer = useRef<number | null>(null);
  const retried = useRef(false);
  const actions = useRef({ save, publish, discard });
  useEffect(() => {
    actions.current = { save, publish, discard };
  });

  const initialRef = useRef<T>(initial);
  const saved = useCallback((): Record<string, string> => {
    if (!savedRef.current) {
      savedRef.current = Object.fromEntries(Object.entries(initialRef.current).map(([k, v]) => [k, snap(v)]));
    }
    return savedRef.current;
  }, []);

  const changedFields = useCallback((): Partial<T> => {
    const base = saved();
    const out: Partial<T> = {};
    for (const [k, v] of Object.entries(valuesRef.current)) {
      if (snap(v) !== (base[k] ?? 'null')) (out as Record<string, unknown>)[k] = v;
    }
    return out;
  }, [saved]);

  const flushRef = useRef<() => Promise<boolean>>(() => Promise.resolve(true));
  const flush = useCallback((): Promise<boolean> => {
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = null;
    if (retryTimer.current) window.clearTimeout(retryTimer.current);
    retryTimer.current = null;
    chain.current = chain.current.then(async () => {
      const changed = changedFields();
      if (Object.keys(changed).length === 0) {
        setSaveState((s) => (s === 'dirty' ? 'saved' : s));
        return true;
      }
      setSaveState('saving');
      let result: SaveResult;
      try {
        result = await actions.current.save(changed);
      } catch (e) {
        result = { ok: false, error: e instanceof Error ? e.message : 'Kaydedilemedi.' };
      }
      if (!result.ok) {
        setSaveState('error');
        setError(result.error ?? 'Kaydedilemedi.');
        // One automatic retry per failure streak (network blips, a 409 after a concurrent write).
        if (!retried.current) {
          retried.current = true;
          retryTimer.current = window.setTimeout(() => {
            retryTimer.current = null;
            void flushRef.current();
          }, SAVE_RETRY_MS);
        }
        return false;
      }
      retried.current = false;
      const base = saved();
      for (const [k, v] of Object.entries(changed)) base[k] = snap(v);
      setError(null);
      setExists(true);
      setSavedAt(result.savedAt ? new Date(result.savedAt) : new Date());
      setStatus((s) => (s === 'published' ? 'changed' : s));
      const pendingMore = Object.keys(changedFields()).length > 0;
      setSaveState(pendingMore ? 'dirty' : 'saved');
      return true;
    });
    return chain.current;
  }, [changedFields, saved]);
  useEffect(() => {
    flushRef.current = flush;
  }, [flush]);

  const schedule = useCallback(() => {
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void flush(), delay);
  }, [flush, delay]);

  // Edits that landed while a save was running are sent next.
  useEffect(() => {
    if (saveState === 'dirty' && !timer.current) schedule();
  }, [saveState, schedule]);

  const setField = useCallback(
    <K extends keyof T>(key: K, value: T[K]) => {
      valuesRef.current = { ...valuesRef.current, [key]: value };
      setValues(valuesRef.current);
      setSaveState('dirty');
      schedule();
    },
    [schedule],
  );

  const publishNow = useCallback(async () => {
    const ok = await flush();
    if (!ok) return false;
    setPublishing(true);
    try {
      const res = await actions.current.publish();
      if (!res.ok) {
        setError(res.error ?? 'Yayınlanamadı.');
        return false;
      }
      setError(null);
      setStatus('published');
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Yayınlanamadı.');
      return false;
    } finally {
      setPublishing(false);
    }
  }, [flush]);

  const discardNow = useCallback(async (): Promise<ActionOutcome<T>> => {
    if (!actions.current.discard) return { ok: false, error: 'Desteklenmiyor.' };
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = null;
    await chain.current;
    const res = await actions.current.discard();
    if (res.ok && res.values) {
      valuesRef.current = res.values;
      savedRef.current = Object.fromEntries(Object.entries(res.values).map(([k, v]) => [k, snap(v)]));
      setValues(res.values);
      setStatus('published');
      setSaveState('idle');
      setError(null);
    }
    return res;
  }, []);

  // Warn before leaving with unsaved edits.
  useEffect(() => {
    const busy = saveState === 'dirty' || saveState === 'saving' || saveState === 'error';
    if (!busy) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [saveState]);

  // Leaving the editor (client navigation) sends pending edits right away.
  useEffect(
    () => () => {
      if (timer.current || retryTimer.current) {
        if (timer.current) window.clearTimeout(timer.current);
        if (retryTimer.current) window.clearTimeout(retryTimer.current);
        timer.current = null;
        retryTimer.current = null;
        void flush();
      }
    },
    [flush],
  );

  return { values, setField, status, saveState, savedAt, error, publishing, exists, flush, publishNow, discardNow, setStatus };
}
