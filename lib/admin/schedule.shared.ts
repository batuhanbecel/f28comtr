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

/* ── calendar view (month grid, Europe/Istanbul) ─────────────────────────── */

export type ScheduleView = 'list' | 'calendar';

export function isScheduleView(v: unknown): v is ScheduleView {
  return v === 'list' || v === 'calendar';
}

const MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;

/** 'YYYY-MM' of `now` on the Istanbul calendar. */
export function istanbulMonth(now: Date = new Date()): string {
  return isoToIstanbulLocal(now.toISOString()).slice(0, 7);
}

/** A valid 'YYYY-MM' (years 2000–2100), else null. */
export function parseMonth(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const m = MONTH_RE.exec(v);
  if (!m || +m[1] < 2000 || +m[1] > 2100) return null;
  return v;
}

/** 'YYYY-MM' moved by `delta` months. */
export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** 'Aralık 2026'. */
export function monthLabel(month: string): string {
  const [y, m] = month.split('-').map(Number);
  const text = new Intl.DateTimeFormat('tr-TR', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(Date.UTC(y, m - 1, 1));
  return text.charAt(0).toLocaleUpperCase('tr') + text.slice(1);
}

export interface CalendarDay {
  /** 'YYYY-MM-DD' (Istanbul calendar day). */
  key: string;
  day: number;
  inMonth: boolean;
}

/** Monday-first weeks covering the whole month (5 or 6 rows), padded with days of the neighbouring months. */
export function monthGrid(month: string): CalendarDay[][] {
  const [y, m] = month.split('-').map(Number);
  const first = Date.UTC(y, m - 1, 1);
  const lead = (new Date(first).getUTCDay() + 6) % 7; // Monday = 0
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const total = Math.ceil((lead + daysInMonth) / 7) * 7;
  const weeks: CalendarDay[][] = [];
  for (let i = 0; i < total; i++) {
    const d = new Date(first + (i - lead) * 86_400_000);
    const key = d.toISOString().slice(0, 10);
    if (i % 7 === 0) weeks.push([]);
    weeks[weeks.length - 1].push({ key, day: d.getUTCDate(), inMonth: d.getUTCMonth() === m - 1 });
  }
  return weeks;
}

/** Rows grouped by Istanbul day ('YYYY-MM-DD'), each day sorted by time. Cancelled plans are left out. */
export function groupByIstanbulDay(rows: ScheduleRow[]): Map<string, ScheduleRow[]> {
  const out = new Map<string, ScheduleRow[]>();
  for (const r of rows) {
    if (r.status === 'cancelled') continue;
    const key = isoToIstanbulLocal(r.runAt).slice(0, 10);
    if (!key) continue;
    const list = out.get(key) ?? [];
    list.push(r);
    out.set(key, list);
  }
  for (const list of out.values()) list.sort((a, b) => a.runAt.localeCompare(b.runAt));
  return out;
}

/** '09:00' on the Istanbul clock. */
export function istanbulTime(iso: string): string {
  return isoToIstanbulLocal(iso).slice(11, 16);
}

export const WEEKDAY_LABELS = [
  { short: 'Pzt', long: 'Pazartesi' },
  { short: 'Sal', long: 'Salı' },
  { short: 'Çar', long: 'Çarşamba' },
  { short: 'Per', long: 'Perşembe' },
  { short: 'Cum', long: 'Cuma' },
  { short: 'Cmt', long: 'Cumartesi' },
  { short: 'Paz', long: 'Pazar' },
] as const;
