'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useId, useMemo, useRef, useState, useTransition, type FormEvent } from 'react';

import {
  expiryOptionLabel,
  formatBytes,
  isForever,
  TRANSFER_EXPIRY_OPTIONS,
  TRANSFER_PASSWORD_MAX,
  TRANSFER_TITLE_MAX,
  type TransferChange,
  type TransferSummary,
} from '@/lib/transfer/shared';

import { deleteTransferAction, updateTransferAction } from './actions';
import { FileName } from './FileName';
import { PreviewGallery, PreviewStrip } from './Preview';
import { Select } from './Select';

const ZONE = 'Europe/Istanbul';
const day = (iso: string) => new Date(iso).toLocaleDateString('tr-TR', { timeZone: ZONE, day: 'numeric', month: 'long', year: 'numeric' });
const month = (iso: string) => new Date(iso).toLocaleDateString('tr-TR', { timeZone: ZONE, month: 'long', year: 'numeric' });
/** For search: "findik" finds "FINDIK" and "Fındık", since file names are often typed without Turkish letters. */
const fold = (v: string) =>
  v
    .toLocaleLowerCase('tr-TR')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/ı/g, 'i');

type Sort = 'date' | 'name' | 'size';

/** "Transferler": a sheet at the right with every sent transfer and, one level down, its details. */
export function TransfersPanel({
  transfers,
  showSender,
  usage,
}: {
  transfers: TransferSummary[] | null;
  showSender: boolean;
  usage: { used: number; limit: number | null } | null;
}) {
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState('');
  const button = useRef<HTMLButtonElement>(null);
  const sheet = useRef<HTMLElement>(null);
  const id = useId();
  const current = transfers?.find((t) => t.id === selected);

  useEffect(() => {
    if (!open) return;
    const escape = (e: KeyboardEvent) => {
      // The preview or an open drop-down on top handles its own Escape.
      if (e.key !== 'Escape' || document.querySelector('dialog[open], .tx-select__list[data-open]')) return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, [open]);

  // Each level replaces the last: start at its top, with focus on its way back.
  useEffect(() => {
    if (!open) return;
    sheet.current?.scrollTo(0, 0);
    sheet.current?.querySelector<HTMLElement>('.tx-close')?.focus();
  }, [open, selected]);

  const close = () => {
    setOpen(false);
    button.current?.focus();
  };

  return (
    <div className="tx-menu">
      <button
        ref={button}
        type="button"
        className="tx-chip tx-chip--button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => {
          setSelected('');
          setOpen(!open);
        }}
      >
        Transferler
      </button>
      <section ref={sheet} id={id} className="tx-sheet" aria-label="Gönderilen transferler" data-open={open || undefined} inert={!open}>
        <div className="tx-sheet__bar">
          <button type="button" className="tx-close" onClick={current ? () => setSelected('') : close}>
            {current ? (
              <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                <path d="M12 4 6 10l6 6" />
              </svg>
            ) : (
              <span className="tx-x" aria-hidden="true" />
            )}
            {current ? 'Transferlere dön' : 'Kapat'}
          </button>
        </div>
        {!transfers ? (
          <p className="contact-form-error">Liste yüklenemedi. Sayfayı yenileyin.</p>
        ) : current ? (
          <Detail key={current.id} transfer={current} showSender={showSender} onGone={() => setSelected('')} />
        ) : (
          <List transfers={transfers} showSender={showSender} usage={usage} onOpen={setSelected} />
        )}
      </section>
    </div>
  );
}

function List({
  transfers,
  showSender,
  usage,
  onOpen,
}: {
  transfers: TransferSummary[];
  showSender: boolean;
  usage: { used: number; limit: number | null } | null;
  onOpen: (id: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<Sort>('date');
  const field = useRef<HTMLInputElement>(null);

  const groups = useMemo(() => {
    const q = fold(query.trim());
    const found = transfers.filter((t) => !q || [t.title, t.createdBy, ...t.recipients, ...t.files.map((f) => f.name)].some((v) => fold(v).includes(q)));
    if (sort === 'name') found.sort((a, b) => a.title.localeCompare(b.title, 'tr'));
    if (sort === 'size') found.sort((a, b) => b.totalSize - a.totalSize);
    const out: { label: string; items: TransferSummary[] }[] = [];
    for (const t of found) {
      const label = sort === 'date' ? month(t.createdAt) : '';
      const last = out.at(-1);
      if (last?.label === label) last.items.push(t);
      else out.push({ label, items: [t] });
    }
    return out;
  }, [transfers, query, sort]);

  return (
    <>
      <p className="tx-kicker">f/2.8 Production</p>
      <h2 className="heading-lg">Transferler</h2>
      {usage ? (
        <p className="tx-hint">
          {usage.limit ? `Google Drive: ${formatBytes(usage.used)} / ${formatBytes(usage.limit)} kullanıldı` : `Google Drive: ${formatBytes(usage.used)} kullanıldı`}
        </p>
      ) : null}
      <div className="tx-search">
        <div className="tx-search__field">
          <input
            ref={field}
            type="search"
            value={query}
            placeholder="Başlık, dosya adı ya da e-posta ile ara"
            aria-label="Transferlerde ara"
            onChange={(e) => setQuery(e.target.value)}
          />
          {query ? (
            <button
              type="button"
              className="tx-x"
              aria-label="Aramayı temizle"
              onClick={() => {
                setQuery('');
                field.current?.focus();
              }}
            />
          ) : null}
        </div>
        <Select<Sort>
          label="Sıralama"
          value={sort}
          onChange={setSort}
          options={[
            { value: 'date', label: 'Tarih' },
            { value: 'name', label: 'İsim' },
            { value: 'size', label: 'Boyut' },
          ]}
        />
      </div>
      {groups.length === 0 ? <p className="tx-text">{query ? 'Aramayla eşleşen transfer yok.' : 'Henüz transfer yok. Gönderdikleriniz burada listelenir.'}</p> : null}
      {groups.map((g) => (
        <div key={g.label}>
          {g.label ? <h3 className="tx-month">{g.label}</h3> : null}
          <ul className="tx-rows">
            {g.items.map((t) => (
              <li key={t.id}>
                <button type="button" onClick={() => onOpen(t.id)}>
                  <span className="tx-rows__title">{t.title}</span>
                  <span className="tx-rows__meta">
                    {day(t.createdAt)}, {t.files.length} dosya, {formatBytes(t.totalSize)}
                    {showSender ? `, ${t.createdBy}` : ''}
                  </span>
                  <span className="tx-rows__meta">
                    {t.downloads > 0 ? `${t.downloads} indirme` : 'Henüz indirilmedi'},{' '}
                    {t.expired ? (
                      <span className="tx-warn">süresi doldu, yeniden açılabilir</span>
                    ) : isForever(t.expiresAt) ? (
                      'süresiz'
                    ) : (
                      `son gün ${day(t.expiresAt)}`
                    )}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </>
  );
}

function Detail({ transfer: t, showSender, onGone }: { transfer: TransferSummary; showSender: boolean; onGone: () => void }) {
  const router = useRouter();
  const [busy, startBusy] = useTransition();
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<'title' | 'password' | ''>('');
  const [confirming, setConfirming] = useState(false);
  const [preview, setPreview] = useState<{ start: string | null } | null>(null);
  const token = t.link && !t.expired ? (t.link.split('/').pop() ?? '') : '';
  const base = `/api/transfer/${token}`;

  const change = (value: TransferChange, done: string) =>
    startBusy(async () => {
      const res = await updateTransferAction(t.id, value);
      setError(res.ok ? '' : res.error);
      setStatus(res.ok ? done : '');
      if (!res.ok) return;
      setEditing('');
      router.refresh();
    });

  const submit = (name: 'title' | 'password') => (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const value = String(new FormData(e.currentTarget).get(name) ?? '');
    if (name === 'password' && !value) return setError('Yeni şifreyi yazın.');
    change({ [name]: value }, name === 'title' ? 'Başlık değişti.' : 'Şifre değişti.');
  };

  const remove = () =>
    startBusy(async () => {
      const res = await deleteTransferAction(t.id);
      if (!res.ok) return setError(res.error);
      onGone();
      router.refresh();
    });

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(t.link ?? '');
      setStatus('Bağlantı kopyalandı.');
      setError('');
    } catch {
      setError('Bağlantı kopyalanamadı. Kutudan seçip kopyalayın.');
    }
  };

  return (
    <div className="tx-detail" aria-busy={busy}>
      {editing === 'title' ? (
        <form className="tx-edit" onSubmit={submit('title')}>
          <input className="contact-input" name="title" defaultValue={t.title} maxLength={TRANSFER_TITLE_MAX} aria-label="Başlık" autoFocus />
          <button type="submit" className="tx-textbtn" disabled={busy}>
            Kaydet
          </button>
          <button type="button" className="tx-textbtn" onClick={() => setEditing('')}>
            Vazgeç
          </button>
        </form>
      ) : (
        <div className="tx-detail__head">
          <h2 className="heading-lg tx-title">{t.title}</h2>
          <button type="button" className="tx-textbtn" onClick={() => setEditing('title')}>
            Yeniden adlandır
          </button>
        </div>
      )}
      <p className="tx-hint">
        {t.files.length} dosya, {formatBytes(t.totalSize)}, {day(t.createdAt)}
        {showSender ? `, ${t.createdBy}` : ''}
      </p>

      {t.expired ? (
        <p className="tx-text tx-warn">Süresi doldu, bağlantı kapalı. Yeni bir süre seçerseniz aynı bağlantı yeniden açılır.</p>
      ) : t.link ? (
        <div className="tx-copy">
          <input readOnly value={t.link} aria-label="Transfer bağlantısı" onFocus={(e) => e.target.select()} />
          <button type="button" onClick={copy}>
            Kopyala
          </button>
        </div>
      ) : (
        <p className="tx-hint">Bağlantı artık gösterilemiyor, ama gönderdiğiniz bağlantı çalışmaya devam ediyor.</p>
      )}
      {token && t.link ? (
        <a className="tx-textbtn" href={t.link} target="_blank" rel="noopener">
          Alıcının gördüğü sayfayı aç
        </a>
      ) : null}
      <p className="contact-form-error tx-error" role="alert">
        {error}
      </p>
      <p className="tx-hint" role="status">
        {busy ? 'Kaydediliyor' : status}
      </p>

      <div className="tx-boxes">
        <div className="tx-boxes__col">
          <section className="tx-box">
            <h3>Geçerlilik tarihi</h3>
            <p className="tx-box__value">{isForever(t.expiresAt) ? 'Süresiz' : day(t.expiresAt)}</p>
            <Select<number>
              label="Yeni süre"
              value={null}
              placeholder={t.expired ? 'Yeniden aç' : 'Süreyi değiştir'}
              disabled={busy}
              onChange={(days) => change({ days }, t.expired ? 'Transfer yeniden açıldı.' : 'Süre değişti.')}
              options={TRANSFER_EXPIRY_OPTIONS.map((d) => ({ value: d, label: d === 0 ? expiryOptionLabel(d) : `Bugünden ${expiryOptionLabel(d)}` }))}
            />
          </section>
          <section className="tx-box">
            <h3>Şifre</h3>
            <p className="tx-box__value">{t.hasPassword ? 'Şifreli' : 'Şifre yok'}</p>
            {editing === 'password' ? (
              <form className="tx-edit" onSubmit={submit('password')}>
                {/* Shown as text, as in the send form: the sender passes it on. */}
                <input className="contact-input" name="password" autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={TRANSFER_PASSWORD_MAX} aria-label="Yeni şifre" autoFocus />
                <button type="submit" className="tx-textbtn" disabled={busy}>
                  Kaydet
                </button>
                <button type="button" className="tx-textbtn" onClick={() => setEditing('')}>
                  Vazgeç
                </button>
              </form>
            ) : (
              <div className="tx-actions">
                <button type="button" className="tx-textbtn" onClick={() => setEditing('password')}>
                  {t.hasPassword ? 'Değiştir' : 'Şifre ekle'}
                </button>
                {t.hasPassword ? (
                  <button type="button" className="tx-textbtn" disabled={busy} onClick={() => change({ password: '' }, 'Şifre kaldırıldı.')}>
                    Kaldır
                  </button>
                ) : null}
              </div>
            )}
          </section>
          {t.recipients.length > 0 ? (
            <section className="tx-box">
              <h3>Gönderilen kişiler</h3>
              <p className="tx-box__list">{t.recipients.join(', ')}</p>
            </section>
          ) : null}
          {t.message ? (
            <section className="tx-box">
              <h3>Mesaj</h3>
              <p className="tx-box__list">{t.message}</p>
            </section>
          ) : null}
        </div>
        <div className="tx-boxes__col">
          <section className="tx-box tx-box--two">
            <div>
              <h3>İndirme</h3>
              <p className="tx-box__value">{t.downloads}</p>
            </div>
            <div>
              <h3>Önizleme</h3>
              <p className="tx-box__value">{t.previews}</p>
            </div>
          </section>
          {token ? (
            <section className="tx-box">
              <h3>Dosyalara bakış</h3>
              <PreviewStrip base={base} files={t.files} lang="tr" onOpen={() => setPreview({ start: null })} />
            </section>
          ) : null}
          <section className="tx-box">
            <h3>{t.files.length} dosya</h3>
            <ul className="tx-files">
              {t.files.map((f) => (
                <li key={f._key}>
                  <span className="tx-files__name">
                    {token ? (
                      <button type="button" aria-label={`${f.name} dosyasını önizle`} onClick={() => setPreview({ start: f._key })}>
                        <FileName name={f.name} />
                      </button>
                    ) : (
                      <FileName name={f.name} />
                    )}
                  </span>
                  <span className="tx-files__size">{formatBytes(f.size)}</span>
                  {token ? (
                    <a className="tx-get" href={`${base}/${f._key}`} rel="nofollow" aria-label={`${f.name} dosyasını indir`}>
                      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                        <path d="M8 2v8.5M4.5 7.5 8 11l3.5-3.5M2.5 14h11" />
                      </svg>
                    </a>
                  ) : null}
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
      <div className="tx-actions tx-delete">
        {confirming ? (
          <>
            <button type="button" className="tx-textbtn tx-textbtn--danger" disabled={busy} onClick={remove}>
              Evet, dosyaları da sil
            </button>
            <button type="button" className="tx-textbtn" onClick={() => setConfirming(false)}>
              Vazgeç
            </button>
          </>
        ) : (
          <button type="button" className="tx-textbtn" onClick={() => setConfirming(true)}>
            Transferi sil
          </button>
        )}
      </div>
      {preview && token ? (
        <PreviewGallery token={token} title={t.title} files={t.files} lang="tr" start={preview.start} onClose={() => setPreview(null)} />
      ) : null}
    </div>
  );
}
