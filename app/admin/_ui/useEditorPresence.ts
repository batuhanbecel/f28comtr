'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import { LOCK_HEARTBEAT_MS, type EditLock } from '@/lib/admin/locks.shared';
import type { ReviewRequest } from '@/lib/admin/review.shared';

import { editorPresence } from '../_lib/editorActions';

const LOCK_ROUTE = '/admin/api/lock';
/** How often the hook checks whether a heartbeat is due (the heartbeat itself is ≤ 1 per 90 s). */
const TICK_MS = 15_000;

/** Best-effort release on close: a beacon survives pagehide, keepalive fetch is the fallback. */
function releaseLock(id: string): void {
  const body = JSON.stringify({ id });
  try {
    if (navigator.sendBeacon?.(LOCK_ROUTE, new Blob([body], { type: 'text/plain;charset=UTF-8' }))) return;
  } catch {
    // Fall through to fetch.
  }
  void fetch(LOCK_ROUTE, {
    method: 'POST',
    body,
    keepalive: true,
    credentials: 'same-origin',
    headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
  }).catch(() => {});
}

export interface EditorPresenceState {
  /** Another user actively editing this document (banner), or null. */
  holder: EditLock | null;
  /** Open review request, or null. */
  review: ReviewRequest | null;
  setReview: (review: ReviewRequest | null) => void;
  /** "Devral": take the lock from `holder`. */
  takeOver: () => Promise<void>;
  takingOver: boolean;
}

/**
 * Edit lock + review status for an open editor. Heartbeats when the editor
 * opens, then at most every 90 s and only while the tab is visible; releases
 * the lock on unmount and pagehide (best effort). Never blocks saving.
 */
export function useEditorPresence(docRef: { id: string; type: string } | undefined, enabled: boolean): EditorPresenceState {
  const id = docRef?.id;
  const type = docRef?.type;
  const [holder, setHolder] = useState<EditLock | null>(null);
  const [review, setReview] = useState<ReviewRequest | null>(null);
  const [takingOver, setTakingOver] = useState(false);
  const lastBeat = useRef(0);
  const inFlight = useRef(false);
  const held = useRef(false);
  /** Id of the editor that is open right now (null after unmount/close). */
  const active = useRef<string | null>(null);

  const beat = useCallback(
    async (takeover = false) => {
      if (!id || !type) return;
      if (inFlight.current && !takeover) return;
      inFlight.current = true;
      lastBeat.current = Date.now();
      try {
        const res = await editorPresence(id, type, takeover);
        if (res.ok && active.current !== id) {
          // The editor closed while this heartbeat was in flight: give back a lock it just took.
          if (res.data.held) releaseLock(id);
          return;
        }
        if (res.ok) {
          held.current = res.data.held;
          setHolder(res.data.holder);
          setReview(res.data.review);
        }
      } catch {
        // Offline or session gone: the next tick retries; saving is unaffected.
      } finally {
        inFlight.current = false;
      }
    },
    [id, type],
  );

  useEffect(() => {
    if (!enabled || !id || !type) return;
    const release = () => {
      if (!held.current) return;
      held.current = false;
      releaseLock(id);
    };
    const tick = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastBeat.current >= LOCK_HEARTBEAT_MS) void beat();
    };
    const onShow = (e: PageTransitionEvent) => {
      if (e.persisted) void beat(); // Back from the bfcache after pagehide released the lock.
    };
    active.current = id;
    lastBeat.current = 0;
    tick();
    const timer = window.setInterval(tick, TICK_MS);
    document.addEventListener('visibilitychange', tick);
    window.addEventListener('pagehide', release);
    window.addEventListener('pageshow', onShow);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
      window.removeEventListener('pagehide', release);
      window.removeEventListener('pageshow', onShow);
      active.current = null;
      release();
    };
  }, [enabled, id, type, beat]);

  const takeOver = useCallback(async () => {
    setTakingOver(true);
    try {
      await beat(true);
    } finally {
      setTakingOver(false);
    }
  }, [beat]);

  return { holder, review, setReview, takeOver, takingOver };
}
