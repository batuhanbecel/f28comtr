/** Client-safe shared admin types (no server imports). */

export type DocStatus = 'published' | 'draft' | 'changed';

export interface SanityReference {
  _type: 'reference';
  _ref: string;
  _key?: string;
}

export interface AdminImage {
  _type: 'image';
  _key: string;
  asset: { _type: 'reference'; _ref: string };
  hotspot?: { x: number; y: number; height: number; width: number };
  crop?: { top: number; bottom: number; left: number; right: number };
  alt?: string;
}

export type ActionResult<T = undefined> =
  | ({ ok: true } & (T extends undefined ? { data?: undefined } : { data: T }))
  | { ok: false; error: string };

export interface SaveResult {
  ok: boolean;
  error?: string;
  /** ISO time of the write. */
  savedAt?: string;
}

export interface ArtistOption {
  _id: string;
  fullName: string;
  roles: string[];
  thumb: string | null;
}

export interface SearchHit {
  id: string;
  type: string;
  label: string;
  sub?: string;
  href: string;
}

export function docStatus(hasDraft: boolean, isPublished: boolean): DocStatus {
  if (hasDraft && isPublished) return 'changed';
  if (hasDraft) return 'draft';
  return 'published';
}
