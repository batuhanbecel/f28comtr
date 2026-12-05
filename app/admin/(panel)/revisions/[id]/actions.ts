'use server';

import { assertCan, requireAdmin } from '@/lib/admin/auth';
import { restoreCapability } from '@/lib/admin/restore.shared';
import { isRevisionType, restoreRevision, type RevisionSourceRef } from '@/lib/admin/revisions';

const message = (e: unknown) => (e instanceof Error ? e.message : 'Beklenmeyen hata.');

/** Whitelist the client-sent revision reference. */
function cleanSource(input: unknown): RevisionSourceRef {
  const s = input as Record<string, unknown> | null;
  if (s && s.kind === 'history' && typeof s.docId === 'string' && typeof s.rev === 'string') {
    return { kind: 'history', docId: s.docId, rev: s.rev };
  }
  if (s && s.kind === 'snapshot' && typeof s.index === 'number' && Number.isInteger(s.index) && s.index >= 0 && s.index < 100) {
    return { kind: 'snapshot', index: s.index, key: typeof s.key === 'string' && s.key.length <= 64 ? s.key : undefined };
  }
  throw new Error('Geçersiz sürüm.');
}

/** Writes the chosen revision into the draft (never publishes). */
export async function restoreRevisionAction(
  pid: string,
  type: string,
  source: RevisionSourceRef,
): Promise<{ ok: boolean; error?: string; warnings?: string[] }> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'revisions.restore');
    if (!isRevisionType(type)) throw new Error('Bu içerik türünün geçmişi yok.');
    assertCan(user, restoreCapability(type));
    const { warnings } = await restoreRevision(pid, type, cleanSource(source), user);
    return { ok: true, warnings };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}
