/** Client-safe pieces of the scheduler (types, labels, time helpers). */

export const SCHEDULABLE_TYPES = ['aiWork', 'photographer', 'productionProject', 'seoOverride'] as const;
export type SchedulableType = (typeof SCHEDULABLE_TYPES)[number];

export type ScheduleAction = 'publish' | 'unpublish';
export type ScheduleStatus = 'pending' | 'running' | 'done' | 'failed' | 'cancelled';

export const STATUS_LABELS: Record<ScheduleStatus, string> = {
  pending: 'Bekliyor',
  running: 'Çalışıyor',
  done: 'Yapıldı',
  failed: 'Başarısız',
  cancelled: 'İptal edildi',
};

export const ACTION_LABELS: Record<ScheduleAction, string> = {
  publish: 'Yayınla',
  unpublish: 'Yayından kaldır',
};

/** Tabs of the list page; `pending` also holds running items. */
export type ScheduleTab = 'pending' | 'done' | 'failed' | 'cancelled';
export const SCHEDULE_TABS: { value: ScheduleTab; label: string }[] = [
  { value: 'pending', label: 'Bekleyen' },
  { value: 'done', label: 'Tamamlanan' },
  { value: 'failed', label: 'Başarısız' },
  { value: 'cancelled', label: 'İptal' },
];

export function tabOfStatus(status: ScheduleStatus): ScheduleTab {
  return status === 'running' ? 'pending' : status;
}

export interface ScheduleRow {
  id: string;
  docId: string;
  docType: string;
  label: string;
  action: ScheduleAction;
  runAt: string;
  status: ScheduleStatus;
  createdByName: string;
  executedAt?: string;
  error?: string;
}

export const INFO_BANNER =
  'Planlı işlemler zamanı geldikten sonraki ilk kontrolde yapılır: panel her açıldığında ve günlük otomatik kontrolde (Vercel Hobby planında günde bir kez). Dakika hassasiyeti için Vercel Pro veya harici bir zamanlayıcı gerekir.';

export const MIN_LEAD_MS = 2 * 60_000;
export const MAX_LEAD_MS = 366 * 86_400_000;

const PARTS = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Istanbul',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

function istanbulParts(t: number): Record<string, string> {
  return Object.fromEntries(PARTS.formatToParts(t).map((p) => [p.type, p.value]));
}

/** UTC ISO → 'YYYY-MM-DDTHH:mm' on the Istanbul wall clock ('' when invalid). */
export function isoToIstanbulLocal(iso: string | null | undefined): string {
  const t = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(t)) return '';
  const p = istanbulParts(t);
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

/** '2026-12-24T09:00' Istanbul wall time → UTC ISO ('' when invalid). */
export function istanbulLocalToIso(local: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(local);
  if (!m) return '';
  const asUtc = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  if (!Number.isFinite(asUtc)) return '';
  const offsetAt = (t: number) => {
    const p = istanbulParts(t);
    return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute) - t;
  };
  let t = asUtc - offsetAt(asUtc);
  t = asUtc - offsetAt(t);
  return new Date(t).toISOString();
}

/** Null when `iso` is between now+2 min and now+366 days, else a Turkish message. */
export function validateRunAt(iso: unknown, now: Date): string | null {
  const t = typeof iso === 'string' ? Date.parse(iso) : NaN;
  if (!Number.isFinite(t)) return 'Geçerli bir tarih ve saat seçin.';
  if (t < now.getTime() + MIN_LEAD_MS) return 'Zaman en az 2 dakika sonrası olmalı.';
  if (t > now.getTime() + MAX_LEAD_MS) return 'Zaman en fazla 1 yıl sonrası olabilir.';
  return null;
}

const DISPLAY = new Intl.DateTimeFormat('tr-TR', {
  timeZone: 'Europe/Istanbul',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/** '24.12.2026 09:00' (Istanbul). */
export function formatIstanbul(iso: string): string {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? DISPLAY.format(t) : '';
}
