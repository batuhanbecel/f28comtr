/** Client-safe shared admin types (no server imports). */

import type { AdminRole, Capability } from './permissions';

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

/* ── Users, roles, activity (WordPress-style panel) ─────────────────────── */

/** Signed-in user as the client sees it — never carries hashes or tokens. */
export interface AdminUserPublic {
  id: string;
  name: string;
  email: string | null;
  role: AdminRole;
  isOwner: boolean;
  caps: Capability[];
}

export type ActivityAction =
  | 'login'
  | 'login_failed'
  | 'logout'
  | 'publish'
  | 'unpublish'
  | 'trash'
  | 'restore'
  | 'purge'
  | 'revision_restore'
  | 'schedule_create'
  | 'schedule_cancel'
  | 'schedule_run'
  | 'schedule_fail'
  | 'user_create'
  | 'user_update'
  | 'user_disable'
  | 'user_enable'
  | 'user_delete'
  | 'password_change'
  | 'password_reset'
  | 'sessions_revoke'
  | 'media_upload'
  | 'media_update'
  | 'media_delete'
  | 'message_delete'
  | 'bulk_publish'
  | 'bulk_trash'
  | 'duplicate'
  | 'review_request'
  | 'share_create'
  | 'share_revoke'
  | 'backup_export'
  | 'cache_purge'
  | 'message_export'
  | 'media_replace'
  | 'two_factor_enable'
  | 'two_factor_disable'
  | 'two_factor_reset'
  | 'social_schedule'
  | 'social_publish'
  | 'social_fail'
  | 'social_manual'
  | 'social_delete'
  | 'social_account_add'
  | 'social_account_token'
  | 'social_account_remove'
  | 'transfer_send'
  | 'transfer_update'
  | 'transfer_delete';

export interface ActivityEntry {
  _key: string;
  at: string;
  actor: { id: string; name: string };
  action: ActivityAction;
  targetId?: string;
  targetType?: string;
  label?: string;
  /** At most 300 characters. */
  detail?: string;
}

export const ACTIVITY_LABELS: Record<ActivityAction, string> = {
  login: 'Giriş yaptı',
  login_failed: 'Hatalı giriş denemesi',
  logout: 'Çıkış yaptı',
  publish: 'Yayınladı',
  unpublish: 'Yayından kaldırdı',
  trash: 'Çöpe taşıdı',
  restore: 'Geri yükledi',
  purge: 'Kalıcı olarak sildi',
  revision_restore: 'Eski sürümü geri yükledi',
  schedule_create: 'Yayın planladı',
  schedule_cancel: 'Planı iptal etti',
  schedule_run: 'Planlı işlemi çalıştırdı',
  schedule_fail: 'Planlı işlem başarısız',
  user_create: 'Kullanıcı ekledi',
  user_update: 'Kullanıcıyı güncelledi',
  user_disable: 'Kullanıcıyı devre dışı bıraktı',
  user_enable: 'Kullanıcıyı etkinleştirdi',
  user_delete: 'Kullanıcıyı sildi',
  password_change: 'Şifresini değiştirdi',
  password_reset: 'Şifre sıfırladı',
  sessions_revoke: 'Oturumları kapattı',
  media_upload: 'Görsel yükledi',
  media_update: 'Görseli güncelledi',
  media_delete: 'Görseli sildi',
  message_delete: 'Mesajı sildi',
  bulk_publish: 'Toplu yayınladı',
  bulk_trash: 'Toplu çöpe taşıdı',
  duplicate: 'Çoğalttı',
  review_request: 'İncelemeye gönderdi',
  share_create: 'Önizleme bağlantısı oluşturdu',
  share_revoke: 'Önizleme bağlantısını iptal etti',
  backup_export: 'Yedek indirdi',
  cache_purge: 'Siteyi yeniledi',
  message_export: 'Mesajları dışa aktardı',
  media_replace: 'Görseli değiştirdi',
  two_factor_enable: 'İki adımlı doğrulamayı açtı',
  two_factor_disable: 'İki adımlı doğrulamayı kapattı',
  two_factor_reset: 'İki adımlı doğrulamayı sıfırladı',
  social_schedule: 'Instagram paylaşımı planladı',
  social_publish: 'Instagram’da paylaştı',
  social_fail: 'Instagram paylaşımı başarısız',
  social_manual: 'Story elle paylaşılmayı bekliyor',
  social_delete: 'Instagram paylaşımını sildi',
  social_account_add: 'Instagram hesabı bağladı',
  social_account_token: 'Instagram anahtarını yeniledi',
  social_account_remove: 'Instagram hesabını kaldırdı',
  transfer_send: 'Dosya gönderdi',
  transfer_update: 'Transferi düzenledi',
  transfer_delete: 'Transferi sildi',
};

export type ListStatus = 'all' | 'published' | 'draft' | 'scheduled' | 'trash';

export interface BulkResult {
  ok: boolean;
  done: string[];
  failed: { id: string; label: string; error: string }[];
}
