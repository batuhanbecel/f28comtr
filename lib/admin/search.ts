import 'server-only';

import { adminClient } from './client';
import { adminHrefFor, publishedId, TYPE_LABELS } from './routes';
import type { SearchHit } from './types';

/** Command palette search: AI works, artists, production projects by name. */
export async function searchContent(query: string): Promise<SearchHit[]> {
  const q = query.trim().slice(0, 64);
  if (q.length < 2) return [];
  // GROQ `match` tokenises; a trailing * gives prefix matching per word.
  const pattern = q
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => `${w.replace(/[*"\\]/g, '')}*`);
  const rows = await adminClient().fetch<{ _id: string; _type: string; label?: string; sub?: string }[]>(
    `*[_type in ["aiWork", "photographer", "productionProject"]
        && (brand match $p || title match $p || fullName match $p)]
      | order(_updatedAt desc)[0...30]{
        _id, _type,
        "label": coalesce(brand, fullName, title),
        "sub": select(_type == "photographer" => null, title)
      }`,
    { p: pattern },
  );
  const seen = new Set<string>();
  const hits: SearchHit[] = [];
  for (const row of rows) {
    const id = publishedId(row._id);
    if (seen.has(id)) continue;
    seen.add(id);
    hits.push({
      id,
      type: TYPE_LABELS[row._type] ?? row._type,
      label: row.label || 'İsimsiz',
      sub: row.sub && row.sub !== row.label ? row.sub : undefined,
      href: adminHrefFor(row._type, id),
    });
    if (hits.length >= 12) break;
  }
  return hits;
}
