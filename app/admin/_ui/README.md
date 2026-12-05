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
`admin.trash.*`, `admin.snaps.*`, `admin.schedule.*`, `admin.msg.*`, `admin.cron`). Dotted ids are invisible to the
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
| `useDocumentEditor` + `EditorLayout` / `EditorSection` | autosave (1.2 s, changed top-level keys only; one automatic retry after 5 s), SaveBar, Yayınla, Taslağı at, Önizle, Yayından kaldır (`onUnpublish`), Çöpe taşı (`onDelete` → `trashDocument`), Geçmiş / Planla links (`docRef {id,type}`), Ctrl/Cmd+S, Ctrl/Cmd+Enter. Buttons follow `useAdminUser().can` (content.publish / content.trash / content.unpublish); `caps` overrides the capability per button for non-content modules |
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
| `StatusBadge` (`published` · `draft` · `changed` · `scheduled` → Planlı · `trash` → Çöpte), `ConfirmDialog`, `EmptyState`, `PageHeader`, `Skeleton`/`PageSkeleton`, `useToast`, `useShortcut`, `Icon` | |

Server helpers for screens: `lib/admin/listStatus.ts` (`getPendingScheduleMap`, `getTrashCounts`), `lib/admin/trashCore.ts` (`trashDocument` — never call `deleteDocument` from a module), `lib/admin/docs.ts` (`publishDocument`, `publishFields`, `unpublishDocument`, `findReferrers`), `lib/admin/snapshots.ts` (`snapshotsDocId`). Housekeeping runs in `lib/admin/cronJobs.ts` (`/api/admin-cron`, Bearer `CRON_SECRET`, plus `maybeSweep()` from the panel layout).

Uploads go to `POST /admin/api/upload` (`upload.ts`). Thumbnails use `@/components/Image` with `coverSizes` /
fixed `sizes`; plain `<img>` only for local blob previews.
