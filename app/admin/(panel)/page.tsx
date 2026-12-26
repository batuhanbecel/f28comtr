import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';

import { listActivity } from '@/lib/admin/activity';
import { requireAdmin } from '@/lib/admin/auth';
import { hasWriteToken } from '@/lib/admin/client';
import {
  getDashboardData,
  getPendingReviewsSummary,
  getUnreadMessagesSummary,
  getUpcomingSchedules,
  type DashboardData,
  type DashboardItem,
  type DashboardMessage,
  type DashboardReview,
  type DashboardSchedule,
} from '@/lib/admin/dashboard';
import { can, type Capability } from '@/lib/admin/permissions';
import { adminHrefFor, editCapabilityFor } from '@/lib/admin/routes';
import { ACTIVITY_LABELS, type ActivityEntry } from '@/lib/admin/types';

import { ButtonLink } from '../_ui/Button';
import { EmptyState } from '../_ui/EmptyState';
import { ErrorState } from '../_ui/ErrorState';
import { Icon } from '../_ui/Icon';
import { PageHeader } from '../_ui/PageHeader';
import { RelativeTime } from '../_ui/RelativeTime';

export const metadata: Metadata = { title: 'Genel Bakış' };

const rtf = new Intl.RelativeTimeFormat('tr', { numeric: 'auto' });
function relative(iso?: string): string {
  if (!iso) return '';
  const diff = (new Date(iso).getTime() - Date.now()) / 1000;
  const abs = Math.abs(diff);
  if (abs < 60) return rtf.format(Math.round(diff), 'second');
  if (abs < 3600) return rtf.format(Math.round(diff / 60), 'minute');
  if (abs < 86400) return rtf.format(Math.round(diff / 3600), 'hour');
  if (abs < 86400 * 30) return rtf.format(Math.round(diff / 86400), 'day');
  return new Date(iso).toLocaleDateString('tr-TR', { day: 'numeric', month: 'short', year: 'numeric' });
}

function ItemList({
  items,
  withTime,
  empty,
  canOpen,
}: {
  items: DashboardItem[];
  withTime?: boolean;
  empty: string;
  /** Rows the role cannot open render as plain text instead of a link to /admin/denied. */
  canOpen: (type: string) => boolean;
}) {
  if (items.length === 0) return <p className="a-muted a-bento__empty">{empty}</p>;
  return (
    <ul className="a-rows">
      {items.map((item) => {
        const body = (
          <>
            <span className="a-row__label">{item.label}</span>
            <span className="a-row__meta">
              {item.typeLabel}
              {withTime && item.updatedAt ? ` · ${relative(item.updatedAt)}` : ''}
            </span>
          </>
        );
        return (
          <li key={`${item.type}:${item.id}`}>
            {canOpen(item.type) ? (
              <Link href={item.href} className="a-row">
                {body}
              </Link>
            ) : (
              <div className="a-row">{body}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

const LOAD_ERROR = 'Yüklenemedi';
const LOAD_DETAIL = 'Sayfayı yenileyin; sorun sürerse Sanity bağlantısını kontrol edin.';

/** Settled value, null when the widget is hidden for this role, or 'error'. */
type Widget<T> = T | null | 'error';
async function widget<T>(enabled: boolean, load: () => Promise<T>, name: string): Promise<Widget<T>> {
  if (!enabled) return null;
  const [r] = await Promise.allSettled([load()]);
  if (r.status === 'fulfilled') return r.value;
  console.error(`[admin/dashboard] ${name} failed`, r.reason instanceof Error ? r.reason.message : 'unknown');
  return 'error';
}

const QUICK_ACTIONS: { label: string; href: string; cap: Capability }[] = [
  { label: 'Yeni AI iş', href: '/admin/ai-works/new', cap: 'content.create' },
  { label: 'Yeni sanatçı', href: '/admin/artists/new', cap: 'content.create' },
  { label: 'Yeni prodüksiyon', href: '/admin/production/new', cap: 'content.create' },
  { label: 'Görsel yükle', href: '/admin/media', cap: 'media.upload' },
  { label: 'AI portfolyoya ekle', href: '/admin/ai-portfolio', cap: 'portfolio.manage' },
];

function ActivityList({ entries }: { entries: ActivityEntry[] }) {
  if (entries.length === 0) return <p className="a-muted a-bento__empty">Henüz yok.</p>;
  return (
    <ul className="a-rows">
      {entries.map((e) => {
        const text = `${e.actor.name} · ${ACTIVITY_LABELS[e.action] ?? e.action}${e.label ? ` · ${e.label}` : ''}`;
        const meta = <RelativeTime iso={e.at} />;
        return (
          <li key={e._key}>
            {e.targetId && e.targetType ? (
              <Link href={adminHrefFor(e.targetType, e.targetId)} className="a-row">
                <span className="a-row__label">{text}</span>
                <span className="a-row__meta">{meta}</span>
              </Link>
            ) : (
              <span className="a-row">
                <span className="a-row__label">{text}</span>
                <span className="a-row__meta">{meta}</span>
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function ScheduleList({ items }: { items: DashboardSchedule[] }) {
  if (items.length === 0) return <p className="a-muted a-bento__empty">Henüz yok.</p>;
  return (
    <ul className="a-rows">
      {items.map((s) => (
        <li key={s.id}>
          <Link href={s.href} className="a-row">
            <span className="a-row__label">{s.label}</span>
            <span className="a-row__meta">
              {s.action === 'publish' ? 'Yayınlanacak' : 'Yayından kalkacak'} · <RelativeTime iso={s.runAt} />
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function ReviewList({ items, canOpen }: { items: DashboardReview[]; canOpen: (type: string) => boolean }) {
  if (items.length === 0) return <p className="a-muted a-bento__empty">İnceleme bekleyen içerik yok.</p>;
  return (
    <ul className="a-rows">
      {items.map((r) => {
        const body = (
          <>
            <span className="a-row__label">
              {r.label ?? 'İsimsiz'}
              {r.note ? <span className="a-faint"> · “{r.note.length > 80 ? `${r.note.slice(0, 80)}…` : r.note}”</span> : null}
            </span>
            <span className="a-row__meta">
              {r.typeLabel} · {r.name} · <RelativeTime iso={r.at} />
            </span>
          </>
        );
        return (
          <li key={`${r.docType}:${r.docId}`}>
            {canOpen(r.docType) ? (
              <Link href={r.href} className="a-row">
                {body}
              </Link>
            ) : (
              <div className="a-row">{body}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function MessageList({ items }: { items: DashboardMessage[] }) {
  if (items.length === 0) return <p className="a-muted a-bento__empty">Henüz yok.</p>;
  return (
    <ul className="a-rows">
      {items.map((m) => (
        <li key={m.id}>
          <Link href={m.href} className="a-row">
            <span className="a-row__label">
              {m.name} · {m.subject}
            </span>
            <span className="a-row__meta">{m.receivedAt ? <RelativeTime iso={m.receivedAt} /> : null}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export default async function AdminDashboardPage() {
  const user = await requireAdmin();
  const allowed = (cap: Capability) => can(user.role, cap);
  const canOpen = (type: string) => allowed(editCapabilityFor(type));

  // The overview is about site content; a send-only employee has none of it.
  if (!allowed('content.edit')) redirect(user.mustChangePassword ? '/admin/profile?zorunlu=1' : '/transfer');

  if (!hasWriteToken()) {
    return (
      <div className="a-page">
        <PageHeader index="01" title="Genel bakış" />
        <EmptyState title="Sanity yazma anahtarı eksik">
          Sunucuda <code>SANITY_API_WRITE_TOKEN</code> tanımlanmadan panel içerik okuyamaz ve kaydedemez. Vercel → Settings →
          Environment Variables bölümünden ekleyip yeniden dağıtın.
        </EmptyState>
      </div>
    );
  }

  const [main, activity, schedules, messages, reviews] = await Promise.all([
    widget<DashboardData>(true, getDashboardData, 'overview'),
    widget(allowed('activity.view'), () => listActivity({ days: 7, limit: 8 }), 'activity'),
    widget(allowed('schedule.view'), getUpcomingSchedules, 'schedules'),
    widget(allowed('messages.view'), getUnreadMessagesSummary, 'messages'),
    // Editors+ (the roles that can publish and so resolve a request).
    widget(allowed('content.publish'), getPendingReviewsSummary, 'reviews'),
  ]);
  const data = main && main !== 'error' ? main : null;
  const counts = data?.counts;
  const health = data?.health;
  const healthTotal = health
    ? health.missingAlt.length + health.missingSlug.length + health.duplicateSlugs.length + health.noImages.length
    : 0;
  const quick = QUICK_ACTIONS.filter((a) => allowed(a.cap));

  const stats = counts
    ? [
        { label: 'AI işler', value: counts.aiWorks, href: '/admin/ai-works' },
        { label: 'AI portfolyo görseli', value: counts.portfolio, href: allowed('portfolio.manage') ? '/admin/ai-portfolio' : null },
        { label: 'Sanatçı', value: counts.artists, href: '/admin/artists' },
        { label: 'Prodüksiyon işi', value: counts.production, href: '/admin/production' },
      ]
    : [];

  return (
    <div className="a-page">
      <PageHeader
        index="01"
        title="Genel bakış"
        intro="Sitedeki içeriğin durumu, yayın bekleyen taslaklar ve düzeltilmesi gerekenler."
        actions={
          <>
            {allowed('portfolio.manage') ? (
              <ButtonLink href="/admin/ai-portfolio" icon="upload" variant="ghost">
                Görsel yükle
              </ButtonLink>
            ) : null}
            {allowed('content.create') ? (
              <ButtonLink href="/admin/ai-works/new" icon="plus" variant="primary">
                Yeni AI iş
              </ButtonLink>
            ) : null}
          </>
        }
      />

      <div className="a-bento">
        {data ? (
          <section className="a-bento__cell a-bento__stats" aria-label="Sayılar">
            {stats.map((s) =>
              s.href ? (
                <Link key={s.label} href={s.href} className="a-stat">
                  <span className="a-stat__value a-mono">{String(s.value).padStart(2, '0')}</span>
                  <span className="a-stat__label">{s.label}</span>
                </Link>
              ) : (
                <div key={s.label} className="a-stat">
                  <span className="a-stat__value a-mono">{String(s.value).padStart(2, '0')}</span>
                  <span className="a-stat__label">{s.label}</span>
                </div>
              ),
            )}
          </section>
        ) : (
          <section className="a-bento__cell a-bento__wide" aria-label="Sayılar">
            <ErrorState title={`İçerik özeti ${LOAD_ERROR.toLowerCase()}`} detail={LOAD_DETAIL} />
          </section>
        )}

        {quick.length ? (
          <section className="a-bento__cell" aria-labelledby="dash-quick">
            <h2 id="dash-quick" className="a-bento__title">
              Hızlı işlemler
            </h2>
            <ul className="a-rows">
              {quick.map((a) => (
                <li key={a.href}>
                  <Link href={a.href} className="a-row">
                    <span className="a-row__label">{a.label}</span>
                    <span className="a-row__meta">
                      <Icon name="right" size={14} />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {reviews !== null ? (
          <section className="a-bento__cell" aria-labelledby="dash-reviews">
            <h2 id="dash-reviews" className="a-bento__title">
              İnceleme bekleyenler{' '}
              {reviews !== 'error' ? (
                <span className={`a-mono ${reviews.count ? 'a-warn' : 'a-faint'}`}>{String(reviews.count).padStart(2, '0')}</span>
              ) : null}
            </h2>
            {reviews === 'error' ? (
              <ErrorState title={LOAD_ERROR} detail={LOAD_DETAIL} />
            ) : (
              <ReviewList items={reviews.items} canOpen={canOpen} />
            )}
            {reviews !== 'error' && reviews.count > reviews.items.length ? (
              <p className="a-hint">
                {reviews.count - reviews.items.length} istek daha — listelerdeki “İnceleme bekleyen” sekmesinde.
              </p>
            ) : null}
          </section>
        ) : null}

        {messages !== null ? (
          <section className="a-bento__cell" aria-labelledby="dash-messages">
            <h2 id="dash-messages" className="a-bento__title">
              Mesajlar{' '}
              {messages !== 'error' ? (
                <span className={`a-mono ${messages.count ? 'a-warn' : 'a-faint'}`}>
                  {String(messages.count).padStart(2, '0')} okunmamış
                </span>
              ) : null}
            </h2>
            {messages === 'error' ? (
              <ErrorState title={LOAD_ERROR} detail={LOAD_DETAIL} />
            ) : (
              <MessageList items={messages.latest} />
            )}
            <Link href="/admin/messages" className="a-link">
              Tüm mesajlar
            </Link>
          </section>
        ) : null}

        {schedules !== null ? (
          <section className="a-bento__cell" aria-labelledby="dash-schedule">
            <h2 id="dash-schedule" className="a-bento__title">
              Planlı yayınlar
            </h2>
            {schedules === 'error' ? <ErrorState title={LOAD_ERROR} detail={LOAD_DETAIL} /> : <ScheduleList items={schedules} />}
            <Link href="/admin/schedule" className="a-link">
              Tüm planlı yayınlar
            </Link>
          </section>
        ) : null}

        {activity !== null ? (
          <section className="a-bento__cell" aria-labelledby="dash-activity">
            <h2 id="dash-activity" className="a-bento__title">
              Son etkinlik
            </h2>
            {activity === 'error' ? <ErrorState title={LOAD_ERROR} detail={LOAD_DETAIL} /> : <ActivityList entries={activity} />}
            <Link href="/admin/activity" className="a-link">
              Tüm etkinlik
            </Link>
          </section>
        ) : null}

        {data ? (
          <>
            <section className="a-bento__cell a-bento__wide" aria-labelledby="dash-drafts">
              <h2 id="dash-drafts" className="a-bento__title">
                Yayın bekleyen taslaklar <span className="a-mono a-faint">{String(data.drafts.length).padStart(2, '0')}</span>
              </h2>
              <ItemList canOpen={canOpen} items={data.drafts} withTime empty="Bekleyen taslak yok — tüm değişiklikler yayında." />
            </section>

            <section className="a-bento__cell" aria-labelledby="dash-recent">
              <h2 id="dash-recent" className="a-bento__title">
                Son değişiklikler
              </h2>
              <ItemList canOpen={canOpen} items={data.recent} withTime empty="Henüz değişiklik yok." />
            </section>
          </>
        ) : null}

        {health ? (
          <section className="a-bento__cell a-bento__wide" aria-labelledby="dash-health">
            <h2 id="dash-health" className="a-bento__title">
              İçerik sağlığı{' '}
              <span className={`a-mono ${healthTotal ? 'a-warn' : 'a-ok'}`}>
                {healthTotal ? `${healthTotal} sorun` : 'temiz'}
              </span>
            </h2>
            {healthTotal === 0 ? (
              <p className="a-muted a-bento__empty">
                <Icon name="check" size={16} /> Alt metinler, slug’lar ve görseller yerinde.
              </p>
            ) : (
              <div className="a-health">
                {health.noImages.length ? (
                  <div>
                    <h3 className="a-health__title">Görseli olmayan işler</h3>
                    <ItemList canOpen={canOpen} items={health.noImages} empty="" />
                  </div>
                ) : null}
                {health.missingSlug.length ? (
                  <div>
                    <h3 className="a-health__title">Slug eksik (sayfası açılmaz)</h3>
                    <ItemList canOpen={canOpen} items={health.missingSlug} empty="" />
                  </div>
                ) : null}
                {health.duplicateSlugs.map((d) => (
                  <div key={d.slug}>
                    <h3 className="a-health__title">
                      Aynı slug: <span className="a-mono">{d.slug}</span>
                    </h3>
                    <ItemList canOpen={canOpen} items={d.items} empty="" />
                  </div>
                ))}
                {health.missingAlt.length ? (
                  <div>
                    <h3 className="a-health__title">Alt metin eksik</h3>
                    <ItemList canOpen={canOpen} items={health.missingAlt} empty="" />
                  </div>
                ) : null}
              </div>
            )}
          </section>
        ) : null}
      </div>
    </div>
  );
}
