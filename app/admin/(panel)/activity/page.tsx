import type { Metadata } from 'next';
import { Suspense } from 'react';

import { listActivity, SYSTEM_ACTOR } from '@/lib/admin/activity';
import { ownerDisplayName, requireCapability } from '@/lib/admin/auth';
import { OWNER_ID } from '@/lib/admin/permissions';
import { ACTIVITY_LABELS, type ActivityAction, type ActivityEntry } from '@/lib/admin/types';
import { listUsers } from '@/lib/admin/users';

import { PageHeader } from '../../_ui/PageHeader';
import { LoadError } from '../users/LoadError';
import { UsersSkeleton } from '../users/UsersSkeleton';
import { ActivityView, type ActivityFilterState, type ActorOption } from './ActivityView';
import { ACTIVITY_LIMIT, PERIOD_DAYS, parsePeriod } from './filters';
import '../users/users.css';

export const metadata: Metadata = { title: 'Etkinlik' };

const ACTOR_RE = /^(owner|system|unknown|admin\.user\.[A-Za-z0-9-]{1,64})$/;

function one(v: string | string[] | undefined): string {
  return typeof v === 'string' ? v : '';
}

export default async function ActivityPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireCapability('activity.view');
  const sp = await searchParams;

  const days = parsePeriod(one(sp.donem));
  const actorRaw = one(sp.kullanici);
  const actorId = ACTOR_RE.test(actorRaw) ? actorRaw : '';
  const actionRaw = one(sp.islem);
  const action = Object.prototype.hasOwnProperty.call(ACTIVITY_LABELS, actionRaw) ? (actionRaw as ActivityAction) : '';

  const [entriesResult, usersResult] = await Promise.allSettled([
    listActivity({ days, actorId: actorId || undefined, action: action || undefined, limit: ACTIVITY_LIMIT }),
    listUsers(),
  ]);

  const actors: ActorOption[] = [
    { value: OWNER_ID, label: `${ownerDisplayName()} (Sahip)` },
    { value: SYSTEM_ACTOR.id, label: SYSTEM_ACTOR.name },
    { value: 'unknown', label: 'Bilinmeyen (hatalı girişler)' },
    ...(usersResult.status === 'fulfilled' ? usersResult.value.map((u) => ({ value: u.id, label: u.name })) : []),
  ];
  if (actorId && !actors.some((a) => a.value === actorId)) actors.push({ value: actorId, label: 'Silinmiş kullanıcı' });

  let entries: ActivityEntry[] | null = null;
  if (entriesResult.status === 'fulfilled') entries = entriesResult.value;
  else {
    const reason = entriesResult.reason;
    console.error('[admin/activity] load failed', reason instanceof Error ? reason.message : 'unknown');
  }

  const filters: ActivityFilterState = { days, actorId, action };

  return (
    <div className="a-page">
      <PageHeader index="14" title="Etkinlik" intro="Panelde kim, ne zaman, neyi değiştirdi." />
      {entries === null ? (
        <LoadError title="Etkinlik günlüğü yüklenemedi." detail="Bağlantıyı kontrol edip tekrar deneyin." />
      ) : (
        <Suspense fallback={<UsersSkeleton rows={10} />}>
          <ActivityView entries={entries} filters={filters} actors={actors} periods={PERIOD_DAYS} />
        </Suspense>
      )}
      <p className="a-hint a-users-note">Kayıtlar 180 gün saklanır. Otomatik kayıtlar (autosave) günlüğe yazılmaz.</p>
    </div>
  );
}
