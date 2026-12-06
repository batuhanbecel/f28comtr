import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';

import { requireCapability } from '@/lib/admin/auth';
import { docLabel, getDocWithDraft, isContentDocId, type SanityDocBase } from '@/lib/admin/docs';
import { getPageDoc, SITE_ASSETS_FIELDS, SITE_ASSETS_TYPE } from '@/lib/admin/pageFields';
import { diffDocuments, diffRefs, unchangedKeys, type ChangeStatus } from '@/lib/admin/diff';
import { fieldLabel, summarizeValue, topLevelDiff } from '@/lib/admin/restore.shared';
import {
  isRevisionType,
  listRevisions,
  loadRevisionDoc,
  resolveRefLabels,
  type RevisionItem,
  type RevisionList,
  type RevisionSourceRef,
} from '@/lib/admin/revisions';
import { adminHrefFor, adminRevisionsHref, TYPE_LABELS } from '@/lib/admin/routes';

import { ButtonLink } from '../../../_ui/Button';
import { EmptyState } from '../../../_ui/EmptyState';
import { PageHeader } from '../../../_ui/PageHeader';
import { changeSummary, FieldDiffCell, type DiffContext } from './FieldDiff';
import { RestoreRevisionButton } from './RestoreRevisionButton';
import '../revisions.css';

export const metadata: Metadata = { title: 'Geçmiş' };

type SearchParams = {
  type?: string | string[];
  rev?: string | string[];
  d?: string | string[];
  snap?: string | string[];
  /** Compare against: 'published' (when a draft exists) or the current draft (default). */
  vs?: string | string[];
  /** '1' also lists the fields that did not change. */
  all?: string | string[];
};

type Target = 'draft' | 'published';
interface ViewOpts {
  vs: Target;
  all: boolean;
}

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

function viewQuery(view: ViewOpts): string {
  return `${view.vs === 'published' ? '&vs=published' : ''}${view.all ? '&all=1' : ''}`;
}

function itemHref(id: string, type: string, item: RevisionItem | null, view: ViewOpts): string {
  const base = adminRevisionsHref(id, type);
  const sel = !item
    ? ''
    : item.kind === 'snapshot'
      ? `&snap=${encodeURIComponent(item.key)}`
      : `&rev=${encodeURIComponent(item.rev)}&d=${encodeURIComponent(item.docId)}`;
  return `${base}${sel}${viewQuery(view)}`;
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

/** Field-path label: "Künye › Fotoğrafçılar". */
function pathLabel(type: string, path: string[], resolveTop: (key: string) => string): string {
  return path.map((seg, i) => (i === 0 ? resolveTop(seg) : fieldLabel(type, seg))).join(' › ');
}

/** Restore wording against the draft; neutral wording against the published copy (restore writes the draft). */
const KIND_LABEL: Record<Target, Record<ChangeStatus, string>> = {
  draft: { added: 'Eklenecek', removed: 'Kaldırılacak', changed: 'Değişecek' },
  published: { added: 'Yalnızca bu sürümde', removed: 'Yalnızca yayında', changed: 'Farklı' },
};
const ONLY_LABELS: Record<Target, Pick<DiffContext, 'onlyBefore' | 'onlyAfter'>> = {
  draft: { onlyBefore: 'Kaldırılacak', onlyAfter: 'Eklenecek' },
  published: { onlyBefore: 'Yalnızca yayında', onlyAfter: 'Yalnızca bu sürümde' },
};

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

  const { doc: current, published, hasDraft } = await getDocWithDraft<Record<string, unknown>>(id);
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
  // What the selected revision is compared with: the current draft (what a restore overwrites) or the published copy.
  const canChooseTarget = hasDraft && Boolean(published);
  const view: ViewOpts = { vs: canChooseTarget && first(sp.vs) === 'published' ? 'published' : 'draft', all: first(sp.all) === '1' };
  const target = view.vs === 'published' && published ? published : current;
  const targetName = view.vs === 'published' ? 'Yayında' : hasDraft ? 'Şimdi (taslak)' : 'Şimdi';

  // The restore button works on the draft, whatever the view compares.
  const restoreDiff = revisionDoc ? topLevelDiff(current, revisionDoc, ['orderRank']) : [];
  const IGNORE = ['orderRank'];
  const entries = revisionDoc ? diffDocuments(target, revisionDoc, { ignore: IGNORE }) : [];
  const changedTop = new Set(entries.map((e) => e.path[0])).size;
  const sameKeys = revisionDoc && view.all ? unchangedKeys(target, revisionDoc, entries, IGNORE) : [];
  const refs = diffRefs(entries);
  const ctx: DiffContext = { refLabels: await resolveRefLabels(refs.refIds), ...ONLY_LABELS[view.vs] };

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
                      href={itemHref(id, type, item, view)}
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

            {selected && revisionDoc ? (
              <div className="rv-switches">
                {canChooseTarget ? (
                  <nav className="rv-switch" aria-label="Karşılaştırılan içerik">
                    <span className="a-faint">Karşılaştır:</span>
                    <Link
                      href={itemHref(id, type, selected, { ...view, vs: 'draft' })}
                      aria-current={view.vs === 'draft' ? 'true' : undefined}
                      className="rv-switch__opt"
                      scroll={false}
                      replace
                    >
                      Taslak
                    </Link>
                    <Link
                      href={itemHref(id, type, selected, { ...view, vs: 'published' })}
                      aria-current={view.vs === 'published' ? 'true' : undefined}
                      className="rv-switch__opt"
                      scroll={false}
                      replace
                    >
                      Yayındaki
                    </Link>
                  </nav>
                ) : null}
                <Link
                  href={itemHref(id, type, selected, { ...view, all: !view.all })}
                  className="a-link rv-switch__all"
                  scroll={false}
                  replace
                >
                  {view.all ? 'Yalnızca değişen alanlar' : 'Değişmeyen alanları da göster'}
                </Link>
              </div>
            ) : null}

            {revisionError ? (
              <p className="rv-alert" role="alert">
                {revisionError}
              </p>
            ) : selected && !revisionDoc ? (
              <p className="a-muted">Bu sürümde belge içeriği yok: o anda silinmiş ya da henüz oluşturulmamış olabilir.</p>
            ) : entries.length === 0 ? (
              <p className="a-muted">Bu sürüm {view.vs === 'published' ? 'yayındaki içerikle' : 'şimdiki içerikle'} aynı.</p>
            ) : (
              <>
                <p className="a-muted">
                  {view.vs === 'published' ? 'Yayındakinden farklı alanlar' : 'Geri yüklenirse değişecek alanlar'}:{' '}
                  <span className="a-mono">{changedTop}</span>. Sıralama (orderRank) karşılaştırılmaz ve geri alınmaz.
                </p>
                <p className="a-hint rv-legend">
                  <del className="rv-w rv-w--del">Üstü çizili</del> yalnızca {view.vs === 'published' ? 'yayında' : 'şimdiki içerikte'},{' '}
                  <ins className="rv-w rv-w--add">vurgulu</ins> yalnızca bu sürümde.
                </p>
                <table className="a-table rv-diff">
                  <caption className="a-sr">
                    {targetName} ile seçili sürüm arasındaki alan farkları
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Alan</th>
                      <th scope="col">{targetName}</th>
                      <th scope="col">Bu sürüm</th>
                    </tr>
                  </thead>
                  <tbody>
                    {entries.map((e) => {
                      const summary = changeSummary(e.change);
                      return (
                        <tr key={e.path.join('.')} className="rv-diff__row rv-diff__row--changed">
                          <th scope="row">
                            <span className="rv-diff__field">{pathLabel(type, e.path, resolveLabel)}</span>
                            <span className={`rv-diff__kind rv-diff__kind--${e.status}`}>{KIND_LABEL[view.vs][e.status]}</span>
                            {summary ? <span className="rv-diff__kind a-mono">{summary}</span> : null}
                          </th>
                          <td className="rv-diff__before">
                            <FieldDiffCell change={e.change} side="before" ctx={ctx} />
                          </td>
                          <td className="rv-diff__after">
                            <FieldDiffCell change={e.change} side="after" ctx={ctx} />
                          </td>
                        </tr>
                      );
                    })}
                    {sameKeys.map((key) => {
                      const text = summarizeValue(target[key]);
                      return (
                        <tr key={`same-${key}`} className="rv-diff__row rv-diff__row--same">
                          <th scope="row">
                            <span className="rv-diff__field">{resolveLabel(key)}</span>
                            <span className="rv-diff__kind">Aynı</span>
                          </th>
                          <td>{text}</td>
                          <td>{text}</td>
                        </tr>
                      );
                    })}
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
                disabled={!revisionDoc || restoreDiff.length === 0}
                disabledHint={
                  !revisionDoc
                    ? 'Bu sürüm geri yüklenemez.'
                    : restoreDiff.length === 0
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
