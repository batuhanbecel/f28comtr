import type { Metadata } from 'next';

import { adminClient } from '@/lib/admin/client';
import { requireCapability } from '@/lib/admin/auth';
import { SITE_ASSETS_FIELDS, SITE_ASSETS_TYPE } from '@/lib/admin/pageFields';
import { logoName, logoSlug } from '@/lib/logoNames';

import { getSingleton } from '../pages/data';
import { AssetsEditor } from './AssetsEditor';

export const metadata: Metadata = { title: 'Site Görselleri & Logolar' };

/** Brand names for the client / partner logos, keyed by asset id. */
async function logoNames(form: Record<string, unknown>): Promise<Record<string, string>> {
  const logos = (form.logos ?? {}) as Record<string, { asset?: { _ref?: string } }[] | undefined>;
  const ids = [...(logos.clients ?? []), ...(logos.partners ?? [])]
    .map((img) => img.asset?._ref)
    .filter((x): x is string => typeof x === 'string');
  if (ids.length === 0) return {};
  const rows = await adminClient().fetch<{ _id: string; originalFilename?: string }[]>(
    `*[_type == "sanity.imageAsset" && _id in $ids]{_id, originalFilename}`,
    { ids },
  );
  const out: Record<string, string> = {};
  for (const r of rows) if (r.originalFilename) out[r._id] = logoName(logoSlug(r.originalFilename));
  return out;
}

export default async function AssetsPage() {
  await requireCapability('assets.edit');
  const data = await getSingleton(SITE_ASSETS_TYPE, SITE_ASSETS_FIELDS);
  const names = await logoNames(data.form);
  return <AssetsEditor initial={data.form} status={data.status} exists={data.exists} names={names} />;
}
