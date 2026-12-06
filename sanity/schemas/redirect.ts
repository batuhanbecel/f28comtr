import { defineField, defineType } from 'sanity';
import { ArrowRightIcon } from '@sanity/icons';

import {
  normalizeRedirectFrom,
  pathKey,
  REDIRECT_NOTE_MAX,
  redirectFromError,
  redirectToError,
} from '@/lib/redirects.shared';

/**
 * Site redirect, served by proxy.ts from the public CDN (published documents
 * only, cached 60 s). Managed in /admin/redirects, which also blocks chains and
 * loops; Studio checks the format and the unique source. Not liveEdit: Studio
 * edits stay a draft (invisible to the proxy) until published, so a half-typed
 * source or target is never served. New rules start disabled in Studio.
 */
export const redirect = defineType({
  name: 'redirect',
  title: 'Yönlendirme',
  type: 'document',
  icon: ArrowRightIcon,
  fields: [
    defineField({
      name: 'from',
      title: 'Kaynak adres',
      type: 'string',
      description: 'Site içi yol, ör. /eski-sayfa. Sorgu dizesi (?…) olduğu gibi hedefe aktarılır.',
      validation: (Rule) =>
        Rule.required().custom(async (value, context) => {
          if (value === undefined) return true;
          const error = redirectFromError(value);
          if (error) return error;
          const id = (context.document?._id ?? '').replace(/^drafts\./, '');
          const key = pathKey(normalizeRedirectFrom(value) as string);
          const client = context.getClient({ apiVersion: '2025-01-01' });
          const others = await client.fetch<string[]>(
            `*[_type == "redirect" && !(_id in [$id, $draftId]) && !(_id in path("drafts.**"))].from`,
            { id, draftId: `drafts.${id}` },
          );
          const taken = others.some((f) => {
            const n = normalizeRedirectFrom(f);
            return n !== null && pathKey(n) === key;
          });
          return taken ? 'Bu kaynak için zaten bir yönlendirme var.' : true;
        }),
    }),
    defineField({
      name: 'to',
      title: 'Hedef adres',
      type: 'string',
      description: 'Site içi yol (/yeni-sayfa) ya da https:// ile başlayan tam adres.',
      validation: (Rule) =>
        Rule.required().custom((value) => (value === undefined ? true : (redirectToError(value) ?? true))),
    }),
    defineField({
      name: 'permanent',
      title: 'Kalıcı yönlendirme',
      type: 'boolean',
      description: 'Açık: kalıcı (308, arama motorları yeni adresi kaydeder). Kapalı: geçici (307).',
      initialValue: true,
    }),
    defineField({
      name: 'enabled',
      title: 'Etkin',
      type: 'boolean',
      description: 'Yayınlandıktan sonra en geç bir dakika içinde devreye girer.',
      initialValue: false,
    }),
    defineField({
      name: 'note',
      title: 'Not',
      type: 'string',
      description: 'Neden eklendi? Sitede gösterilmez, ama yönlendirme kayıtları herkese açık okunur; gizli bilgi yazmayın.',
      validation: (Rule) => Rule.max(REDIRECT_NOTE_MAX),
    }),
  ],
  orderings: [{ title: 'Kaynak adres', name: 'fromAsc', by: [{ field: 'from', direction: 'asc' }] }],
  preview: {
    select: { from: 'from', to: 'to', permanent: 'permanent', enabled: 'enabled' },
    prepare({ from, to, permanent, enabled }) {
      const code = permanent === false ? '307' : '308';
      return {
        title: `${from || '—'} → ${to || '—'}`,
        subtitle: enabled === false ? `${code} · devre dışı` : code,
      };
    },
  },
});
