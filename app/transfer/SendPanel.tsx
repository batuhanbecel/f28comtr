'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent } from 'react';

import { EditorialButton } from '@/components/EditorialButton';
import { fromDrop, fromFileList, mergeFiles, type PickedFile } from '@/lib/transfer/dropped';
import {
  expiryOptionLabel,
  formatBytes,
  isForever,
  parseRecipients,
  sanitizeTransferInput,
  TRANSFER_DEFAULT_DAYS,
  TRANSFER_EXPIRY_OPTIONS,
  TRANSFER_MESSAGE_MAX,
  TRANSFER_PASSWORD_MAX,
  TRANSFER_TITLE_MAX,
} from '@/lib/transfer/shared';
import { runPool, uploadFile } from '@/lib/transfer/upload';

import { checkUploadAction, createTransferAction, deleteTransferAction, finishTransferAction, startUploadAction } from './actions';
import { CopyLink } from './CopyLink';
import { FileName } from './FileName';
import { Select } from './Select';

const PARALLEL = 3;

/** A transfer in flight; kept so a retry continues instead of starting over. */
interface Job {
  id: string;
  link: string;
  keys: string[];
  files: PickedFile[];
  sent: number[];
  done: Set<number>;
  startedAt: number;
  startedWith: number;
}

type Phase =
  | { kind: 'form' }
  | { kind: 'sending'; link: string; failed?: string }
  | { kind: 'done'; link: string; expiresAt: string; mailFailed: string[]; mailed: number };

function unwrap<T>(res: { ok: true; data: T } | { ok: false; error: string }): T {
  if (!res.ok) throw new Error(res.error);
  return res.data;
}

const day = (iso: string) => new Date(iso).toLocaleDateString('tr-TR', { timeZone: 'Europe/Istanbul', day: 'numeric', month: 'long' });

function remaining(job: Job, sent: number, total: number): string {
  const seconds = (Date.now() - job.startedAt) / 1000;
  const moved = sent - job.startedWith;
  if (seconds < 4 || moved <= 0) return 'süre hesaplanıyor';
  const left = ((total - sent) * seconds) / moved;
  if (left < 60) return 'bir dakikadan az kaldı';
  const minutes = Math.ceil(left / 60);
  return minutes < 60 ? `yaklaşık ${minutes} dk kaldı` : `yaklaşık ${Math.floor(minutes / 60)} sa ${minutes % 60} dk kaldı`;
}

export function SendPanel() {
  const router = useRouter();
  const [mode, setMode] = useState<'link' | 'mail'>('link');
  const [options, setOptions] = useState(false);
  const [phase, setPhase] = useState<Phase>({ kind: 'form' });
  const [files, setFiles] = useState<PickedFile[]>([]);
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [recipients, setRecipients] = useState('');
  const [days, setDays] = useState<number>(TRANSFER_DEFAULT_DAYS);
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [starting, setStarting] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [progress, setProgress] = useState({ sent: 0, left: '' });

  const fileInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const job = useRef<Job | null>(null);
  const abort = useRef<AbortController | null>(null);

  const to = mode === 'mail' ? parseRecipients(recipients) : [];
  const total = files.reduce((n, f) => n + f.file.size, 0);
  const editing = phase.kind === 'form' && !starting;

  function add(picked: PickedFile[]) {
    const usable = picked.filter((f) => f.file.size > 0);
    const empty = picked.length - usable.length;
    setFiles((current) => mergeFiles(current, usable));
    setError(empty > 0 ? `${empty} boş dosya eklenmedi.` : '');
  }

  // Files can be dropped anywhere on the page, not only on the panel.
  useEffect(() => {
    const hasFiles = (e: DragEvent) => e.dataTransfer?.types.includes('Files') ?? false;
    const over = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      setDragging(editing);
    };
    const leave = (e: DragEvent) => {
      if (!e.relatedTarget) setDragging(false);
    };
    const drop = (e: DragEvent) => {
      if (!hasFiles(e) || !e.dataTransfer) return;
      // Even while sending: the browser would otherwise open the file and end the upload.
      e.preventDefault();
      setDragging(false);
      if (!editing) return;
      fromDrop(e.dataTransfer).then(add, () => setError('Bırakılan klasör okunamadı.'));
    };
    window.addEventListener('dragover', over);
    window.addEventListener('dragleave', leave);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragover', over);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('drop', drop);
    };
  }, [editing]);

  const sending = phase.kind === 'sending';
  useEffect(() => {
    if (!sending) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [sending]);

  // The panel's content is replaced: move focus so keyboards and screen readers follow.
  useEffect(() => {
    if (phase.kind !== 'form') heading.current?.focus();
  }, [phase.kind]);

  async function run(current: Job) {
    const controller = new AbortController();
    abort.current = controller;
    const { signal } = controller;
    const all = current.files.reduce((n, f) => n + f.file.size, 0);
    const show = () => {
      const sent = current.sent.reduce((n, s) => n + s, 0);
      setProgress({ sent, left: sent >= all ? 'tamamlanıyor' : remaining(current, sent, all) });
    };
    current.startedAt = Date.now();
    current.startedWith = current.sent.reduce((n, s, i) => n + (current.done.has(i) ? s : 0), 0);
    setPhase({ kind: 'sending', link: current.link });
    try {
      await runPool(current.files, PARALLEL, async ({ file }, i) => {
        if (current.done.has(i)) return;
        const key = current.keys[i];
        await uploadFile(
          file,
          {
            start: async () => unwrap(await startUploadAction(current.id, key)),
            check: async (uri) => unwrap(await checkUploadAction(current.id, key, uri)),
          },
          (sent) => {
            current.sent[i] = sent;
            show();
          },
          signal,
        );
        current.done.add(i);
      });
      const result = unwrap(await finishTransferAction(current.id));
      if (signal.aborted) return;
      job.current = null;
      setConfirming(false);
      setPhase({ kind: 'done', ...result, mailed: to.length - result.mailFailed.length });
      router.refresh();
    } catch (err) {
      if (signal.aborted) return;
      // Stop the other files too; a retry picks up the ones that are missing.
      controller.abort();
      setPhase({ kind: 'sending', link: current.link, failed: err instanceof Error && !err.message.startsWith('upload ') ? err.message : 'İnternet bağlantısı kesildi.' });
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    const raw = {
      title,
      message,
      days,
      password,
      recipients: to,
      files: files.map(({ file, name }) => ({ name, size: file.size, mime: file.type })),
    };
    if (mode === 'mail' && to.length === 0) {
      setError('Alıcı e-postasını yazın ya da seçeneklerden “Bağlantı oluştur”u seçin.');
      return;
    }
    const checked = sanitizeTransferInput(raw);
    if (typeof checked === 'string') {
      setError(checked);
      return;
    }
    setError('');
    setStarting(true);
    try {
      const { id, keys, link } = unwrap(await createTransferAction(raw));
      const next: Job = { id, link, keys, files, sent: files.map(() => 0), done: new Set(), startedAt: 0, startedWith: 0 };
      job.current = next;
      setProgress({ sent: 0, left: 'başlıyor' });
      void run(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Transfer başlatılamadı.');
    } finally {
      setStarting(false);
    }
  }

  function cancel() {
    const id = job.current?.id;
    abort.current?.abort();
    job.current = null;
    setConfirming(false);
    setPhase({ kind: 'form' });
    // Whatever stays behind is removed by the daily job.
    if (id) void deleteTransferAction(id).catch(() => undefined);
  }

  function reset() {
    setFiles([]);
    setTitle('');
    setMessage('');
    setRecipients('');
    setPassword('');
    setDays(TRANSFER_DEFAULT_DAYS);
    setPhase({ kind: 'form' });
  }

  if (phase.kind === 'sending') {
    const percent = total > 0 ? Math.min(100, Math.floor((progress.sent / total) * 100)) : 0;
    return (
      <div className="tx-body tx-body--state">
        <h1 ref={heading} tabIndex={-1} className="tx-kicker">
          {phase.failed ? 'Yükleme durdu' : 'Gönderiliyor'}
        </h1>
        <p className="tx-percent" aria-hidden="true">
          {percent}
          <span>%</span>
        </p>
        <div className="tx-track" role="progressbar" aria-label="Yükleme" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
          <span style={{ transform: `scaleX(${percent / 100})` }} />
        </div>
        {phase.failed ? (
          <>
            <p className="contact-form-error" role="alert">
              {phase.failed} Yüklenen dosyalar duruyor, kaldığınız yerden devam edebilirsiniz.
            </p>
            <EditorialButton variant="primary" className="tx-submit" onClick={() => job.current && void run(job.current)}>
              Devam et
            </EditorialButton>
          </>
        ) : (
          <div className="tx-text">
            {/* One line each, whatever the numbers: the card must not move while they change. */}
            <p className="tx-progress">
              <span>
                {formatBytes(progress.sent)} / {formatBytes(total)}
              </span>
              <span>{progress.left}</span>
            </p>
            <p>Bu sekmeyi kapatmayın.</p>
          </div>
        )}
        <div className="tx-early">
          <CopyLink link={phase.link} compact />
          <p className="tx-hint">
            {phase.failed ? 'Alıcı dosyaları yükleme bitince görebilir.' : 'Bağlantıyı şimdiden paylaşabilirsiniz. Dosyalar yükleme bitince açılır.'}
          </p>
        </div>
        <div className="tx-actions tx-end">
          {confirming ? (
            <>
              <button type="button" className="tx-textbtn tx-textbtn--danger" onClick={cancel}>
                Evet, iptal et
              </button>
              <button type="button" className="tx-textbtn" onClick={() => setConfirming(false)}>
                Vazgeç
              </button>
              <p className="tx-hint">Yüklenen dosyalar silinir, bağlantı çalışmaz.</p>
            </>
          ) : (
            <button type="button" className="tx-textbtn" onClick={() => setConfirming(true)}>
              Transferi iptal et
            </button>
          )}
        </div>
      </div>
    );
  }

  if (phase.kind === 'done') {
    return (
      <div className="tx-body tx-body--state">
        <h1 ref={heading} tabIndex={-1} className="heading-lg">
          Dosyalar hazır
        </h1>
        <div className="tx-text">
          <p className="tx-strong">
            <FileName name={title.trim() || (files[0]?.name ?? '')} />
          </p>
          <p>
            {files.length} dosya, {formatBytes(total)}.{' '}
            {isForever(phase.expiresAt) ? 'Bağlantı siz silene kadar açık.' : `Bağlantı ${day(phase.expiresAt)} gününe kadar açık.`}
          </p>
          {phase.mailed > 0 ? <p>{phase.mailed} alıcıya e-posta gönderildi.</p> : null}
        </div>
        {phase.mailFailed.length > 0 ? (
          <p className="contact-form-error" role="alert">
            Bu adreslere e-posta gitmedi, bağlantıyı elle iletin: {phase.mailFailed.join(', ')}
          </p>
        ) : null}
        <CopyLink link={phase.link} />
        <a className="tx-textbtn" href={phase.link} target="_blank" rel="noopener">
          Alıcının gördüğü sayfayı aç
        </a>
        <EditorialButton className="tx-submit tx-end" onClick={reset}>
          Yeni dosya gönder
        </EditorialButton>
      </div>
    );
  }

  const summary = `${mode === 'mail' ? 'E-posta' : 'Bağlantı'}, ${password ? 'şifreli' : 'şifresiz'}`;
  return (
    <form className="tx-card" onSubmit={submit} noValidate>
      <div className="tx-card__main">
        <div className="tx-scroll">
          <h1 className={files.length === 0 ? 'heading-lg tx-phone-title' : 'sr-only'}>Dosya gönder</h1>
          <input
            ref={fileInput}
            type="file"
            multiple
            hidden
            onChange={(e) => {
              add(fromFileList(e.target.files));
              e.target.value = '';
            }}
          />
          <input
            ref={folderInput}
            type="file"
            hidden
            {...{ webkitdirectory: '' }}
            onChange={(e) => {
              add(fromFileList(e.target.files));
              e.target.value = '';
            }}
          />
          <div className="tx-drop" data-dragging={dragging || undefined} data-empty={files.length === 0 || undefined}>
            <button type="button" onClick={() => fileInput.current?.click()}>
              <span className="tx-plus" aria-hidden="true" />
              {dragging ? 'Buraya bırakın' : 'Dosya ekle'}
            </button>
            <button type="button" onClick={() => folderInput.current?.click()}>
              <svg width="26" height="22" viewBox="0 0 26 22" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" aria-hidden="true">
                <path d="M2 19V3h7.5l2.5 3H24v13zM13 9.5v6M10 12.5h6" />
              </svg>
              {dragging ? 'Buraya bırakın' : 'Klasör ekle'}
            </button>
          </div>

          {files.length > 0 ? (
            <>
              <p className="tx-sum">
                {files.length} dosya, {formatBytes(total)}
              </p>
              <ul className="tx-files">
                {files.map((f, i) => (
                  <li key={`${f.name}-${f.file.size}-${f.file.lastModified}`}>
                    <FileName name={f.name} />
                    <span className="tx-files__size">{formatBytes(f.file.size)}</span>
                    <button type="button" className="tx-x" aria-label={`${f.name} dosyasını çıkar`} onClick={() => setFiles(files.filter((_, j) => j !== i))} />
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className="tx-hint">
              Başlamak için dosya ekleyin<span className="tx-mouse"> ya da sayfaya sürükleyip bırakın</span>.
            </p>
          )}

          {mode === 'mail' ? (
            <div className="contact-field">
              <label className="contact-label" htmlFor="tx-to">
                Alıcı e-postaları
              </label>
              <input
                id="tx-to"
                className="contact-input"
                inputMode="email"
                autoComplete="off"
                autoCapitalize="none"
                value={recipients}
                aria-describedby="tx-to-hint"
                onChange={(e) => setRecipients(e.target.value)}
              />
              <p id="tx-to-hint" className="tx-hint">
                Birden fazlaysa virgülle ayırın.
              </p>
            </div>
          ) : null}
          <div className="contact-field">
            <label className="contact-label" htmlFor="tx-title">
              Başlık (isteğe bağlı)
            </label>
            <input id="tx-title" className="contact-input" value={title} maxLength={TRANSFER_TITLE_MAX} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div className="contact-field">
            <label className="contact-label" htmlFor="tx-message">
              Mesaj (isteğe bağlı)
            </label>
            <textarea
              id="tx-message"
              className="contact-input tx-message"
              rows={2}
              value={message}
              maxLength={TRANSFER_MESSAGE_MAX}
              onChange={(e) => setMessage(e.target.value)}
            />
          </div>
        </div>
      </div>

      <div ref={panel} className="tx-options" id="tx-options" data-open={options || undefined} inert={!options}>
        <div className="tx-options__inner">
          <fieldset className="tx-mode">
            <legend className="sr-only">Gönderim şekli</legend>
            <label>
              <input type="radio" name="mode" checked={mode === 'mail'} onChange={() => setMode('mail')} />
              E-posta gönder
            </label>
            <label>
              <input type="radio" name="mode" checked={mode === 'link'} onChange={() => setMode('link')} />
              Bağlantı oluştur
            </label>
          </fieldset>
          <div className="contact-field">
            <label className="contact-label" htmlFor="tx-password">
              Şifre (isteğe bağlı)
            </label>
            {/* Shown as text: the sender has to pass it on to the client. */}
            <input
              id="tx-password"
              className="contact-input"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              value={password}
              maxLength={TRANSFER_PASSWORD_MAX}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>
          <p className="tx-hint">
            {password ? 'Şifreyi alıcıya siz iletin; e-postaya yazılmaz.' : 'Şifre koyarsanız dosyalar yalnızca şifreyle açılır.'}
          </p>
        </div>
      </div>

      <div className="tx-foot">
        <p className="contact-form-error tx-error" role="alert">
          {error}
        </p>
        <div className="tx-foot__row">
          <Select
            label="Bağlantı süresi"
            value={days}
            onChange={setDays}
            options={TRANSFER_EXPIRY_OPTIONS.map((d) => ({ value: d as number, label: expiryOptionLabel(d) }))}
            icon={
              <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                <path d="M2.5 4h13v11.5h-13zM2.5 7.5h13M6 2v3.5M12 2v3.5" />
              </svg>
            }
          />
          <button
            type="button"
            className="tx-more"
            aria-expanded={options}
            aria-controls="tx-options"
            aria-label={`Seçenekler: ${summary}`}
            title="Seçenekler"
            onClick={() => {
              setOptions(!options);
              // On phones they open above the button, possibly out of view.
              if (!options && window.matchMedia('(max-width: 767px)').matches) requestAnimationFrame(() => panel.current?.scrollIntoView({ block: 'end' }));
            }}
          >
            {summary}
          </button>
        </div>
        <EditorialButton type="submit" variant="primary" className="tx-submit" disabled={starting || files.length === 0} aria-busy={starting}>
          {starting ? 'Hazırlanıyor' : mode === 'mail' ? 'Gönder' : 'Bağlantı oluştur'}
        </EditorialButton>
      </div>
    </form>
  );
}
