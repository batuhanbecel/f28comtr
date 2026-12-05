import 'server-only';

import { normalizeRoles, ROLES_GROQ } from '@/lib/artistRoles';

import { adminClient } from './client';
import type { ArtistOption } from './types';

/** Published artists for reference pickers (ReferencePicker filters by role client-side). */
export async function listArtistOptions(): Promise<ArtistOption[]> {
  const rows = await adminClient().fetch<{ _id: string; fullName?: string; roles?: unknown; thumb?: string }[]>(
    `*[_type == "photographer" && !(_id in path("drafts.**"))]{
      _id, fullName, "roles": ${ROLES_GROQ}, "thumb": preview.asset->url
    } | order(fullName asc)`,
  );
  return rows.map((r) => ({
    _id: r._id,
    fullName: r.fullName ?? 'İsimsiz',
    roles: normalizeRoles(r.roles),
    thumb: r.thumb ?? null,
  }));
}
