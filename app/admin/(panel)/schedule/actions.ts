'use server';

import { assertCan, requireAdmin } from '@/lib/admin/auth';
import { cancelSchedule, createSchedule, runScheduleNow } from '@/lib/admin/schedule';
import type { ScheduleAction } from '@/lib/admin/schedule.shared';

interface Outcome {
  ok: boolean;
  error?: string;
}

const message = (e: unknown) => (e instanceof Error ? e.message : 'Beklenmeyen hata.');

export async function createScheduleAction(input: {
  docId: string;
  docType: string;
  action: ScheduleAction;
  runAt: string;
}): Promise<Outcome> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'schedule.manage');
    await createSchedule(
      {
        docId: String(input?.docId ?? ''),
        docType: String(input?.docType ?? ''),
        action: input?.action,
        runAt: String(input?.runAt ?? ''),
      },
      user,
    );
    return { ok: true };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}

export async function cancelScheduleAction(id: string): Promise<Outcome> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'schedule.manage');
    await cancelSchedule(String(id), user);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}

export async function runNowAction(id: string): Promise<Outcome> {
  const user = await requireAdmin();
  try {
    assertCan(user, 'schedule.manage');
    const result = await runScheduleNow(String(id), user);
    return result === 'done' ? { ok: true } : { ok: false, error: 'İşlem başarısız oldu; ayrıntı listede görünür.' };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}
