import { NextResponse, type NextRequest } from 'next/server';

import { logActivity } from '@/lib/admin/activity';
import { isAdminRequest, PASSWORD_PENDING_MESSAGE } from '@/lib/admin/auth';
import { backupFilename, createExportFilter, exportDataset, fetchExport } from '@/lib/admin/backup';
import { can } from '@/lib/admin/permissions';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
// Streaming a small dataset takes seconds; keep within every Vercel plan's limit.
export const maxDuration = 60;

function json(body: unknown, status: number) {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } });
}

/**
 * Yedek: GET → NDJSON download of the dataset export (backup.export).
 * `admin.*` documents are filtered out; `?full=1` keeps them (backup.full, owner).
 */
export async function GET(request: NextRequest) {
  const user = await isAdminRequest();
  if (!user) return json({ error: 'Oturum gerekli.' }, 401);
  if (user.mustChangePassword) return json({ error: PASSWORD_PENDING_MESSAGE }, 403);
  if (!can(user.role, 'backup.export')) return json({ error: 'Yetkiniz yok.' }, 403);
  const full = request.nextUrl.searchParams.get('full') === '1';
  if (full && !can(user.role, 'backup.full')) return json({ error: 'Tam yedek yalnızca site sahibine açıktır.' }, 403);
  // A download is a plain navigation; refuse requests started by another site.
  if (request.headers.get('sec-fetch-site') === 'cross-site') return json({ error: 'Geçersiz kaynak.' }, 403);

  let upstream: Response;
  try {
    upstream = await fetchExport(request.signal);
  } catch (err) {
    console.error('[admin/backup] export request failed', err instanceof Error ? err.message.slice(0, 160) : 'unknown');
    return json({ error: "Sanity'ye ulaşılamadı, yedek alınamadı." }, 502);
  }
  if (!upstream.ok || !upstream.body) {
    console.error('[admin/backup] export responded', upstream.status);
    await upstream.body?.cancel().catch(() => undefined);
    return json({ error: `Sanity yedeği vermedi (${upstream.status}).` }, 502);
  }

  const filename = backupFilename(exportDataset(), new Date(), full);
  logActivity(user, {
    action: 'backup_export',
    label: filename,
    detail: full ? 'Tam yedek (admin.* belgeleri dahil)' : 'İçerik yedeği (admin.* hariç)',
  });

  return new Response(upstream.body.pipeThrough(createExportFilter(full)), {
    status: 200,
    headers: {
      'Content-Type': 'application/x-ndjson; charset=utf-8',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'X-Robots-Tag': 'noindex',
    },
  });
}
