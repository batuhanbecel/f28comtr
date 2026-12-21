# Admin UI kit (`app/admin/_ui`)

Custom panel at `/admin` (Studio stays at `/studio`). Styles live in `app/admin/admin.css`, scoped under `.admin`
(prefix `a-`); reuse classes, do not edit `app/globals.css`.

## Adding a module

1. Put pages in `app/admin/(panel)/<segment>/`. Nav: `app/admin/_shell/nav.ts` (`group`, `cap`, optional `badge`;
   `visibleNav(caps)` hides what a role lacks); detail URLs per `_type`: `lib/admin/routes.ts` (`adminHrefFor`,
   `adminRevisionsHref`, `adminScheduleHref`, `publicHrefFor`, `TYPE_LABELS`).
2. Auth (`lib/admin/auth.ts`) — never rely on `proxy.ts` alone (it only checks the cookie signature):
   - page loaders: `await requireCapability('<cap>')` (no cap → `/admin/denied`) or `await requireAdmin()`;
   - server actions: `const user = await requireAdmin()` **before** `try`, then `assertCan(user, '<cap>')` inside
     `try` so the Turkish error returns as `{ ok: false, error }`;
   - route handlers: `const user = await isAdminRequest()` → 401 when null, `can(user.role, cap)` → 403.
   `requireAdmin()` returns `AdminUser` (`id, name, email, role, isOwner, mustChangePassword` — never a hash or
   token). Pass `toPublicUser(user)` to clients; inside the shell, `useAdminUser()` gives the user + `can(cap)`.
3. Data: `lib/admin/*` is `server-only`. Use `getDocWithDraft`, `saveDraftFields` (field-level draft patch),
   `publishDocument(id, type, user)` (snapshot + activity), `publishFields` for shared singletons (only the
   module's own fields), `unpublishDocument`, `discardDraft`, `patchLive`, `isSlugAvailable`. **Delete = trash**:
   `trashDocument(id, type, user)` (refuses while referenced, restorable for 30 days) — never call `deleteDocument`
   from an action. Sanitize client input with a whitelist and validate ids with `assertDocId` (rejects `admin.`,
   `drafts.`, `..`) / `assertPrivateId(id, prefix)` for admin docs.
4. Activity: `logActivity(user | SYSTEM_ACTOR, { action, targetId, targetType, label, detail })` from
   `lib/admin/activity.ts` — runs in `after()`, never throws. Do not log autosaves, reorders, discards or searches.
5. Reference module: `app/admin/(panel)/ai-works/` (list + editor + actions).

## Roles

`lib/admin/permissions.ts` (client-safe): `owner` (virtual, env `ADMIN_PASSWORD`, blank e-mail at login) ·
`admin` · `editor` · `author` (drafts only). `can(role, cap)`, `capabilitiesFor(role)`,
`canManageUser(actor, target, action)`, `assignableRoles(role)`, `ROLE_LABELS`. Hide UI with `useAdminUser().can()`,
but the server check is the one that counts.

## Private namespace

Admin-internal documents use ids with a dot under `admin.` (`admin.user.*`, `admin.rl.*`, `admin.log.*`,
`admin.trash.*`, `admin.snaps.*`, `admin.schedule.*`, `admin.msg.*`, `admin.cron`, `admin.lock.*`, `admin.review.*`,
`admin.share.*`, `admin.owner2fa`, `admin.social.*`, `admin.igaccount.*`). `admin.rl.*` also holds the reset-request guards (`admin.rl.pr-*` / `admin.rl.pe-*`)
and the owner code cap (`admin.rl.owner-2fa`), all purged by `purgeLoginGuards`. Dotted ids are invisible to the
anonymous CDN but readable by any token — never add these types to the Studio schema or the revalidate webhook, and
keep `!(_id in path("admin.**"))` in content queries that use `references()`.

## Guards worth knowing

- `assertCan` refuses with `PASSWORD_PENDING_MESSAGE` while `user.mustChangePassword` is set (the upload route checks
  it too), so a temporary password can only reach /admin/profile.
- `editCapabilityFor(type)` (`lib/admin/routes.ts`) names the capability an editor screen needs; the dashboard renders
  rows the role cannot open as plain text instead of links.
- `discardDraft` refuses draft-only documents (`DRAFT_ONLY_DISCARD_MESSAGE`); use `trashDocument` for those.
  `unpublishDocument` refuses while any document (published or draft) references it.
- Scheduled publishes run `publishChecks` before writing, the same checks the editor runs.
- Never accept `f28_admin_2fa` as auth: only `verifyTwoFactorAction` reads it. `UserRow.twoFactor` is the only 2FA field
  a client ever sees.
- Link to `/admin/api/backup` with a plain `<a download>`, never `<Link>` — prefetch would start an export.
- Restoring a trashed `redirect` needs `redirects.manage`, not just `trash.restore`.

## Components

| File | Use |
| --- | --- |
| `Button` / `ButtonLink` | variants `primary`/`secondary`/`ghost`/`danger`, `size="sm"`, `iconOnly` + `label` (aria) |
| `Field` → `TextField`, `TextArea`, `NumberField`, `UrlField`, `SelectField` (`layout="segmented"`) | labelled controls with hint/error/count |
| `SlugField` | auto from `source` (slugifyTr) until edited; `checkAvailable` → e.g. `checkSlugAvailable(type, slug, id)` from `_lib/actions` |
| `LocalizedField` | `{ tr, en }` tabs |
| `TagInput` | string arrays |
| `ReferencePicker` | artists by `role` (lib/artistRoles), `max`, options from `listArtistOptions()` |
| `ImageGrid` | `AdminImage[]`: drop/upload (3 parallel, progress), drag + move buttons, Kapak yap, remove + undo, `withAlt` |
| `SortableList` | optimistic reorder; pass `getRank` to get a lexorank for the moved item (`onReorder(next, { id, rank })`) |
| `useDocumentEditor` + `EditorLayout` / `EditorSection` | autosave (1.2 s, changed top-level keys only; one automatic retry after 5 s), SaveBar, Yayınla, Taslağı at, Önizle, Yayından kaldır (`onUnpublish`), Çöpe taşı (`onDelete` → `trashDocument`), Geçmiş / Planla links (`docRef {id,type}`), Ctrl/Cmd+S, Ctrl/Cmd+Enter. Buttons follow `useAdminUser().can` (content.publish / content.trash / content.unpublish); `caps` overrides the capability per button for non-content modules. Önizle → `/admin/api/preview` (draft mode), Çoğalt (`isDuplicateType`), edit-lock banner + Devral (`useEditorPresence`), İncelemeye gönder for roles without content.publish (`ReviewControls`), `ShareLinkButton`, `extraActions` slot before Önizle |
| `LockBanner` / `ReviewRequestButton` / `ReviewBanner` / `useEditorPresence` | rendered by EditorLayout; presence = one server action `editorPresence(id, type, takeover)` (lock heartbeat every ≤90 s + review status) |
| `ShareLinkButton` | `docRef {id,type}`. Dialog: create a no-login preview link (1/3/7/14/30 days), copy it (shown once), list and revoke links. Hidden without `preview.share` or for types other than aiWork/productionProject/photographer. Actions in `_lib/shareActions.ts` |
| `SerpPreview` | Google-style result preview: `path`, `title`, `description`, `fallbackTitle` / `fallbackDescription` (shown and marked as default when empty), `titleSuffix`, `noindex`; length meters ~60/~160 (`serpLengthStatus`). Used by the SEO editor and both work editors |
| `ListTable<T>` | hairline list: `rows`, `columns` (`key`, `header`, `render`, `width?`, `mono?`), `getId`, `getLabel` (names the row checkbox for screen readers — always pass it), `selectable` + `selected` + `onSelectedChange`, `rowActions(row)`, `empty`, `loading` |
| `RowActions` | inline "Düzenle · Çöpe taşı" links (`href` / `onSelect`, `variant: 'danger'`, `external`); hover/focus, always on touch |
| `StatusTabs` | `tabs` (`value`, `label`, `count?`, `href?`), `value`, `onChange`; labels in `STATUS_TAB_LABELS` (Tümü · Yayında · Taslak · Planlı · Çöp) |
| `BulkBar` | sticky bottom bar: `count`, `actions` (`label`, `variant`, `onRun`, `confirm?`), `onClear` |
| `Pagination` | `page`, `pageCount`, `onPage` — Önceki / Sayfa 2 / 5 / Sonraki |
| `SearchInput` | debounced 250 ms, Esc clears |
| `useListState({ pageSize = 50 })` | `q` / `status` / `page` in the URL (`router.replace`, no scroll) + `paginate(rows)`; `reset()` clears all three in one URL update |
| `MediaPickerDialog` | pick existing assets from the media library (search, month filter, multi-select); used by `ImageGrid` "Kütüphaneden seç" |
| `RoleBadge`, `RelativeTime` (`formatRelative`: 'az önce', '5 dk önce', absolute Istanbul title), `DateTimeField` (Istanbul wall time ↔ UTC ISO) | |
| `AccessDenied`, `ErrorState` (`title`, `detail`, `retry`) | |
| `useAdminUser()` / `AdminUserProvider` | signed-in `AdminUserPublic` + `can(cap)` (provided by `AdminShell`) |
| `app/admin/(panel)/messages/download.ts` `downloadText(name, text, mime)` | client-side Blob download for exports |
| `StatusBadge` (`published` · `draft` · `changed` · `scheduled` → Planlı · `trash` → Çöpte), `ConfirmDialog`, `EmptyState`, `PageHeader`, `Skeleton`/`PageSkeleton`, `useToast`, `useShortcut`, `Icon` | |

Server helpers for screens: `lib/admin/listStatus.ts` (`getPendingScheduleMap`, `getTrashCounts`), `lib/admin/trashCore.ts` (`trashDocument` — never call `deleteDocument` from a module), `lib/admin/docs.ts` (`publishDocument`, `publishFields`, `unpublishDocument`, `findReferrers`), `lib/admin/snapshots.ts` (`snapshotsDocId`). Housekeeping runs in `lib/admin/cronJobs.ts` (`/api/admin-cron`, Bearer `CRON_SECRET`, plus `maybeSweep()` from the panel layout; also purges stale locks and dead share links).

Round 2 helpers: `lib/admin/review.ts` (`listPendingReviews`, `getPendingReviewMap`, `clearReview`), `lib/admin/locks.ts` (`heartbeatLock`, `releaseLock`, `releaseLocksOf`, `purgeStaleLocks`), `lib/admin/share.ts` (`resolveShareToken`, `purgeShareLinks`), `lib/admin/diff.ts` (pure field diff for the revisions compare view; `[]`, '' and unset count as the same empty value), `lib/admin/revisions.ts` `resolveRefLabels(ids)`, `lib/admin/health.ts` (`runHealthChecks`, `runCheck(meta, fn, ms)`, `findMissingEn`; add new localized types to `CONTENT_TYPES`), `lib/admin/cache.ts` (`purgeSiteCache`, `collectPurgePaths`), `lib/admin/backup.ts` (`createExportFilter`, `backupFilename`, `isPrivateId`), `lib/admin/paletteSearch.ts` (`searchPalette(q, user)`; to add a source: a `QUERIES` entry, its capability in `PALETTE_SOURCE_CAPS` and a label in `paletteSearch.shared.ts`), `lib/admin/mediaReplace.ts` (`planReplace` / `replaceAsset`), `lib/admin/redirects.ts` (`redirectLabel`).

Uploads go to `POST /admin/api/upload` (`upload.ts`). Thumbnails use `@/components/Image` with `coverSizes` /
fixed `sizes`; plain `<img>` only for local blob previews.
