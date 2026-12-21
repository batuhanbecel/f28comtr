'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';

import Image from '@/components/Image';
import { assetUrl } from '@/lib/admin/image';
import { formatIstanbul } from '@/lib/admin/schedule.shared';
import {
  KIND_LABELS,
  SOCIAL_STATUS_LABELS,
  accountLabel,
  isVideo,
  thumbImage,
  SOCIAL_TABS,
  socialLabel,
  socialTabOf,
  type SocialRow,
  type SocialTab,
} from '@/lib/admin/social.shared';
import { coverSizes, type CoverSlot } from '@/lib/imageSizes';

import { ConfirmDialog } from '../../_ui/ConfirmDialog';
import { EmptyState } from '../../_ui/EmptyState';
import { ListTable, type ListColumn } from '../../_ui/ListTable';
import { Pagination } from '../../_ui/Pagination';
import { RelativeTime } from '../../_ui/RelativeTime';
import type { RowAction } from '../../_ui/RowActions';
import { StatusTabs } from '../../_ui/StatusTabs';
import { useToast } from '../../_ui/Toast';
import { useAdminUser } from '../../_ui/useAdminUser';
import { useListState } from '../../_ui/useListState';
import { deleteSocialAction } from './actions';
import type { AccountWithDays } from './accountDays';
import { AccountBanner } from './AccountBanner';

const THUMB_SLOTS: CoverSlot[] = [{ width: 48, height: 60, unit: 'px' }];

export function SocialList({
  rows,
  accounts,
  videoStorage,
  lastCronAt,
  lastSweepAt,
}: {
  rows: SocialRow[];
  accounts: AccountWithDays[];
  videoStorage: boolean;
  lastCronAt?: string;
  lastSweepAt?: string;
}) {
  const router = useRouter();
  const toast = useToast();
  const user = useAdminUser();
  const list = useListState<SocialTab>({ defaultStatus: 'scheduled' });
  const [deleting, setDeleting] = useState<SocialRow | null>(null);
  const [busy, setBusy] = useState(false);

  const counts = useMemo(() => {
    const c: Record<SocialTab, number> = { draft: 0, scheduled: 0, manual: 0, published: 0, failed: 0 };
    for (const r of rows) c[socialTabOf(r.status)] += 1;
    return c;
  }, [rows]);
  const tab = SOCIAL_TABS.some((t) => t.value === list.status) ? list.status : 'scheduled';
  const filtered = useMemo(() => {
    const out = rows.filter((r) => socialTabOf(r.status) === tab);
    // Upcoming: soonest first; the rest keep the server order (newest first).
    if (tab === 'scheduled' || tab === 'manual') out.sort((a, b) => (a.runAt ?? '').localeCompare(b.runAt ?? ''));
    return out;
  }, [rows, tab]);
  const { pageRows, pageCount, page } = list.paginate(filtered);
  const accountById = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);

  const remove = async () => {
    if (!deleting) return;
    setBusy(true);
    const res = await deleteSocialAction(deleting.id);
    setBusy(false);
    setDeleting(null);
    if (res.ok) toast.success('Paylaşım silindi');
    else toast.error(res.error);
    router.refresh();
  };

  const columns: ListColumn<SocialRow>[] = [
    {
      key: 'thumb',
      header: <span className="a-sr">Görsel</span>,
      width: '64px',
      render: (r) => {
        const img = thumbImage(r);
        const src = img ? assetUrl(img.asset._ref) : null;
        const hasVideo = r.media.some(isVideo);
        return (
          <span className={`soc-thumb ${r.kind === 'story' || r.kind === 'reel' ? 'soc-thumb--story' : ''}`}>
            {src ? (
              <Image src={src} alt="" fill sizes={coverSizes(src, THUMB_SLOTS)} className="a-cover" loading="lazy" />
            ) : hasVideo ? (
              <span className="soc-thumb__video a-mono">Video</span>
            ) : null}
            {r.media.length > 1 ? <span className="soc-thumb__count a-mono">{r.media.length}</span> : null}
          </span>
        );
      },
    },
    {
      key: 'post',
      header: 'Paylaşım',
      render: (r) => (
        <>
          <Link className="a-link soc-rowlink" href={`/admin/social/${r.id}`}>
            {socialLabel(r)}
          </Link>
          {r.linkSticker ? <span className="soc-rowmeta">Link sticker · elle paylaşılır</span> : null}
          {r.status === 'failed' && r.error ? <span className="soc-error">{r.error}</span> : null}
          {r.maybePublished ? <span className="soc-rowmeta">Gitmiş olabilir · Instagram’ı kontrol edin</span> : null}
        </>
      ),
    },
    { key: 'kind', header: 'Tür', render: (r) => KIND_LABELS[r.kind], width: '6rem' },
    {
      key: 'account',
      header: 'Hesap',
      width: '9rem',
      render: (r) => {
        const a = accountById.get(r.accountId);
        return a ? accountLabel(a) : <span className="a-muted">{r.accountId ? 'kaldırılmış' : 'seçilmedi'}</span>;
      },
    },
    {
      key: 'when',
      header: 'Zaman',
      mono: true,
      width: '10rem',
      render: (r) =>
        r.publishedAt ? formatIstanbul(r.publishedAt) : r.runAt ? formatIstanbul(r.runAt) : <span className="a-muted">—</span>,
    },
    {
      key: 'status',
      header: 'Durum',
      width: '10rem',
      render: (r) => (
        <span className={`soc-status soc-status--${r.status}`}>
          {SOCIAL_STATUS_LABELS[r.status]}
          {r.status === 'draft' && r.updatedAt ? (
            <>
              {' · '}
              <RelativeTime iso={r.updatedAt} />
            </>
          ) : null}
        </span>
      ),
    },
    { key: 'by', header: 'Oluşturan', width: '8rem', render: (r) => r.createdByName || '—' },
  ];

  const rowActions = (r: SocialRow): RowAction[] => {
    const actions: RowAction[] = [{ label: r.status === 'published' ? 'Aç' : 'Düzenle', href: `/admin/social/${r.id}` }];
    if (r.permalink) actions.push({ label: 'Instagram’da gör', href: r.permalink, external: true });
    const canDelete =
      r.status !== 'publishing' && (r.status === 'draft' ? user.can('social.edit') : user.can('social.publish'));
    if (canDelete) actions.push({ label: 'Sil', variant: 'danger', onSelect: () => setDeleting(r), disabled: busy });
    return actions;
  };

  return (
    <>
      <AccountBanner accounts={accounts} videoStorage={videoStorage} lastCronAt={lastCronAt} lastSweepAt={lastSweepAt} />
      <StatusTabs
        tabs={SOCIAL_TABS.map((t) => ({ value: t.value, label: t.label, count: counts[t.value] }))}
        value={tab}
        onChange={list.setStatus}
      />
      <ListTable
        caption="Instagram paylaşımları"
        rows={pageRows}
        columns={columns}
        getId={(r) => r.id}
        getLabel={(r) => socialLabel(r)}
        rowActions={rowActions}
        empty={
          <EmptyState title={tab === 'manual' ? 'Elle paylaşılacak story yok' : 'Bu sekmede paylaşım yok'}>
            {tab === 'scheduled' ? '“Yeni paylaşım” ile bir gönderi hazırlayıp zaman seçin.' : null}
          </EmptyState>
        }
      />
      <Pagination page={page} pageCount={pageCount} onPage={list.setPage} />
      <ConfirmDialog
        open={deleting !== null}
        title="Paylaşım silinsin mi?"
        confirmLabel="Sil"
        busy={busy}
        onConfirm={() => void remove()}
        onCancel={() => setDeleting(null)}
      >
        {deleting?.status === 'published'
          ? 'Yalnızca paneldeki kayıt silinir; Instagram’daki paylaşım yerinde kalır.'
          : 'Bu paylaşım panelden kalıcı olarak silinir.'}
      </ConfirmDialog>
    </>
  );
}
