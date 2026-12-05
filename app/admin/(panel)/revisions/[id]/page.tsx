import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';

import { requireCapability } from '@/lib/admin/auth';
import { docLabel, getDocWithDraft, isContentDocId, type SanityDocBase } from '@/lib/admin/docs';
import { getPageDoc, SITE_ASSETS_FIELDS, SITE_ASSETS_TYPE } from '@/lib/admin/pageFields';
import { fieldLabel, summarizeValue, topLevelDiff } from '@/lib/admin/restore.shared';
import {
  isRevisionType,
  listRevisions,
  loadRevisionDoc,
  type RevisionItem,
  type RevisionList,
  type RevisionSourceRef,
} from '@/lib/admin/revisions';
import { adminHrefFor, adminRevisionsHref, TYPE_LABELS } from '@/lib/admin/routes';

import { ButtonLink } from '../../../_ui/Button';
import { EmptyState } from '../../../_ui/EmptyState';
import { PageHeader } from '../../../_ui/PageHeader';
import { RestoreRevisionButton } from './RestoreRevisionButton';
import '../revisions.css';

export const metadata: Metadata = { title: 'Geçmiş' };

type SearchParams = { type?: string | string[]; rev?: string | string[]; d?: string | string[]; snap?: string | string[] };

const RETENTION_NOTE = 'Sanity geçmişi plana göre 3–365 gün saklar. Panel ayrıca her yayının son 20 kopyasını tutar.';

const TIME = new Intl.DateTimeFormat('tr-TR', {
  timeZone: 'Europe/Istanbul',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

function formatTime(iso: string): string {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? TIME.format(t) : '—';
}

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

function itemHref(id: string, type: string, item: RevisionItem): string {
  const base = adminRevisionsHref(id, type);
  if (item.kind === 'snapshot') return `${base}&snap=${encodeURIComponent(item.key)}`;
  return `${base}&rev=${encodeURIComponent(item.rev)}&d=${encodeURIComponent(item.docId)}`;
}

function sameItem(a: RevisionItem, b: RevisionItem): boolean {
  if (a.kind === 'snapshot' && b.kind === 'snapshot') return a.key === b.key;
  if (a.kind === 'history' && b.kind === 'history') return a.rev === b.rev && a.docId === b.docId;
  return false;
}

function pickSelected(list: RevisionList, sp: SearchParams): RevisionItem | null {
  const snap = first(sp.snap);
  const rev = first(sp.rev);
  const d = first(sp.d);
  if (snap) {
    const found = list.snapshots.find((s) => s.key === snap);
    if (found) return found;
  }
  if (rev) {
    const found = list.history.find((h) => h.rev === rev && (!d || h.docId === d));
    if (found) return found;
  }
  return list.items[0] ?? null;
}

function toSourceRef(item: RevisionItem): RevisionSourceRef {
  return item.kind === 'history'
    ? { kind: 'history', docId: item.docId, rev: item.rev }
    : { kind: 'snapshot', index: item.index, key: item.key };
}

/** Field title from the page-copy config when there is one, else FIELD_LABELS. */
function labelResolver(type: string): (key: string) => string {
  const fields = type === SITE_ASSETS_TYPE ? SITE_ASSETS_FIELDS : getPageDoc(type)?.fields;
  const titles = new Map((fields ?? []).map((f) => [f.name, f.title]));
  return (key) => titles.get(key) ?? fieldLabel(type, key);
}

const KIND_LABEL = { added: 'Eklenecek', removed: 'Kaldırılacak', changed: 'Değişecek' } as const;

export default async function RevisionsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<SearchParams>;
}) {
  await requireCapability('revisions.view');
  const { id: rawId } = await params;
  const sp = await searchParams;
  const id = rawId;
  const type = first(sp.type);
  if (!isContentDocId(id) || !isRevisionType(type)) notFound();

  const { doc: current, published } = await getDocWithDraft<Record<string, unknown>>(id);
  if (!current) notFound();
  if (current._type !== type || (published && published._type !== type)) notFound();

  const label = docLabel(current, type);
  const editorHref = adminHrefFor(type, id);

  let list: RevisionList;
  let listError: string | null = null;
  try {
    list = await listRevisions(id);
  } catch (e) {
    console.error('[admin/revisions] list failed', e instanceof Error ? e.message : 'unknown');
    list = { history: [], snapshots: [], items: [] };
    listError = 'Sürümler yüklenemedi. Sayfayı yenileyip tekrar deneyin.';
  }

  const selected = pickSelected(list, sp);
  let revisionDoc: SanityDocBase | null = null;
  let revisionError: string | null = null;
  if (selected) {
    try {
      revisionDoc = await loadRevisionDoc(id, toSourceRef(selected));
    } catch (e) {
      revisionError = e instanceof Error ? e.message : 'Sürüm okunamadı.';
    }
  }

  const resolveLabel = labelResolver(type);
  const diff = revisionDoc
    ? topLevelDiff(current, revisionDoc, ['orderRank']).map((d) => ({
        ...d,
        label: resolveLabel(d.key),
        beforeText: summarizeValue(d.before),
        afterText: summarizeValue(d.after),
      }))
    : [];

  return (
    <div className="a-page rv-page">
      <PageHeader
        index={TYPE_LABELS[type] ?? type}
        title={`Geçmiş: ${label}`}
        intro="Bir sürüm seçin, şimdiki içerikle farkını görün ve isterseniz taslağa geri yükleyin."
        actions={
          <ButtonLink href={editorHref} icon="left" variant="ghost">
            Editöre dön
          </ButtonLink>
        }
      />

      <p className="a-hint rv-note">{RETENTION_NOTE}</p>
      {list.historyError ? (
        <p className="rv-alert" role="status">
          {list.historyError} Yalnızca panelin yayın kopyaları gösteriliyor.
        </p>
      ) : null}
      {listError ? (
        <p className="rv-alert" role="alert">
          {listError}
        </p>
      ) : null}

      {list.items.length === 0 ? (
        <EmptyState title="Henüz sürüm yok">
          Sanity geçmişinde bu belge için kayıt bulunamadı ve panel henüz bir yayın kopyası almadı. Bir sonraki yayından
          sonra burada görünür.
        </EmptyState>
      ) : (
        <div className="rv-layout">
          <nav className="rv-list" aria-label="Sürümler">
            <p className="a-eyebrow">
              Sürümler <span className="a-mono">{list.items.length}</span>
            </p>
            <ol className="rv-list__items">
              {list.items.map((item) => {
                const isCurrent = selected ? sameItem(item, selected) : false;
                const key = item.kind === 'history' ? `h-${item.rev}-${item.docId}` : `s-${item.key}`;
                return (
                  <li key={key}>
                    <Link
                      href={itemHref(id, type, item)}
                      className={`rv-item ${isCurrent ? 'is-current' : ''}`}
                      aria-current={isCurrent ? 'true' : undefined}
                      scroll={false}
                      replace
                    >
                      <time className="a-mono rv-item__time" dateTime={item.at}>
                        {formatTime(item.at)}
                      </time>
                      <span className="rv-item__meta">
                        <span className={`rv-badge rv-badge--${item.kind === 'snapshot' ? 'copy' : item.source.toLowerCase()}`}>
                          {item.kind === 'snapshot' ? 'Yayın kopyası' : item.source}
                        </span>
                        <span className="a-faint">{item.kind === 'snapshot' ? 'Yayın' : item.target}</span>
                        {item.kind === 'snapshot' && item.by?.name ? <span className="a-faint">· {item.by.name}</span> : null}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ol>
          </nav>

          <section className="rv-detail" aria-labelledby="rv-detail-title">
            <h2 id="rv-detail-title" className="a-h2">
              {selected ? (
                <>
                  Seçili sürüm <span className="a-mono rv-detail__time">{formatTime(selected.at)}</span>
                </>
              ) : (
                'Sürüm seçin'
              )}
            </h2>

            {revisionError ? (
              <p className="rv-alert" role="alert">
                {revisionError}
              </p>
            ) : selected && !revisionDoc ? (
              <p className="a-muted">Bu sürümde belge içeriği yok: o anda silinmiş ya da henüz oluşturulmamış olabilir.</p>
            ) : diff.length === 0 ? (
              <p className="a-muted">Bu sürüm şimdiki içerikle aynı.</p>
            ) : (
              <>
                <p className="a-muted">
                  Geri yüklenirse değişecek alanlar: <span className="a-mono">{diff.length}</span>. Sıralama (orderRank) geri
                  alınmaz.
                </p>
                <table className="a-table rv-diff">
                  <caption className="a-sr">Şimdiki içerik ile seçili sürüm arasındaki farklar</caption>
                  <thead>
                    <tr>
                      <th scope="col">Alan</th>
                      <th scope="col">Şimdi</th>
                      <th scope="col">Bu sürüm</th>
                    </tr>
                  </thead>
                  <tbody>
                    {diff.map((d) => (
                      <tr key={d.key}>
                        <th scope="row">
                          <span className="rv-diff__field">{d.label}</span>
                          <span className={`rv-diff__kind rv-diff__kind--${d.kind}`}>{KIND_LABEL[d.kind]}</span>
                        </th>
                        <td className="rv-diff__before">{d.beforeText}</td>
                        <td className="rv-diff__after">{d.afterText}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}

            {selected ? (
              <RestoreRevisionButton
                pid={id}
                type={type}
                source={toSourceRef(selected)}
                editorHref={editorHref}
                disabled={!revisionDoc || diff.length === 0}
                disabledHint={
                  !revisionDoc
                    ? 'Bu sürüm geri yüklenemez.'
                    : diff.length === 0
                      ? 'Geri yüklenecek fark yok.'
                      : undefined
                }
              />
            ) : null}
          </section>
        </div>
      )}
    </div>
  );
}
