import 'server-only';

import { adminClient } from './client';
import { historyFetch } from './revisions';
import { adminHrefFor, publishedId, TYPE_LABELS } from './routes';

/**
 * Site Sağlığı (/admin/health). Every check runs in parallel with its own
 * timeout; a failing or slow check turns into one "hata" row and never breaks
 * the page. Env checks report variable NAMES only, never values. Nothing here
 * writes: the Sanity and History checks are plain reads.
 */

export type HealthStatus = 'ok' | 'warn' | 'error';
export type HealthSection = 'settings' | 'connections' | 'content';

export const HEALTH_SECTIONS: { value: HealthSection; label: string }[] = [
  { value: 'settings', label: 'Ayarlar' },
  { value: 'connections', label: 'Bağlantılar' },
  { value: 'content', label: 'İçerik' },
];

export const HEALTH_STATUS_LABELS: Record<HealthStatus, string> = {
  ok: 'Tamam',
  warn: 'Uyarı',
  error: 'Hata',
};

export interface HealthLink {
  label: string;
  href: string;
}

export interface HealthCheck {
  id: string;
  section: HealthSection;
  title: string;
  status: HealthStatus;
  /** One line: what was found. */
  summary: string;
  /** One line: how to fix it (shown when the status is not ok). */
  fix?: string;
  /** Short facts (variable names, field paths). Never secret values. */
  details?: string[];
  links?: HealthLink[];
  /** Items beyond `links` that were not listed. */
  more?: number;
}

export const CHECK_TIMEOUT_MS = 8_000;
export const LINK_LIMIT = 8;
export const DEFAULT_DOC_QUOTA = 10_000;
export const STALE_DRAFT_DAYS = 30;
export const TRASH_WARN_DAYS = 3;
/** The daily cron runs at 03:00 UTC; allow a couple of hours of slack. */
export const CRON_STALE_HOURS = 26;
/** Pending schedules this late are overdue (the panel sweep runs every minute while someone is signed in). */
export const SCHEDULE_GRACE_MS = 10 * 60_000;

const DAY_MS = 86_400_000;

type Env = Record<string, string | undefined>;

const present = (env: Env, name: string) => Boolean(env[name]?.trim());

/* ── runner ──────────────────────────────────────────────────────────────── */

type CheckMeta = Pick<HealthCheck, 'id' | 'section' | 'title'>;
type CheckBody = Omit<HealthCheck, 'id' | 'section' | 'title'>;

/** Rejects after `ms` (the underlying work keeps running but is ignored). */
export function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    promise.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      },
    );
  });
}

/** Runs one check; a throw or timeout becomes an "hata" row. Never rejects. */
export async function runCheck(meta: CheckMeta, fn: () => Promise<CheckBody> | CheckBody, ms = CHECK_TIMEOUT_MS): Promise<HealthCheck> {
  try {
    const body = await withTimeout(Promise.resolve().then(fn), ms);
    return { ...meta, ...body };
  } catch (err) {
    const timedOut = err instanceof Error && err.message === 'timeout';
    console.error(`[admin/health] ${meta.id} failed`, err instanceof Error ? err.message.slice(0, 160) : 'unknown');
    return {
      ...meta,
      status: 'error',
      summary: timedOut ? `Kontrol ${Math.round(ms / 1000)} sn içinde yanıt vermedi.` : 'Kontrol çalıştırılamadı.',
      fix: 'Sayfayı yenileyip tekrar deneyin; sürerse Sanity durumunu (status.sanity.io) ve Vercel loglarını kontrol edin.',
    };
  }
}

export function countByStatus(checks: HealthCheck[]): Record<HealthStatus, number> {
  const out: Record<HealthStatus, number> = { ok: 0, warn: 0, error: 0 };
  for (const c of checks) out[c.status] += 1;
  return out;
}

/* ── pure evaluators (tested) ────────────────────────────────────────────── */

interface EnvSpec {
  name: string;
  /** Missing → error (required) or warn (recommended). */
  level: 'required' | 'recommended';
  minLength?: number;
}

export const ENV_SPECS: readonly EnvSpec[] = [
  // Falls back to https://www.f28.com.tr (lib/siteUrl.ts), so only recommended.
  { name: 'NEXT_PUBLIC_SITE_URL', level: 'recommended' },
  { name: 'NEXT_PUBLIC_SANITY_PROJECT_ID', level: 'required' },
  { name: 'NEXT_PUBLIC_SANITY_DATASET', level: 'required' },
  { name: 'SANITY_API_WRITE_TOKEN', level: 'required' },
  { name: 'SANITY_API_READ_TOKEN', level: 'recommended' },
  // Only the Studio webhook needs it (panel publishes revalidate directly); same level as its own row.
  { name: 'SANITY_REVALIDATE_SECRET', level: 'recommended' },
  { name: 'ADMIN_PASSWORD', level: 'required', minLength: 16 },
  { name: 'ADMIN_SESSION_SECRET', level: 'required', minLength: 32 },
  { name: 'CRON_SECRET', level: 'required' },
  { name: 'CONTACT_SMTP_USER', level: 'recommended' },
  { name: 'CONTACT_SMTP_PASS', level: 'recommended' },
];

/** Which variables are set. Reports names (and "too short"), never values. */
export function evaluateEnv(env: Env): CheckBody {
  const missingRequired: string[] = [];
  const missingRecommended: string[] = [];
  const tooShort: string[] = [];
  for (const spec of ENV_SPECS) {
    const value = env[spec.name]?.trim() ?? '';
    if (!value) (spec.level === 'required' ? missingRequired : missingRecommended).push(spec.name);
    else if (spec.minLength && value.length < spec.minLength) tooShort.push(`${spec.name} (en az ${spec.minLength} karakter)`);
  }
  const details = [
    ...missingRequired.map((n) => `Eksik: ${n}`),
    ...tooShort.map((n) => `Kısa: ${n}`),
    ...missingRecommended.map((n) => `Önerilen, eksik: ${n}`),
  ];
  const setCount = ENV_SPECS.length - missingRequired.length - missingRecommended.length;
  if (missingRequired.length || tooShort.length) {
    return {
      status: 'error',
      summary: `${missingRequired.length + tooShort.length} zorunlu değişken eksik veya geçersiz (${setCount}/${ENV_SPECS.length} tanımlı).`,
      fix: 'Vercel → Project → Settings → Environment Variables bölümünden ekleyip yeniden dağıtın (.env.example listeyi içerir).',
      details,
    };
  }
  if (missingRecommended.length) {
    return {
      status: 'warn',
      summary: `Zorunlu değişkenler tanımlı; ${missingRecommended.length} önerilen değişken eksik.`,
      fix: 'Eksik değişkenleri Vercel ortam değişkenlerine ekleyin; hangi özelliği etkilediği .env.example içinde yazar.',
      details,
    };
  }
  return { status: 'ok', summary: `Gerekli ${ENV_SPECS.length} değişkenin hepsi tanımlı.` };
}

export function evaluateSmtp(env: Env): CheckBody {
  const missing = ['CONTACT_SMTP_USER', 'CONTACT_SMTP_PASS'].filter((n) => !present(env, n));
  if (missing.length) {
    return {
      status: 'error',
      summary: 'E-posta gönderimi yapılandırılmamış: iletişim formu ve şifre sıfırlama e-postası gönderilemez.',
      fix: 'CONTACT_SMTP_USER (Gmail adresi) ve CONTACT_SMTP_PASS (Google uygulama şifresi) değişkenlerini ekleyin.',
      details: missing.map((n) => `Eksik: ${n}`),
    };
  }
  return {
    status: 'ok',
    summary: present(env, 'CONTACT_TO')
      ? 'SMTP tanımlı; mesajlar CONTACT_TO adresine gider.'
      : 'SMTP tanımlı; CONTACT_TO boş olduğu için mesajlar varsayılan info@f28.com.tr adresine gider.',
  };
}

export function evaluateRevalidateSecret(env: Env): CheckBody {
  if (!present(env, 'SANITY_REVALIDATE_SECRET')) {
    return {
      status: 'warn',
      summary: "Webhook anahtarı yok: Studio'da yapılan değişiklikler siteye geç yansır (panelden yayınlananlar yine anında güncellenir).",
      fix: "SANITY_REVALIDATE_SECRET ekleyin ve sanity.io/manage → API → Webhooks'taki secret ile aynı yapın.",
    };
  }
  return { status: 'ok', summary: 'SANITY_REVALIDATE_SECRET tanımlı (değer webhook ile aynı olmalı).' };
}

export function evaluateCron(
  state: { lastCronAt?: string | null; lastSweepAt?: string | null },
  cronSecretSet: boolean,
  now: Date,
): CheckBody {
  const fmt = (iso: string) =>
    new Intl.DateTimeFormat('tr-TR', { timeZone: 'Europe/Istanbul', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));
  const valid = (iso?: string | null): iso is string => typeof iso === 'string' && !Number.isNaN(Date.parse(iso));
  const details = [
    valid(state.lastCronAt) ? `Son günlük görev: ${fmt(state.lastCronAt)}` : 'Son günlük görev: hiç çalışmadı',
    valid(state.lastSweepAt) ? `Son panel taraması: ${fmt(state.lastSweepAt)}` : 'Son panel taraması: kayıt yok',
  ];
  if (!cronSecretSet) {
    return {
      status: 'error',
      summary: 'CRON_SECRET tanımlı değil: günlük temizlik (çöp, kayıt, plan) çalışmaz.',
      fix: 'CRON_SECRET ekleyin; Vercel cron isteği bu anahtarla /api/admin-cron adresine gelir.',
      details,
    };
  }
  if (!valid(state.lastCronAt)) {
    return {
      status: 'warn',
      summary: 'Günlük görev henüz hiç çalışmamış.',
      fix: 'Vercel → Project → Cron Jobs sayfasında /api/admin-cron görevinin etkin olduğunu kontrol edin (günde bir, 03:00 UTC).',
      details,
    };
  }
  const ageH = (now.getTime() - Date.parse(state.lastCronAt)) / 3_600_000;
  if (ageH > CRON_STALE_HOURS) {
    return {
      status: 'warn',
      summary: `Günlük görev ${Math.floor(ageH / 24)} gündür çalışmadı.`,
      fix: 'Vercel → Cron Jobs ve Logs bölümünde /api/admin-cron hatalarını kontrol edin; CRON_SECRET değişti mi bakın.',
      details,
    };
  }
  return { status: 'ok', summary: 'Günlük görev zamanında çalışıyor.', details };
}

export const INSTAGRAM_EXPIRY_WARN_DAYS = 10;

export interface InstagramHealthAccount {
  username?: string;
  userId: string;
  expiresAt?: string;
  lastError?: string;
}

/** Instagram: connected accounts (refresh errors, expiry), video storage, failed or overdue posts. Pure. */
export function evaluateInstagram(
  accounts: InstagramHealthAccount[],
  counts: { failed: number; overdue: number; videos: number },
  blobConfigured: boolean,
  now: Date,
): CheckBody {
  const links = [{ label: 'Instagram hesapları', href: '/admin/social/accounts' }];
  if (!accounts.length) {
    return {
      status: 'warn',
      summary: 'Bağlı Instagram hesabı yok; planlı paylaşımlar yayınlanmaz.',
      fix: 'Instagram → Hesaplar sayfasından Meta uygulamasında aldığınız anahtarla hesap ekleyin.',
      links,
    };
  }
  const name = (a: InstagramHealthAccount) => (a.username ? `@${a.username}` : a.userId);
  const daysLeft = (a: InstagramHealthAccount) => {
    const t = a.expiresAt ? Date.parse(a.expiresAt) : NaN;
    return Number.isFinite(t) ? Math.floor((t - now.getTime()) / DAY_MS) : null;
  };
  const details = accounts.map((a) => {
    const d = daysLeft(a);
    return `${name(a)}: ${a.lastError ? `hata — ${a.lastError}` : d === null ? 'süre bilinmiyor' : `anahtar ${Math.max(0, d)} gün geçerli`}`;
  });
  const broken = accounts.filter((a) => a.lastError || (daysLeft(a) ?? 1) <= 0);
  if (broken.length) {
    return {
      status: 'error',
      summary: `${broken.map(name).join(', ')} için anahtar geçersiz ya da süresi dolmuş.`,
      fix: 'Meta uygulamasından yeni anahtar alıp Hesaplar sayfasında “Anahtarı yenile” deyin.',
      details,
      links,
    };
  }
  const expiring = accounts.filter((a) => (daysLeft(a) ?? Infinity) <= INSTAGRAM_EXPIRY_WARN_DAYS);
  if (expiring.length) {
    return {
      status: 'warn',
      summary: `${expiring.map(name).join(', ')} anahtarının süresi ${INSTAGRAM_EXPIRY_WARN_DAYS} gün içinde doluyor.`,
      fix: 'Günlük görev anahtarları kendisi yeniler; çalışmıyorsa Zamanlama (cron) satırını kontrol edin.',
      details,
      links,
    };
  }
  if (counts.videos > 0 && !blobConfigured) {
    return {
      status: 'error',
      summary: 'Videolu paylaşımlar var ama video deposu (Vercel Blob) bağlı değil.',
      fix: 'Vercel → Storage → Blob ile bir depo oluşturup projeye bağlayın (BLOB_READ_WRITE_TOKEN otomatik eklenir).',
      details,
      links,
    };
  }
  if (counts.failed || counts.overdue) {
    return {
      status: 'warn',
      summary:
        [counts.failed ? `${counts.failed} paylaşım başarısız` : '', counts.overdue ? `${counts.overdue} paylaşımın zamanı geçti` : '']
          .filter(Boolean)
          .join(', ') + '.',
      fix: 'Instagram sayfasından hatayı okuyup tekrar deneyin.',
      details,
      links: [{ label: 'Instagram', href: '/admin/social' }],
    };
  }
  return { status: 'ok', summary: `${accounts.length} Instagram hesabı bağlı.`, details };
}

export function parseQuota(raw: string | undefined): number {
  const n = Number(raw);
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : DEFAULT_DOC_QUOTA;
}

export function evaluateQuota(count: number, quota: number): CheckBody {
  const pct = quota > 0 ? count / quota : 1;
  const summary = `${count.toLocaleString('tr-TR')} / ${quota.toLocaleString('tr-TR')} belge (%${Math.round(pct * 100)}).`;
  const fix = 'Çöp Kutusunu boşaltın, kullanılmayan görselleri silin veya Sanity planını yükseltin (sınır: ADMIN_DOC_QUOTA).';
  if (pct >= 0.95) return { status: 'error', summary, fix };
  if (pct >= 0.8) return { status: 'warn', summary, fix };
  return { status: 'ok', summary };
}

/**
 * Pure: field paths of `{ tr, en }` pairs where Turkish is filled but English
 * is empty. Also handles `{ tr: {title, description}, en: {...} }` (seoOverride).
 */
export function findMissingEn(value: unknown, path = ''): string[] {
  if (Array.isArray(value)) {
    return value.flatMap((item, i) => {
      const key = item && typeof item === 'object' && typeof (item as { _key?: unknown })._key === 'string' ? (item as { _key: string })._key : String(i);
      return findMissingEn(item, `${path}[${key}]`);
    });
  }
  if (!value || typeof value !== 'object') return [];
  const obj = value as Record<string, unknown>;
  const out: string[] = [];
  const filled = (v: unknown) => typeof v === 'string' && v.trim().length > 0;
  const join = (k: string) => (path ? `${path}.${k}` : k);

  if ('tr' in obj) {
    const tr = obj.tr;
    const en = obj.en;
    if (filled(tr) && !filled(en)) out.push(path || 'tr');
    else if (tr && typeof tr === 'object' && !Array.isArray(tr)) {
      const enObj = en && typeof en === 'object' ? (en as Record<string, unknown>) : {};
      for (const [k, v] of Object.entries(tr as Record<string, unknown>)) {
        if (!k.startsWith('_') && filled(v) && !filled(enObj[k])) out.push(join(k));
      }
    }
  }
  for (const [k, v] of Object.entries(obj)) {
    if (k === 'tr' || k === 'en' || k.startsWith('_')) continue;
    if (v && typeof v === 'object') out.push(...findMissingEn(v, join(k)));
  }
  return out;
}

/* ── live checks ─────────────────────────────────────────────────────────── */

const NOT_DRAFT = `!(_id in path("drafts.**"))`;
const LABEL = `"label": coalesce(brand + " — " + title, brand, fullName, title, name, pageKey)`;

/** Public content types the content checks look at. Unknown future types are harmless. */
export const CONTENT_TYPES = [
  'aiWork',
  'photographer',
  'productionProject',
  'aiPortfolioItem',
  'aiTag',
  'siteAssets',
  'seoOverride',
  'homeV2PageCopy',
  'productionPageCopy',
  'aiPoweredPageCopy',
  'contactPageCopy',
  'aboutPageCopy',
] as const;

interface Row {
  _id: string;
  _type: string;
  label?: string | null;
}

function hrefFor(type: string, id: string): string {
  if (type.endsWith('PageCopy')) return `/admin/pages/${type}`;
  return adminHrefFor(type, id);
}

export function rowLink(row: Row, suffix = ''): HealthLink {
  const typeLabel = TYPE_LABELS[row._type] ?? row._type;
  const label = row.label?.trim() || 'İsimsiz';
  return { label: `${typeLabel}: ${label}${suffix}`, href: hrefFor(row._type, row._id) };
}

/** Dedupe by published id, cap at LINK_LIMIT, report the rest as `more`. */
export function linkList(rows: Row[], suffix?: (row: Row) => string): Pick<HealthCheck, 'links' | 'more'> {
  const seen = new Set<string>();
  const unique = rows.filter((r) => {
    const id = `${r._type}:${publishedId(r._id)}`;
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
  const links = unique.slice(0, LINK_LIMIT).map((r) => rowLink(r, suffix?.(r)));
  const more = Math.max(0, unique.length - LINK_LIMIT);
  return more ? { links, more } : { links };
}

async function checkSanityToken(): Promise<CheckBody> {
  const started = Date.now();
  // Reading a dotted private id proves the token is authenticated: anonymous reads never see `admin.*`.
  const r = await adminClient().fetch<{ cron: number; users: number }>(
    `{"cron": count(*[_id == "admin.cron"]), "users": count(*[_type == "adminUser" && _id in path("admin.user.*")])}`,
  );
  const ms = Date.now() - started;
  return {
    status: ms > 3000 ? 'warn' : 'ok',
    summary: `Sanity okuması başarılı (${ms} ms, ${r.users} panel kullanıcısı görünüyor). Yazma denemesi yapılmaz.`,
    ...(ms > 3000 ? { fix: 'Yanıt yavaş: status.sanity.io adresinden servis durumunu kontrol edin.' } : {}),
  };
}

async function checkHistory(): Promise<CheckBody> {
  const res = await historyFetch('transactions/admin.cron', { excludeContent: 'true', limit: '1' });
  await res.body?.cancel().catch(() => undefined);
  if (res.ok) return { status: 'ok', summary: 'Sanity geçmiş servisine ulaşılıyor (Geçmiş ve sürüm karşılaştırma çalışır).' };
  return {
    status: res.status === 401 || res.status === 403 ? 'error' : 'warn',
    summary: `Geçmiş servisi ${res.status} döndürdü: Geçmiş sayfası eski sürümleri gösteremez.`,
    fix:
      res.status === 401 || res.status === 403
        ? 'SANITY_API_WRITE_TOKEN için Editor (veya üstü) yetkili bir token kullanın.'
        : 'Geçici olabilir; sürerse Sanity planınızın geçmiş saklama süresini kontrol edin.',
  };
}

async function checkCron(env: Env, now: Date): Promise<CheckBody> {
  const doc = await adminClient().fetch<{ lastCronAt?: string; lastSweepAt?: string } | null>(
    `*[_id == "admin.cron"][0]{lastCronAt, lastSweepAt}`,
  );
  return evaluateCron(doc ?? {}, present(env, 'CRON_SECRET'), now);
}

async function checkMissingAlt(): Promise<CheckBody> {
  const n = await adminClient().fetch<number>(`count(*[_type == "sanity.imageAsset" && !defined(altText)])`);
  if (n === 0) return { status: 'ok', summary: 'Kütüphanedeki tüm görsellerin alt metni var.' };
  return {
    status: 'warn',
    summary: `${n} görselin alt metni yok (erişilebilirlik ve SEO).`,
    fix: 'Ortam Kütüphanesi → "Alt metni olmayanlar" filtresinden her görsele kısa bir açıklama yazın.',
    links: [{ label: 'Alt metni olmayan görseller', href: '/admin/media?status=noalt' }],
  };
}

async function checkMissingEn(): Promise<CheckBody> {
  const docs = await adminClient().fetch<(Row & Record<string, unknown>)[]>(
    `*[_type in $types && ${NOT_DRAFT}]{..., ${LABEL}}`,
    { types: CONTENT_TYPES },
  );
  const hits = docs
    .map((doc) => ({ row: { _id: doc._id, _type: doc._type, label: doc.label }, fields: findMissingEn(doc) }))
    .filter((h) => h.fields.length > 0);
  const total = hits.reduce((n, h) => n + h.fields.length, 0);
  if (total === 0) return { status: 'ok', summary: 'Türkçesi dolu her metnin İngilizcesi de var.' };
  const fieldsById = new Map(hits.map((h) => [h.row._id, h.fields]));
  return {
    status: 'warn',
    summary: `${hits.length} içerikte ${total} metnin İngilizcesi eksik; EN sitede Türkçe ya da varsayılan metin görünür.`,
    fix: 'Bağlantılardan içeriği açıp EN sekmesini doldurun, sonra yayınlayın.',
    ...linkList(
      hits.map((h) => h.row),
      (r) => {
        const f = fieldsById.get(r._id) ?? [];
        return ` (${f.slice(0, 3).join(', ')}${f.length > 3 ? ` +${f.length - 3}` : ''})`;
      },
    ),
  };
}

async function checkNoImages(): Promise<CheckBody> {
  const rows = await adminClient().fetch<Row[]>(
    // coalesce: a missing `images` field makes count() null, and a null filter never matches.
    `*[_type in ["aiWork", "productionProject"] && ${NOT_DRAFT} && count(coalesce(images[defined(asset)], [])) == 0]{_id, _type, ${LABEL}}`,
  );
  if (rows.length === 0) return { status: 'ok', summary: 'Yayındaki her işin en az bir görseli var.' };
  return {
    status: 'warn',
    summary: `Yayındaki ${rows.length} işin görseli yok; listelerde boş kutu olarak görünür.`,
    fix: 'İşi açıp görsel ekleyin veya yayından kaldırın.',
    ...linkList(rows),
  };
}

async function checkStaleDrafts(now: Date): Promise<CheckBody> {
  const cutoff = new Date(now.getTime() - STALE_DRAFT_DAYS * DAY_MS).toISOString();
  const rows = await adminClient().fetch<Row[]>(
    `*[_id in path("drafts.**") && _type in $types && dateTime(_updatedAt) < dateTime($cutoff)] | order(_updatedAt asc){_id, _type, ${LABEL}}`,
    { types: CONTENT_TYPES, cutoff },
  );
  if (rows.length === 0) return { status: 'ok', summary: `${STALE_DRAFT_DAYS} günden eski taslak yok.` };
  return {
    status: 'warn',
    summary: `${rows.length} taslak ${STALE_DRAFT_DAYS} günden uzun süredir bekliyor.`,
    fix: 'Taslakları yayınlayın ya da "Taslağı at" ile kaldırın; unutulan taslaklar yanlışlıkla yayınlanabilir.',
    ...linkList(rows),
  };
}

async function checkOverdueSchedules(now: Date): Promise<CheckBody> {
  const before = new Date(now.getTime() - SCHEDULE_GRACE_MS).toISOString();
  const n = await adminClient().fetch<number>(
    `count(*[_type == "adminSchedule" && _id in path("admin.schedule.*") && status == "pending" && dateTime(runAt) < dateTime($before)])`,
    { before },
  );
  if (n === 0) return { status: 'ok', summary: 'Gecikmiş planlı işlem yok.' };
  return {
    status: 'warn',
    summary: `${n} planlı işlemin zamanı geçti ama çalışmadı.`,
    fix: 'Planlı Yayınlar sayfasından "Şimdi çalıştır" deyin; sürerse Zamanlama (cron) satırını kontrol edin.',
    links: [{ label: 'Planlı Yayınlar', href: '/admin/schedule' }],
  };
}

async function checkInstagram(env: Env, now: Date): Promise<CheckBody> {
  const before = new Date(now.getTime() - SCHEDULE_GRACE_MS).toISOString();
  const r = await adminClient().fetch<{
    accounts: InstagramHealthAccount[];
    failed: number;
    overdue: number;
    videos: number;
  }>(
    `{
      "accounts": *[_type == "adminInstagramAccount" && _id in path("admin.igaccount.*")]{userId, username, expiresAt, lastError},
      "failed": count(*[_type == "adminSocialPost" && _id in path("admin.social.*") && status == "failed"]),
      "overdue": count(*[_type == "adminSocialPost" && _id in path("admin.social.*") && status == "scheduled" && dateTime(runAt) < dateTime($before)]),
      "videos": count(*[_type == "adminSocialPost" && _id in path("admin.social.*") && status in ["draft", "scheduled", "publishing"] && count(media[_type == "socialVideo"]) > 0])
    }`,
    { before },
  );
  return evaluateInstagram(r.accounts ?? [], r, Boolean(env.BLOB_READ_WRITE_TOKEN), now);
}

async function checkTrash(now: Date): Promise<CheckBody> {
  const until = new Date(now.getTime() + TRASH_WARN_DAYS * DAY_MS).toISOString();
  const r = await adminClient().fetch<{ soon: number; total: number }>(
    `{"soon": count(*[_type == "adminTrash" && _id in path("admin.trash.*") && dateTime(purgeAfter) < dateTime($until)]), "total": count(*[_type == "adminTrash" && _id in path("admin.trash.*")])}`,
    { until },
  );
  if (r.soon === 0) {
    return { status: 'ok', summary: r.total ? `Çöpte ${r.total} öğe var; ${TRASH_WARN_DAYS} gün içinde silinecek olan yok.` : 'Çöp Kutusu boş.' };
  }
  return {
    status: 'warn',
    summary: `${r.soon} öğe ${TRASH_WARN_DAYS} gün içinde kalıcı olarak silinecek.`,
    fix: 'Gerekiyorsa Çöp Kutusundan geri yükleyin; geri yüklenmeyenler otomatik silinir.',
    links: [{ label: 'Çöp Kutusu', href: '/admin/trash' }],
  };
}

async function checkQuota(env: Env): Promise<CheckBody> {
  const count = await adminClient().fetch<number>(`count(*)`);
  return evaluateQuota(count, parseQuota(env.ADMIN_DOC_QUOTA));
}

/** Every check, in display order. Never rejects. */
export async function runHealthChecks(env: Env = process.env, now: Date = new Date()): Promise<HealthCheck[]> {
  const s = (id: string, section: HealthSection, title: string) => ({ id, section, title });
  return Promise.all([
    runCheck(s('env', 'settings', 'Ortam değişkenleri'), () => evaluateEnv(env)),
    runCheck(s('smtp', 'settings', 'E-posta (SMTP)'), () => evaluateSmtp(env)),
    runCheck(s('revalidate', 'settings', 'Yayın webhook anahtarı'), () => evaluateRevalidateSecret(env)),
    runCheck(s('cron', 'settings', 'Zamanlama (cron)'), () => checkCron(env, now)),
    runCheck(s('sanity', 'connections', 'Sanity bağlantısı'), checkSanityToken),
    runCheck(s('history', 'connections', 'Sanity geçmiş servisi'), checkHistory),
    runCheck(s('instagram', 'connections', 'Instagram bağlantısı'), () => checkInstagram(env, now)),
    runCheck(s('alt', 'content', 'Alt metni olmayan görseller'), checkMissingAlt),
    runCheck(s('en', 'content', 'Eksik İngilizce çeviriler'), checkMissingEn),
    runCheck(s('noimages', 'content', 'Görseli olmayan yayındaki işler'), checkNoImages),
    runCheck(s('drafts', 'content', `${STALE_DRAFT_DAYS} günden eski taslaklar`), () => checkStaleDrafts(now)),
    runCheck(s('schedules', 'content', 'Gecikmiş planlı işlemler'), () => checkOverdueSchedules(now)),
    runCheck(s('trash', 'content', 'Silinmek üzere olan çöp öğeleri'), () => checkTrash(now)),
    runCheck(s('quota', 'content', 'Belge kotası'), () => checkQuota(env)),
  ]);
}
