import 'server-only';

/**
 * Minimal Google Drive v3 client for transfers. Signs in as ONE Google
 * account with a stored refresh token (`npm run drive:connect`) and the
 * `drive.file` scope, so it only ever sees files this app created.
 * Service accounts are not an option: they have no storage and cannot own files.
 */

const API = 'https://www.googleapis.com/drive/v3/files';
export const UPLOAD_PREFIX = 'https://www.googleapis.com/upload/drive/v3/files?';
const FOLDER_MIME = 'application/vnd.google-apps.folder';
const ROOT_NAME = 'F28 Transfer';
const TIMEOUT_MS = 20_000;
/** Covers the body too; stays under the route's maxDuration. */
const PART_TIMEOUT_MS = 240_000;

export class DriveError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly reason = '',
  ) {
    super(message);
    this.name = 'DriveError';
  }
}

function config() {
  const id = process.env.GOOGLE_DRIVE_CLIENT_ID?.trim();
  const secret = process.env.GOOGLE_DRIVE_CLIENT_SECRET?.trim();
  const refresh = process.env.GOOGLE_DRIVE_REFRESH_TOKEN?.trim();
  return id && secret && refresh ? { id, secret, refresh } : null;
}

export function isDriveConfigured(): boolean {
  return config() !== null;
}

let access: { token: string; until: number } | null = null;

async function accessToken(): Promise<string> {
  if (access && access.until > Date.now()) return access.token;
  const c = config();
  if (!c) throw new DriveError('Google Drive bağlı değil.', 503, 'notConfigured');
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    body: new URLSearchParams({
      client_id: c.id,
      client_secret: c.secret,
      refresh_token: c.refresh,
      grant_type: 'refresh_token',
    }),
    cache: 'no-store',
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const body = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error?: string };
  if (!res.ok || !body.access_token) {
    throw new DriveError('Google Drive bağlantısı yenilenemedi. Hesabı yeniden bağlayın.', res.status, body.error ?? 'token');
  }
  access = { token: body.access_token, until: Date.now() + ((body.expires_in ?? 3600) - 120) * 1000 };
  return access.token;
}

async function request(url: string, init: RequestInit = {}, timeout = TIMEOUT_MS): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${await accessToken()}`);
  if (typeof init.body === 'string') headers.set('Content-Type', 'application/json; charset=UTF-8');
  const res = await fetch(url, { ...init, headers, cache: 'no-store', signal: AbortSignal.timeout(timeout) });
  if (res.ok) return res;
  if (res.status === 401) access = null;
  const body = (await res.json().catch(() => null)) as { error?: { errors?: { reason?: string }[] } } | null;
  const reason = body?.error?.errors?.[0]?.reason ?? '';
  throw new DriveError(driveMessage(res.status, reason), res.status, reason);
}

function driveMessage(status: number, reason: string): string {
  if (reason === 'storageQuotaExceeded' || reason === 'teamDriveFileLimitExceeded') return 'Google Drive alanı dolu.';
  if (reason === 'publishOutNotPermitted' || reason === 'sharingRateLimitExceeded' || reason === 'cannotShareTeamDriveWithNonGoogleAccounts') {
    return 'Google Workspace, bağlantıyla dış paylaşıma izin vermiyor. Yönetici konsolundan açılmalı.';
  }
  if (status === 429 || reason.toLowerCase().includes('ratelimit')) return 'Google Drive şu an yoğun. Biraz sonra tekrar deneyin.';
  return `Google Drive hatası (${status}).`;
}

const json = async <T>(res: Response) => (await res.json()) as T;
const quote = (v: string) => `'${v.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;

async function createFolder(name: string, parent?: string, appProperties?: Record<string, string>): Promise<string> {
  const res = await request(`${API}?supportsAllDrives=true&fields=id`, {
    method: 'POST',
    body: JSON.stringify({ name, mimeType: FOLDER_MIME, ...(parent ? { parents: [parent] } : {}), ...(appProperties ? { appProperties } : {}) }),
  });
  return (await json<{ id: string }>(res)).id;
}

/** The app's own top folder, found by a private property so it can be renamed or moved in Drive. */
async function rootFolder(): Promise<string> {
  const q = `appProperties has { key='f28' and value='transfer-root' } and trashed = false`;
  const res = await request(`${API}?${new URLSearchParams({ q, fields: 'files(id)', pageSize: '1', orderBy: 'createdTime' })}`);
  const found = (await json<{ files?: { id: string }[] }>(res)).files?.[0]?.id;
  return found ?? createFolder(ROOT_NAME, undefined, { f28: 'transfer-root' });
}

export async function createTransferFolder(name: string): Promise<string> {
  return createFolder(name, await rootFolder());
}

/**
 * Opens a resumable upload and returns its session URI. `origin` must be the
 * page's origin: Google answers the browser's PUTs with CORS headers for it.
 * The URI only allows writing this one file, so it is safe in the browser.
 */
export async function openUpload(
  file: { key: string; name: string; size: number; mime: string },
  folderId: string,
  origin: string,
): Promise<string> {
  const res = await request(`${UPLOAD_PREFIX}uploadType=resumable&supportsAllDrives=true&fields=id`, {
    method: 'POST',
    headers: { Origin: origin, 'X-Upload-Content-Type': file.mime, 'X-Upload-Content-Length': String(file.size) },
    body: JSON.stringify({ name: file.name, mimeType: file.mime, parents: [folderId], appProperties: { key: file.key } }),
  });
  const uri = res.headers.get('location');
  if (!uri?.startsWith(UPLOAD_PREFIX)) throw new DriveError('Google Drive yükleme adresi vermedi.', 502);
  return uri;
}

export type UploadState = { state: 'done' } | { state: 'partial'; next: number } | { state: 'gone' };

/** First byte Drive still needs, from a 308 `Range: bytes=0-N` header (absent = nothing received). */
export function nextByte(range: string | null): number {
  const m = /^bytes=0-(\d+)$/.exec(range ?? '');
  return m ? Number(m[1]) + 1 : 0;
}

/** Where an interrupted upload stands. Asked here because Google hides `Range` from browsers. */
export async function uploadState(uri: string, size: number): Promise<UploadState> {
  if (!uri.startsWith(UPLOAD_PREFIX)) throw new DriveError('Geçersiz yükleme adresi.', 400);
  const res = await fetch(uri, {
    method: 'PUT',
    headers: { 'Content-Range': `bytes */${size}`, 'Content-Length': '0' },
    redirect: 'manual',
    cache: 'no-store',
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (res.ok) return { state: 'done' };
  if (res.status === 308) return { state: 'partial', next: nextByte(res.headers.get('range')) };
  if (res.status >= 500 || res.status === 429) throw new DriveError(driveMessage(res.status, ''), res.status);
  return { state: 'gone' };
}

export interface DriveFile {
  id: string;
  size: number;
  key: string;
}

export async function listTransferFiles(folderId: string): Promise<DriveFile[]> {
  const out: DriveFile[] = [];
  let pageToken = '';
  do {
    const params = new URLSearchParams({
      q: `${quote(folderId)} in parents and trashed = false`,
      fields: 'nextPageToken,files(id,size,appProperties)',
      pageSize: '1000',
      supportsAllDrives: 'true',
      includeItemsFromAllDrives: 'true',
      ...(pageToken ? { pageToken } : {}),
    });
    const body = await json<{ nextPageToken?: string; files?: { id: string; size?: string; appProperties?: { key?: string } }[] }>(
      await request(`${API}?${params}`),
    );
    for (const f of body.files ?? []) out.push({ id: f.id, size: Number(f.size ?? 0), key: f.appProperties?.key ?? '' });
    pageToken = body.nextPageToken ?? '';
  } while (pageToken);
  return out;
}

/** "Anyone with the link can view" on the folder; its files inherit it. Returns the permission id. */
export async function shareFolder(folderId: string): Promise<string> {
  const res = await request(`${API}/${encodeURIComponent(folderId)}/permissions?supportsAllDrives=true&fields=id`, {
    method: 'POST',
    body: JSON.stringify({ role: 'reader', type: 'anyone', allowFileDiscovery: false }),
  });
  return (await json<{ id: string }>(res)).id;
}

const ignoreMissing = (err: unknown) => {
  if (!(err instanceof DriveError && err.status === 404)) throw err;
};

/**
 * Closes the public link first (a trashed file can still be opened through
 * one), then moves the folder to Drive's trash, where Google keeps it 30 days.
 */
export async function closeFolder(folderId: string, permissionId?: string): Promise<void> {
  const url = `${API}/${encodeURIComponent(folderId)}`;
  if (permissionId) {
    await request(`${url}/permissions/${encodeURIComponent(permissionId)}?supportsAllDrives=true`, { method: 'DELETE' }).catch(ignoreMissing);
  }
  await request(`${url}?supportsAllDrives=true&fields=id`, { method: 'PATCH', body: JSON.stringify({ trashed: true }) }).catch(ignoreMissing);
}

/** Takes an expired transfer's folder back out of the trash. False once Google has deleted it for good. */
export async function restoreFolder(folderId: string): Promise<boolean> {
  try {
    await request(`${API}/${encodeURIComponent(folderId)}?supportsAllDrives=true&fields=id`, { method: 'PATCH', body: JSON.stringify({ trashed: false }) });
    return true;
  } catch (err) {
    if (err instanceof DriveError && err.status === 404) return false;
    throw err;
  }
}

/**
 * Google's own picture of a file (photos, PSD, PDF, video, Office), `size` px on its long edge.
 * Null when there is none, or not yet: Google makes them shortly after the upload.
 */
export async function thumbnail(fileId: string, size: number): Promise<Response | null> {
  const res = await request(`${API}/${encodeURIComponent(fileId)}?supportsAllDrives=true&fields=thumbnailLink`);
  const { thumbnailLink } = await json<{ thumbnailLink?: string }>(res);
  if (!thumbnailLink) return null;
  // Shared files need no credentials here, so the token stays out of it.
  const image = await fetch(thumbnailLink.replace(/=s\d+$/, `=s${size}`), { cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT_MS) });
  return image.ok && image.headers.get('content-type')?.startsWith('image/') ? image : null;
}

/** The whole file, for making a picture of it here. */
export async function readFile(fileId: string): Promise<Buffer> {
  const res = await request(`${API}/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`, {}, PART_TIMEOUT_MS);
  return Buffer.from(await res.arrayBuffer());
}

/** A picture saved earlier with `savePreview`, or null. */
export async function savedPreview(fileId: string): Promise<Buffer | null> {
  const q = `appProperties has { key='previewOf' and value=${quote(fileId)} } and trashed = false`;
  const params = new URLSearchParams({ q, fields: 'files(id)', pageSize: '1', supportsAllDrives: 'true', includeItemsFromAllDrives: 'true' });
  const id = (await json<{ files?: { id: string }[] }>(await request(`${API}?${params}`))).files?.[0]?.id;
  return id ? readFile(id) : null;
}

/** Keeps our own picture of a file in the same folder, so it goes when the transfer goes. */
export async function savePreview(fileId: string, jpeg: Buffer): Promise<void> {
  const { parents } = await json<{ parents?: string[] }>(await request(`${API}/${encodeURIComponent(fileId)}?supportsAllDrives=true&fields=parents`));
  if (!parents?.length) return;
  const form = new FormData();
  const meta = { name: 'onizleme.jpg', mimeType: 'image/jpeg', parents, appProperties: { previewOf: fileId } };
  form.append('metadata', new Blob([JSON.stringify(meta)], { type: 'application/json' }));
  form.append('file', new Blob([new Uint8Array(jpeg)], { type: 'image/jpeg' }));
  await request(`${UPLOAD_PREFIX}uploadType=multipart&supportsAllDrives=true&fields=id`, { method: 'POST', body: form });
}

/** Bytes used and available in the connected account; `limit` is null on unlimited plans. */
export async function storageUsage(): Promise<{ used: number; limit: number | null }> {
  const res = await request('https://www.googleapis.com/drive/v3/about?fields=storageQuota(usage,limit)');
  const { storageQuota } = await json<{ storageQuota?: { usage?: string; limit?: string } }>(res);
  return { used: Number(storageQuota?.usage ?? 0), limit: storageQuota?.limit ? Number(storageQuota.limit) : null };
}

/** Google's viewer for video, PDF and Office files. */
export function drivePreviewUrl(fileId: string): string {
  return `https://drive.google.com/file/d/${encodeURIComponent(fileId)}/preview`;
}

/**
 * Bytes `from`-`to` (inclusive) of a file, as a stream. For the zip only: Google refuses
 * downloads read by a page's own script, so these go through our server in short parts.
 */
export async function readPart(fileId: string, from: number, to: number): Promise<Response> {
  const res = await request(
    `${API}/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`,
    { headers: { Range: `bytes=${from}-${to}` } },
    PART_TIMEOUT_MS,
  );
  if (res.status === 206) return res;
  void res.body?.cancel();
  throw new DriveError('Google Drive dosyanın istenen bölümünü vermedi.', 502);
}

/** Direct download. `confirm=t` skips Google's "too large to scan for viruses" page. */
export function driveDownloadUrl(fileId: string): string {
  return `https://drive.usercontent.google.com/download?${new URLSearchParams({ id: fileId, export: 'download', confirm: 't' })}`;
}
