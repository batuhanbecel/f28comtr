'use client';

import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';

import Image from '@/components/Image';
import { assetUrl } from '@/lib/admin/image';
import { formatIstanbul } from '@/lib/admin/schedule.shared';
import {
  CAPTION_MAX,
  HASHTAG_MAX,
  KIND_LABELS,
  MENTION_MAX,
  SOCIAL_STATUS_LABELS,
  countHashtags,
  countMentions,
  accountLabel,
  feedRatio,
  instagramImageUrl,
  isEditableStatus,
  isImage,
  isVideo,
  mediaLimits,
  socialProblems,
  validateSocialRunAt,
  type SocialInput,
  type SocialAccountRow,
  type SocialKind,
  type SocialRow,
} from '@/lib/admin/social.shared';
import type { AdminImage } from '@/lib/admin/types';

import { Button, ButtonLink } from '../../_ui/Button';
import { ConfirmDialog } from '../../_ui/ConfirmDialog';
import { DateTimeField } from '../../_ui/DateTimeField';
import { SelectField, TextArea, TextField } from '../../_ui/Field';
import { ImageGrid } from '../../_ui/ImageGrid';
import { PageHeader } from '../../_ui/PageHeader';
import { TagInput } from '../../_ui/TagInput';
import { useToast } from '../../_ui/Toast';
import { useAdminUser } from '../../_ui/useAdminUser';
import { SocialMediaField } from './SocialMediaField';
import {
  deleteSocialAction,
  markPublishedAction,
  publishNowAction,
  saveSocialAction,
  scheduleSocialAction,
  unscheduleSocialAction,
} from './actions';

const PREVIEW_SIZES = '320px';

type EditorAccount = Pick<SocialAccountRow, 'id' | 'userId' | 'username'>;

function toInput(row: SocialRow): SocialInput {
  return {
    accountId: row.accountId,
    kind: row.kind,
    media: row.media,
    caption: row.caption,
    userTags: row.userTags,
    cover: row.cover,
    coverSecond: row.coverSecond,
    shareToFeed: row.shareToFeed,
    linkSticker: row.linkSticker,
    linkUrl: row.linkUrl,
  };
}

function objectPosition(img: AdminImage): string | undefined {
  return img.hotspot ? `${Math.round(img.hotspot.x * 100)}% ${Math.round(img.hotspot.y * 100)}%` : undefined;
}

/** Phone-shaped preview: 9:16 for stories and reels, the clamped feed ratio otherwise. */
function Preview({ form }: { form: SocialInput }) {
  const first = form.media[0];
  const tall = form.kind === 'story' || form.kind === 'reel';
  const ratio = tall ? 9 / 16 : first ? feedRatio(first) : 4 / 5;
  const src = first && isImage(first) ? assetUrl(first.asset._ref) : null;
  return (
    <figure className="soc-preview">
      <div className={`soc-preview__frame ${tall ? 'is-story' : ''}`} style={{ aspectRatio: String(ratio) }}>
        {first && isVideo(first) ? (
          <video src={first.url} className="soc-preview__video" controls muted playsInline preload="metadata" aria-label={first.filename} />
        ) : src && first && isImage(first) ? (
          <Image src={src} alt={first.alt ?? ''} fill sizes={PREVIEW_SIZES} className="a-cover" style={{ objectPosition: objectPosition(first) }} />
        ) : (
          <span className="soc-preview__empty">{form.kind === 'reel' ? 'Video yok' : 'Görsel yok'}</span>
        )}
        {form.kind === 'story' && form.linkSticker ? <span className="soc-preview__sticker">Link sticker · elle eklenecek</span> : null}
        {form.kind === 'carousel' && form.media.length > 1 ? (
          <span className="soc-preview__count a-mono">1/{form.media.length}</span>
        ) : null}
      </div>
      <figcaption className="a-muted">
        {form.kind === 'reel'
          ? 'Reel videosu olduğu gibi gönderilir; 9:16 önerilir.'
          : form.kind === 'story'
            ? 'Story görseli 1080×1920 kırpılır; video olduğu gibi gönderilir.'
            : 'Instagram oranı 4:5 ile 1,91:1 arasında tutulur.'}
        {form.kind === 'carousel' ? ' Tüm kareler ilk öğenin oranına kırpılır.' : ''}
      </figcaption>
    </figure>
  );
}

export function SocialEditor({
  row,
  accounts,
  videoStorage,
}: {
  row: SocialRow;
  accounts: EditorAccount[];
  videoStorage: boolean;
}) {
  const router = useRouter();
  const toast = useToast();
  const user = useAdminUser();
  const canPublish = user.can('social.publish');
  const editable = isEditableStatus(row.status) && (row.status === 'draft' || canPublish) && user.can('social.edit');

  const [form, setForm] = useState<SocialInput>(() => toInput(row));
  const [saved, setSaved] = useState<SocialInput>(() => toInput(row));
  const [runAt, setRunAt] = useState(row.runAt ?? '');
  const [timeError, setTimeError] = useState<string | undefined>();
  const [permalink, setPermalink] = useState('');
  const [coverSecondText, setCoverSecondText] = useState(row.coverSecond != null ? String(row.coverSecond) : '');
  const [busy, setBusy] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<'delete' | 'publish' | null>(null);

  const dirty = useMemo(() => JSON.stringify(form) !== JSON.stringify(saved), [form, saved]);
  const problems = useMemo(() => socialProblems(form), [form]);
  const hashtags = countHashtags(form.caption);
  const mentions = countMentions(form.caption);

  const set = <K extends keyof SocialInput>(key: K, value: SocialInput[K]) => setForm((f) => ({ ...f, [key]: value }));
  const setKind = (kind: SocialKind) =>
    setForm((f) => {
      const limits = mediaLimits(kind);
      return {
        ...f,
        kind,
        media: f.media.filter((m) => (isVideo(m) ? limits.videos : limits.images)).slice(0, limits.max),
        caption: kind === 'story' ? '' : f.caption,
        cover: kind === 'reel' ? f.cover : null,
        coverSecond: kind === 'reel' ? f.coverSecond : null,
        linkSticker: kind === 'story' ? f.linkSticker : false,
        linkUrl: kind === 'story' ? f.linkUrl : '',
      };
    });
  const account = accounts.find((a) => a.id === form.accountId);
  const hasVideo = form.media.some(isVideo);

  /** Save if needed; false when saving failed. */
  const save = async (quiet = false): Promise<boolean> => {
    if (!dirty) return true;
    setBusy('save');
    const res = await saveSocialAction(row.id, form);
    setBusy(null);
    if (!res.ok) {
      toast.error(res.error);
      return false;
    }
    setSaved(form);
    if (!quiet) toast.success(res.data.status !== row.status ? `Kaydedildi · ${SOCIAL_STATUS_LABELS[res.data.status]}` : 'Kaydedildi');
    if (res.data.status !== row.status) router.refresh();
    return true;
  };

  const schedule = async () => {
    const problem = validateSocialRunAt(runAt, new Date());
    if (problem) {
      setTimeError(problem);
      return;
    }
    if (problems.length) {
      toast.error(problems[0]);
      return;
    }
    if (!(await save(true))) return;
    setBusy('schedule');
    const res = await scheduleSocialAction(row.id, runAt);
    setBusy(null);
    if (!res.ok) {
      setTimeError(res.error);
      return;
    }
    toast.success(form.linkSticker ? 'Planlandı · zamanı gelince hatırlatılacak' : 'Planlandı');
    router.refresh();
  };

  const unschedule = async () => {
    setBusy('unschedule');
    const res = await unscheduleSocialAction(row.id);
    setBusy(null);
    if (res.ok) toast.success('Taslağa alındı');
    else toast.error(res.error);
    router.refresh();
  };

  const publishNow = async () => {
    setConfirm(null);
    if (!(await save(true))) return;
    setBusy('publish');
    const res = await publishNowAction(row.id);
    setBusy(null);
    if (res.ok) {
      toast.success(
        res.data.outcome === 'pending'
          ? 'Instagram medyayı işliyor; hazır olunca bir sonraki kontrolde yayınlanır.'
          : 'Instagram’da paylaşıldı',
      );
    } else {
      toast.error(res.error);
    }
    router.refresh();
  };

  const markPublished = async () => {
    setBusy('mark');
    const res = await markPublishedAction(row.id, permalink);
    setBusy(null);
    if (res.ok) toast.success('Paylaşıldı olarak işaretlendi');
    else toast.error(res.error);
    router.refresh();
  };

  const remove = async () => {
    setBusy('delete');
    const res = await deleteSocialAction(row.id);
    setBusy(null);
    setConfirm(null);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    toast.success('Paylaşım silindi');
    router.push('/admin/social');
    router.refresh();
  };

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(form.linkUrl);
      toast.success('Bağlantı kopyalandı');
    } catch {
      toast.error('Kopyalanamadı; bağlantıyı elle seçin.');
    }
  };

  const storyItem = form.media[0];
  const storyDownload = storyItem
    ? isVideo(storyItem)
      ? { href: storyItem.url, label: 'Videoyu indir' }
      : (() => {
          const url = instagramImageUrl(storyItem, 'story');
          return url ? { href: `${url}&dl=story.jpg`, label: 'Görseli indir (1080×1920)' } : null;
        })()
    : null;
  const canDelete = row.status !== 'publishing' && (row.status === 'draft' ? user.can('social.edit') : canPublish);
  const showManual = row.status === 'manual' || (row.linkSticker && row.status === 'scheduled');

  return (
    <div className="a-page">
      <PageHeader
        index="14"
        title={`${KIND_LABELS[row.kind]} · ${SOCIAL_STATUS_LABELS[row.status]}`}
        intro={
          row.status === 'published' && row.publishedAt
            ? `Yayınlandı: ${formatIstanbul(row.publishedAt)}`
            : row.runAt && (row.status === 'scheduled' || row.status === 'manual')
              ? `Planlı zaman: ${formatIstanbul(row.runAt)}`
              : 'Taslak kaydedilir; planlayınca ya da “Şimdi paylaş” deyince Instagram’a gider.'
        }
        actions={
          <>
            <ButtonLink href="/admin/social" variant="ghost">
              Listeye dön
            </ButtonLink>
            {row.permalink ? (
              <ButtonLink href={row.permalink} variant="secondary" external>
                Instagram’da gör
              </ButtonLink>
            ) : null}
          </>
        }
      />

      {row.status === 'failed' && row.error ? (
        <p className="soc-alert soc-alert--error" role="alert">
          {row.maybePublished ? row.error : `Paylaşılamadı: ${row.error}`}
        </p>
      ) : null}
      {row.status === 'failed' && row.maybePublished && canPublish ? (
        <div className="soc-row">
          <Button variant="secondary" onClick={() => void markPublished()} disabled={busy !== null}>
            {busy === 'mark' ? 'İşaretleniyor…' : 'Gitmiş, paylaşıldı olarak işaretle'}
          </Button>
        </div>
      ) : null}
      {row.status === 'publishing' ? (
        <p className="soc-alert" role="status">
          Instagram medyayı işliyor (videolarda birkaç dakika sürebilir). Bir sonraki kontrolde yayınlanır; sayfayı birazdan
          yenileyin.
        </p>
      ) : null}
      {!accounts.length && row.status !== 'published' ? (
        <p className="soc-alert" role="note">
          Bağlı Instagram hesabı yok. Hazırlayabilirsiniz; paylaşmak için yöneticiden Instagram → Hesaplar sayfasından hesap
          bağlamasını isteyin.
        </p>
      ) : null}
      {hasVideo && !videoStorage && row.status !== 'published' ? (
        <p className="soc-alert soc-alert--error" role="note">
          Video deposu (Vercel Blob) bağlı değil; video yüklenemez ve paylaşılamaz.
        </p>
      ) : null}

      <div className="soc-layout">
        <div className="soc-main">
          {showManual ? (
            <section className="a-esection soc-manual" aria-labelledby="soc-manual-title">
              <h2 id="soc-manual-title" className="a-esection__title">
                Telefondan paylaşın
              </h2>
              <p className="a-muted">
                Instagram API story’ye link sticker ekleyemiyor. Dosyayı indirip {account ? accountLabel(account) : 'hesaptan'}{' '}
                Instagram uygulamasında story olarak paylaşın, link sticker’ı ekleyin, sonra burada işaretleyin.
              </p>
              <div className="soc-manual__actions">
                {storyDownload ? (
                  <a className="a-btn a-btn--secondary" href={storyDownload.href} download target="_blank" rel="noreferrer">
                    {storyDownload.label}
                  </a>
                ) : null}
                {form.linkUrl ? (
                  <Button variant="secondary" onClick={() => void copyLink()}>
                    Bağlantıyı kopyala
                  </Button>
                ) : null}
              </div>
              {form.linkUrl ? <p className="soc-link a-mono">{form.linkUrl}</p> : null}
              {canPublish ? (
                <>
                  <TextField
                    label="Story bağlantısı (isteğe bağlı)"
                    hint="Paylaştıktan sonra story’nin instagram.com adresini yapıştırabilirsiniz."
                    value={permalink}
                    onChange={setPermalink}
                    type="url"
                    placeholder="https://www.instagram.com/stories/…"
                  />
                  <div className="soc-row">
                    <Button variant="primary" onClick={() => void markPublished()} disabled={busy !== null}>
                      {busy === 'mark' ? 'İşaretleniyor…' : 'Paylaşıldı olarak işaretle'}
                    </Button>
                  </div>
                </>
              ) : null}
            </section>
          ) : null}

          <section className="a-esection" aria-labelledby="soc-content-title">
            <h2 id="soc-content-title" className="a-esection__title">
              İçerik
            </h2>
            <fieldset className="soc-fieldset" disabled={!editable}>
              <div className="a-esection__body">
                <SelectField<string>
                  label="Hesap"
                  value={form.accountId}
                  onChange={(v) => set('accountId', v)}
                  options={[
                    ...(form.accountId && !account ? [{ value: form.accountId, label: 'Kaldırılmış hesap' }] : []),
                    ...(!form.accountId ? [{ value: '', label: accounts.length ? 'Hesap seçin' : 'Bağlı hesap yok' }] : []),
                    ...accounts.map((a) => ({ value: a.id, label: accountLabel(a) })),
                  ]}
                  disabled={!editable}
                />
                <SelectField<SocialKind>
                  label="Tür"
                  layout="segmented"
                  value={form.kind}
                  onChange={setKind}
                  options={[
                    { value: 'image', label: KIND_LABELS.image },
                    { value: 'reel', label: KIND_LABELS.reel },
                    { value: 'carousel', label: KIND_LABELS.carousel },
                    { value: 'story', label: KIND_LABELS.story },
                  ]}
                  disabled={!editable}
                />
                <SocialMediaField kind={form.kind} value={form.media} onChange={(media) => set('media', media)} disabled={!editable} />
                {form.kind === 'reel' ? (
                  <>
                    <ImageGrid
                      label="Kapak görseli (isteğe bağlı)"
                      hint="Boş bırakılırsa videodan bir kare kullanılır. 9:16 kırpılır."
                      value={form.cover ? [form.cover] : []}
                      onChange={(images) => set('cover', images[0] ?? null)}
                      max={1}
                    />
                    {!form.cover ? (
                      <TextField
                        label="Kapak karesi (saniye, isteğe bağlı)"
                        hint="Videonun kaçıncı saniyesi kapak olsun? Boşsa Instagram seçer."
                        value={coverSecondText}
                        onChange={(v) => {
                          setCoverSecondText(v);
                          const n = Number(v.replace(',', '.'));
                          set('coverSecond', v.trim() && Number.isFinite(n) && n >= 0 ? n : null);
                        }}
                        placeholder="ör. 2.5"
                      />
                    ) : null}
                    <label className="soc-toggle">
                      <input
                        type="checkbox"
                        checked={form.shareToFeed}
                        onChange={(e) => set('shareToFeed', e.target.checked)}
                        disabled={!editable}
                      />
                      <span>
                        Ana akışta da göster
                        <span className="a-hint">Kapalıysa reel yalnızca Reels sekmesinde görünür.</span>
                      </span>
                    </label>
                  </>
                ) : null}
                {form.kind !== 'story' ? (
                  <TextArea
                    label="Açıklama"
                    value={form.caption}
                    onChange={(v) => set('caption', v)}
                    rows={7}
                    maxLength={CAPTION_MAX}
                    hint={
                      <span className={hashtags > HASHTAG_MAX || mentions > MENTION_MAX ? 'soc-over' : undefined}>
                        {hashtags}/{HASHTAG_MAX} hashtag · {mentions}/{MENTION_MAX} @ etiketi
                      </span>
                    }
                  />
                ) : null}
                <TagInput
                  label={form.kind === 'story' ? 'Bahsedilen hesaplar' : 'Etiketlenen hesaplar'}
                  hint={
                    form.kind === 'story'
                      ? 'Story’de sticker olmadan bahsedilir (kullanıcı adı, @ olmadan).'
                      : form.kind === 'reel'
                        ? 'Reel’de etiketlenir (kullanıcı adı, @ olmadan).'
                        : form.kind === 'carousel'
                          ? 'İlk görselde etiketlenir; videolarda etiket yok (kullanıcı adı, @ olmadan).'
                          : 'Görselin üzerinde etiketlenir (kullanıcı adı, @ olmadan).'
                  }
                  value={form.userTags}
                  onChange={(v) => set('userTags', v)}
                  max={20}
                />
                {form.kind === 'story' ? (
                  <>
                    <label className="soc-toggle">
                      <input
                        type="checkbox"
                        checked={form.linkSticker}
                        onChange={(e) => set('linkSticker', e.target.checked)}
                        disabled={!editable}
                      />
                      <span>
                        Link sticker gerekli
                        <span className="a-hint">
                          API sticker ekleyemez: zamanı gelince bu story otomatik paylaşılmaz, size hatırlatılır ve telefondan
                          paylaşırsınız.
                        </span>
                      </span>
                    </label>
                    {form.linkSticker ? (
                      <TextField
                        label="Link sticker bağlantısı"
                        type="url"
                        value={form.linkUrl}
                        onChange={(v) => set('linkUrl', v)}
                        placeholder="https://f28.com.tr/…"
                        required
                      />
                    ) : null}
                  </>
                ) : null}
              </div>
            </fieldset>
            {editable ? (
              <div className="soc-row">
                <Button variant="secondary" onClick={() => void save()} disabled={!dirty || busy !== null}>
                  {busy === 'save' ? 'Kaydediliyor…' : dirty ? 'Kaydet' : 'Kaydedildi'}
                </Button>
              </div>
            ) : null}
          </section>

          {canPublish && editable && row.status !== 'manual' ? (
            <section className="a-esection" aria-labelledby="soc-publish-title">
              <h2 id="soc-publish-title" className="a-esection__title">
                Yayın
              </h2>
              <div className="a-esection__body soc-publish">
                <DateTimeField
                  label="Paylaşım zamanı"
                  value={runAt}
                  onChange={(v) => {
                    setRunAt(v);
                    setTimeError(undefined);
                  }}
                  error={timeError}
                />
                <div className="soc-row">
                  <Button variant="primary" onClick={() => void schedule()} disabled={busy !== null || problems.length > 0}>
                    {busy === 'schedule' ? 'Planlanıyor…' : row.status === 'scheduled' ? 'Zamanı güncelle' : 'Planla'}
                  </Button>
                  {!form.linkSticker ? (
                    <Button
                      variant="secondary"
                      onClick={() => setConfirm('publish')}
                      disabled={busy !== null || problems.length > 0 || !account || (hasVideo && !videoStorage)}
                    >
                      {busy === 'publish' ? 'Paylaşılıyor…' : row.status === 'failed' ? 'Tekrar dene' : 'Şimdi paylaş'}
                    </Button>
                  ) : null}
                  {row.status === 'scheduled' ? (
                    <Button variant="ghost" onClick={() => void unschedule()} disabled={busy !== null}>
                      Planı kaldır
                    </Button>
                  ) : null}
                </div>
              </div>
            </section>
          ) : null}

          {row.status === 'manual' && canPublish ? (
            <div className="soc-row">
              <Button variant="ghost" onClick={() => void unschedule()} disabled={busy !== null}>
                Taslağa geri al
              </Button>
            </div>
          ) : null}

          {canDelete ? (
            <div className="soc-row soc-danger">
              <Button variant="danger" onClick={() => setConfirm('delete')} disabled={busy !== null}>
                Sil
              </Button>
            </div>
          ) : null}
        </div>

        <aside className="soc-aside" aria-label="Önizleme ve kontrol">
          <Preview form={form} />
          {problems.length && row.status !== 'published' ? (
            <ul className="a-checklist soc-problems" aria-label="Planlamadan önce">
              {problems.map((p) => (
                <li key={p}>• {p}</li>
              ))}
            </ul>
          ) : null}
        </aside>
      </div>

      <ConfirmDialog
        open={confirm === 'publish'}
        title="Şimdi Instagram’da paylaşılsın mı?"
        confirmLabel="Paylaş"
        tone="primary"
        busy={busy === 'publish'}
        onConfirm={() => void publishNow()}
        onCancel={() => setConfirm(null)}
      >
        Paylaşım hemen {account ? accountLabel(account) : 'seçili hesapta'} yayınlanır. Instagram’dan silmek için uygulamayı
        kullanmanız gerekir.
      </ConfirmDialog>
      <ConfirmDialog
        open={confirm === 'delete'}
        title="Paylaşım silinsin mi?"
        confirmLabel="Sil"
        busy={busy === 'delete'}
        onConfirm={() => void remove()}
        onCancel={() => setConfirm(null)}
      >
        {row.status === 'published'
          ? 'Yalnızca paneldeki kayıt silinir; Instagram’daki paylaşım yerinde kalır.'
          : 'Bu paylaşım panelden kalıcı olarak silinir.'}
      </ConfirmDialog>
    </div>
  );
}
