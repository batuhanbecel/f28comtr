import 'server-only';

import type { AdminUser } from './auth';
import { adminClient } from './client';
import { can, type Capability } from './permissions';
import { PALETTE_GROUP_LABELS, type PaletteSource } from './paletteSearch.shared';
import { adminHrefFor, publishedId } from './routes';
import { searchContent } from './search';
import type { SearchHit } from './types';

/**
 * Command palette search beyond content: messages, media, SEO overrides,
 * users and redirects. Each source runs only when the role has its
 * capability, so a hit the user may not open is never sent to the browser.
 */

export const PALETTE_GROUP_LIMIT = 6;

export type { PaletteSource };

export const PALETTE_SOURCE_CAPS: Record<PaletteSource, Capability> = {
  messages: 'messages.view',
  media: 'media.view',
  seo: 'seo.edit',
  users: 'users.manage',
  redirects: 'redirects.manage',
};

const QUERIES: Record<PaletteSource, string> = {
  messages: `*[_type == "adminMessage" && _id in path("admin.msg.**") && status != "trash" && [name, email, subject] match $p] | order(receivedAt desc)[0...$n]{_id, name, email, subject}`,
  media: `*[_type == "sanity.imageAsset" && [originalFilename, altText, title] match $p] | order(_createdAt desc)[0...$n]{_id, originalFilename, altText, title}`,
  // Drafts too (an override may exist only as a draft, as in /admin/seo); toHits keeps one hit per published id.
  seo: `*[_type == "seoOverride" && [pageKey, en.title, tr.title] match $p] | order(_updatedAt desc)[0...$n]{_id, pageKey, "title": coalesce(tr.title, en.title)}`,
  users: `*[_type == "adminUser" && _id in path("admin.user.**") && [name, email] match $p] | order(name asc)[0...$n]{_id, name, email}`,
  redirects: `*[_type == "redirect" && !(_id in path("drafts.**")) && [from, to] match $p] | order(_updatedAt desc)[0...$n]{_id, from, to}`,
};

/** Sources the role may search. Pure: exported for tests. */
export function allowedSources(user: Pick<AdminUser, 'role' | 'mustChangePassword'>): PaletteSource[] {
  if (user.mustChangePassword) return [];
  return (Object.keys(QUERIES) as PaletteSource[]).filter((s) => can(user.role, PALETTE_SOURCE_CAPS[s]));
}

/** One GROQ object query holding only the allowed sources. Pure: exported for tests. */
export function buildPaletteQuery(sources: PaletteSource[]): string {
  return `{${sources.map((s) => `"${s}": ${QUERIES[s]}`).join(', ')}}`;
}

/** GROQ `match` terms with a trailing * per word (prefix match), stripped of quote/glob characters. */
export function matchTerms(query: string): string[] {
  return query
    .trim()
    .slice(0, 64)
    .split(/\s+/)
    .map((w) => w.replace(/[*"\\]/g, ''))
    .filter(Boolean)
    .map((w) => `${w}*`);
}

type Raw = Record<string, unknown> & { _id: string };
const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);

function redirectHref(id: string): string {
  const href = adminHrefFor('redirect', id);
  // routes.ts does not list the redirect editor (yet); it lives at /admin/redirects/[id].
  return href !== '/admin' ? href : `/admin/redirects/${encodeURIComponent(id)}`;
}

/** Map raw rows of one source to palette hits. Pure: exported for tests. */
export function toHits(source: PaletteSource, rows: Raw[]): SearchHit[] {
  const type = PALETTE_GROUP_LABELS[source];
  // A draft and its published copy are one hit (the first, i.e. most recently edited, wins).
  const seen = new Set<string>();
  const unique = rows.filter((r) => {
    const id = publishedId(r._id);
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
  return unique.slice(0, PALETTE_GROUP_LIMIT).map((r): SearchHit => {
    switch (source) {
      case 'messages':
        return {
          id: r._id,
          type,
          label: str(r.subject) ?? '(konu yok)',
          sub: [str(r.name), str(r.email)].filter(Boolean).join(' · ') || undefined,
          href: adminHrefFor('adminMessage', r._id),
        };
      case 'media':
        return {
          id: r._id,
          type,
          label: str(r.originalFilename) ?? str(r.title) ?? r._id,
          sub: str(r.altText) ?? 'Alt metin yok',
          href: adminHrefFor('sanity.imageAsset', r._id),
        };
      case 'seo':
        return {
          id: publishedId(r._id),
          type,
          label: str(r.pageKey) ?? 'Sayfa',
          sub: str(r.title),
          href: adminHrefFor('seoOverride', r._id),
        };
      case 'users':
        return {
          id: r._id,
          type,
          label: str(r.name) ?? str(r.email) ?? 'Kullanıcı',
          sub: str(r.email),
          href: adminHrefFor('adminUser', r._id),
        };
      case 'redirects':
        return {
          id: publishedId(r._id),
          type,
          label: str(r.from) ?? '/',
          sub: str(r.to) ? `→ ${str(r.to)}` : undefined,
          href: redirectHref(publishedId(r._id)),
        };
    }
  });
}

/** Content hits (content.edit) followed by the extra sources the role may see. */
export async function searchPalette(query: string, user: AdminUser): Promise<SearchHit[]> {
  const terms = matchTerms(typeof query === 'string' ? query : '');
  if (terms.join('').replace(/\*/g, '').length < 2 || user.mustChangePassword) return [];
  const sources = allowedSources(user);
  const [content, extra] = await Promise.all([
    can(user.role, 'content.edit') ? searchContent(query).catch(() => []) : Promise.resolve([] as SearchHit[]),
    sources.length
      ? adminClient()
          .fetch<Partial<Record<PaletteSource, Raw[]>>>(buildPaletteQuery(sources), { p: terms, n: PALETTE_GROUP_LIMIT })
          .catch(() => ({}) as Partial<Record<PaletteSource, Raw[]>>)
      : Promise.resolve({} as Partial<Record<PaletteSource, Raw[]>>),
  ]);
  const hits: SearchHit[] = [...content];
  for (const source of sources) hits.push(...toHits(source, extra[source] ?? []));
  return hits;
}
