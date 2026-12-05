# Admin UI kit (`app/admin/_ui`)

Custom panel at `/admin` (Studio stays at `/studio`). Styles live in `app/admin/admin.css`, scoped under `.admin`
(prefix `a-`); reuse classes, do not edit `app/globals.css`.

## Adding a module

1. Put pages in `app/admin/(panel)/<segment>/` (the nav already links `ai-portfolio`, `artists`, `production`,
   `selected-works`, `pages`, `seo`, `assets` — replace the placeholder `page.tsx`). Nav: `app/admin/_shell/nav.ts`;
   detail URLs per `_type`: `lib/admin/routes.ts` (`adminHrefFor`, used by dashboard + palette).
2. Every page loader, server action and route handler calls `await requireAdmin()` (`lib/admin/auth.ts`) first —
   never rely on `proxy.ts` alone.
3. Data: `lib/admin/*` is `server-only`. Use `getDocWithDraft`, `saveDraftFields` (field-level draft patch),
   `publishDocument` (revalidates via `pathsForDocument`), `discardDraft`, `deleteDocument`, `patchLive` (meta
   fields like `orderRank`, published + draft at once), `isSlugAvailable`. Sanitize client input with a whitelist
   (see `sanitizeAiWorkFields` in `lib/admin/aiWorks.ts`) and validate ids with `assertDocId`.
4. Reference module: `app/admin/(panel)/ai-works/` (list + editor + actions).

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
| `useDocumentEditor` + `EditorLayout` / `EditorSection` | autosave (1.2 s, changed top-level keys only), SaveBar, Yayınla, Taslağı at, Önizle, Sil, Ctrl/Cmd+S, Ctrl/Cmd+Enter |
| `StatusBadge`, `ConfirmDialog`, `EmptyState`, `PageHeader`, `Skeleton`/`PageSkeleton`, `useToast`, `useShortcut`, `Icon` | |

Uploads go to `POST /admin/api/upload` (`upload.ts`). Thumbnails use `@/components/Image` with `coverSizes` /
fixed `sizes`; plain `<img>` only for local blob previews.
