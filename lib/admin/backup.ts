import 'server-only';

import { apiVersion, dataset, projectId } from '@/sanity/env';

import { istanbulDay } from './activity';

/**
 * Yedek (backup.export): streams Sanity's export API (/data/export/<dataset>,
 * NDJSON, one document per line) to the browser. Private `admin.*` documents
 * (users with password hashes, logs, trash, messages) are dropped line by line
 * unless the owner asks for a full export (backup.full). Sanity system
 * documents (`_.` ids: groups/ACL) are always dropped, like `sanity dataset
 * export` does. Restore is CLI-only (`sanity dataset import`), no UI.
 */

export const BACKUP_ROUTE = '/admin/api/backup';

export interface ExportFilterStats {
  kept: number;
  dropped: number;
}

/** Pure: the `_id` of one NDJSON line, or null when the line is not a JSON document. */
export function lineId(line: string): string | null {
  try {
    const doc = JSON.parse(line) as { _id?: unknown } | null;
    return doc && typeof doc === 'object' && typeof doc._id === 'string' ? doc._id : null;
  } catch {
    return null;
  }
}

/** `admin.*`, `drafts.admin.*` and release versions of them (`versions.<release>.admin.*`). */
export function isPrivateId(id: string): boolean {
  const base = id.replace(/^drafts\./, '').replace(/^versions\.[^.]+\./, '');
  return base.startsWith('admin.');
}

/** Pure: keep this NDJSON line? Unparsable lines and system docs are dropped. */
export function keepExportLine(line: string, includePrivate: boolean): boolean {
  const id = lineId(line);
  if (!id) return false;
  if (id.startsWith('_.')) return false;
  if (!includePrivate && isPrivateId(id)) return false;
  return true;
}

/**
 * Line-splitting filter for the export stream. Lines may arrive split across
 * chunks; the remainder is carried to the next chunk and flushed at the end.
 */
export function createExportFilter(
  includePrivate: boolean,
  stats: ExportFilterStats = { kept: 0, dropped: 0 },
): TransformStream<Uint8Array, Uint8Array> {
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  let rest = '';
  const emit = (line: string, controller: TransformStreamDefaultController<Uint8Array>) => {
    if (!line.trim()) return;
    if (keepExportLine(line, includePrivate)) {
      stats.kept += 1;
      controller.enqueue(encoder.encode(`${line}\n`));
    } else stats.dropped += 1;
  };
  return new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      const text = rest + decoder.decode(chunk, { stream: true });
      const lines = text.split('\n');
      rest = lines.pop() ?? '';
      for (const line of lines) emit(line, controller);
    },
    flush(controller) {
      emit(rest + decoder.decode(), controller);
      rest = '';
    },
  });
}

/** Pure: `f28-<dataset>-2026-12-05-1430[-tam].ndjson` (Istanbul time). */
export function backupFilename(ds: string, now: Date, full: boolean): string {
  const time = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Istanbul',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  })
    .format(now)
    .replace(':', '');
  const safe = ds.replace(/[^a-z0-9_-]/gi, '') || 'dataset';
  return `f28-${safe}-${istanbulDay(now)}-${time}${full ? '-tam' : ''}.ndjson`;
}

export function exportUrl(): string {
  return `https://${projectId}.api.sanity.io/v${apiVersion}/data/export/${encodeURIComponent(dataset)}`;
}

export function exportDataset(): string {
  return dataset;
}

/** GET the export stream with the server token. `signal` cancels upstream when the browser leaves. */
export async function fetchExport(signal?: AbortSignal): Promise<Response> {
  const token = process.env.SANITY_API_WRITE_TOKEN;
  if (!token) throw new Error('SANITY_API_WRITE_TOKEN tanımlı değil.');
  return fetch(exportUrl(), {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
    signal,
  });
}

/** CLI restore commands shown on the health page (no restore UI). */
export function restoreCommands(ds: string): { test: string[]; replace: string } {
  return {
    test: ['npx sanity dataset create geri-yukleme-testi', 'npx sanity dataset import <dosya>.ndjson geri-yukleme-testi'],
    replace: `npx sanity dataset import <dosya>.ndjson ${ds} --replace`,
  };
}
