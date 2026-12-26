import 'server-only';

import { escapeHtml, sendMail } from '@/lib/contactMail';

import { formatBytes, isForever } from './shared';
import type { TransferDoc } from './store';

const date = (iso: string, locale: string) =>
  new Intl.DateTimeFormat(locale, { timeZone: 'Europe/Istanbul', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(iso));

/** One message per recipient (addresses stay private). Returns the addresses that failed. */
export async function mailTransfer(doc: TransferDoc, link: string): Promise<string[]> {
  const summary = `${doc.files.length} dosya / files, ${formatBytes(doc.totalSize)}`;
  const lines = [
    `${doc.createdBy.name} (f/2.8) size dosya gönderdi. / sent you files.`,
    doc.title,
    summary,
    ...(doc.message ? [doc.message] : []),
    `İndir / Download: ${link}`,
    ...(isForever(doc.expiresAt) ? [] : [`Son gün / Available until: ${date(doc.expiresAt, 'tr-TR')} / ${date(doc.expiresAt, 'en-GB')}`]),
    ...(doc.passwordHash ? ['Dosyalar şifreli; şifreyi gönderenden isteyin. / Password protected; ask the sender for it.'] : []),
  ];
  const html = lines
    .map((l) => (l.startsWith('İndir') ? `<p><a href="${escapeHtml(link)}">İndir / Download</a></p>` : `<p>${escapeHtml(l).replaceAll('\n', '<br />')}</p>`))
    .join('');
  const results = await Promise.allSettled(
    doc.recipients.map((to) => sendMail({ to, subject: `[f/2.8] ${doc.title}`, text: lines.join('\n\n'), html, fromName: 'f/2.8 Transfer' })),
  );
  return doc.recipients.filter((_, i) => results[i].status === 'rejected');
}
