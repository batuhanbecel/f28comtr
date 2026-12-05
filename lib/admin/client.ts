import 'server-only';

import { createClient, type SanityClient } from '@sanity/client';

import { apiVersion, dataset, projectId } from '@/sanity/env';

let cached: SanityClient | null = null;

export function hasWriteToken(): boolean {
  return Boolean(process.env.SANITY_API_WRITE_TOKEN);
}

/**
 * Admin read/write client. `raw` perspective returns drafts and published
 * documents side by side; the token never leaves the server ('server-only').
 */
export function adminClient(): SanityClient {
  const token = process.env.SANITY_API_WRITE_TOKEN;
  if (!token) throw new Error('SANITY_API_WRITE_TOKEN tanımlı değil — panel yazamaz.');
  cached ??= createClient({ projectId, dataset, apiVersion, token, useCdn: false, perspective: 'raw' });
  return cached;
}
