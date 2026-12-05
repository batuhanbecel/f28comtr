#!/usr/bin/env node
/**
 * Move AI works from the single "aiPoweredCollection" document (array
 * "works") to one "aiWork" document per work.
 *
 * - Reads the PUBLISHED legacy document (warns if a draft differs).
 * - Each work becomes _id "aiWork-<legacy _key>"; every field is copied
 *   verbatim (image asset refs and _keys, credit references intact).
 * - orderRank is generated in array order (lexorank), so site order is kept.
 * - Never edits or deletes the legacy document.
 *
 * Run:
 *   node scripts/migrate-ai-works-to-documents.mjs            # dry run (default)
 *   node scripts/migrate-ai-works-to-documents.mjs --apply    # createIfNotExists
 *   node scripts/migrate-ai-works-to-documents.mjs --apply --force  # createOrReplace
 */

import { createClient } from '@sanity/client';
import { LexoRank } from 'lexorank';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import dotenv from 'dotenv';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');

dotenv.config({ path: path.join(ROOT, '.env.local') });

const APPLY = process.argv.includes('--apply');
const FORCE = process.argv.includes('--force');

const projectId = process.env.NEXT_PUBLIC_SANITY_PROJECT_ID;
const dataset = process.env.NEXT_PUBLIC_SANITY_DATASET || 'production';
const writeToken = process.env.SANITY_API_WRITE_TOKEN;
const readToken = process.env.SANITY_API_READ_TOKEN || writeToken;

if (!projectId) die('NEXT_PUBLIC_SANITY_PROJECT_ID not set');
if (APPLY && !writeToken) die('SANITY_API_WRITE_TOKEN not set (required for --apply)');

const sanity = createClient({
  projectId,
  dataset,
  apiVersion: '2025-01-01',
  token: APPLY ? writeToken : readToken,
  useCdn: false,
  perspective: 'raw',
});

const LEGACY_ID = 'aiPoweredCollection';
// System / Studio fields of the array member that must not be copied as-is.
const SKIP_KEYS = new Set(['_key', '_type']);

async function main() {
  console.log(`Mode: ${APPLY ? (FORCE ? 'APPLY (createOrReplace)' : 'APPLY (createIfNotExists)') : 'DRY RUN'}`);
  console.log(`Dataset: ${dataset}\n`);

  const [published, draft] = await Promise.all([
    sanity.getDocument(LEGACY_ID),
    sanity.getDocument(`drafts.${LEGACY_ID}`),
  ]);

  if (!published) die(`Published "${LEGACY_ID}" document not found.`);
  const works = Array.isArray(published.works) ? published.works : [];

  const warnings = [];
  if (draft && !isDeepStrictEqual(draft.works ?? [], works)) {
    warnings.push(
      `A draft "drafts.${LEGACY_ID}" exists with different works — only the PUBLISHED version is migrated. Publish or discard the draft first if its edits matter.`,
    );
  }

  const existing = new Set(
    await sanity.fetch(`*[_type == "aiWork"]._id`).then((ids) => ids.map((id) => id.replace(/^drafts\./, ''))),
  );

  const docs = [];
  const slugCount = new Map();
  let rank = LexoRank.middle();

  works.forEach((work, i) => {
    if (!work?._key) {
      warnings.push(`works[${i}] has no _key — skipped.`);
      return;
    }
    const doc = { _id: `aiWork-${work._key}`, _type: 'aiWork', orderRank: rank.toString() };
    for (const [k, v] of Object.entries(work)) {
      if (!SKIP_KEYS.has(k)) doc[k] = v;
    }
    rank = rank.genNext().genNext();

    const slug = work.slug?.current;
    if (!slug) warnings.push(`${doc._id} (${work.brand ?? '?'}): missing slug — site falls back to "${work._key}".`);
    else slugCount.set(slug, [...(slugCount.get(slug) ?? []), doc._id]);
    const imageCount = Array.isArray(work.images) ? work.images.length : 0;
    if (imageCount === 0 && !work.image) warnings.push(`${doc._id} (${work.brand ?? '?'}): no images — hidden on the site.`);

    docs.push(doc);
  });

  for (const [slug, ids] of slugCount) {
    if (ids.length > 1) warnings.push(`Duplicate slug "${slug}": ${ids.join(', ')}`);
  }

  console.table(
    docs.map((d) => ({
      id: d._id,
      brand: d.brand ?? '',
      slug: d.slug?.current ?? '(none)',
      images: Array.isArray(d.images) ? d.images.length : d.image ? 1 : 0,
      status: existing.has(d._id) ? (FORCE ? 'replace' : 'exists — skip') : 'create',
    })),
  );

  const toCreate = docs.filter((d) => !existing.has(d._id)).length;
  console.log(
    `\n${works.length} work(s) in legacy array → ${docs.length} aiWork doc(s); ${toCreate} new, ${docs.length - toCreate} already exist.`,
  );
  if (warnings.length) {
    console.log(`\nWarnings (${warnings.length}):`);
    for (const w of warnings) console.log(`  ! ${w}`);
  } else {
    console.log('\nNo data warnings.');
  }

  if (!APPLY) {
    console.log('\nDry run — nothing written. Re-run with --apply to create the documents.');
    return;
  }

  const tx = sanity.transaction();
  for (const doc of docs) {
    if (FORCE) tx.createOrReplace(doc);
    else tx.createIfNotExists(doc);
  }
  const res = await tx.commit({ visibility: 'sync' });
  console.log(`\n✓ Transaction ${res.transactionId} committed (${docs.length} mutation(s)).`);
  console.log('Legacy document left untouched. Add "aiWork" to the Sanity webhook filter.');
}

function die(msg) {
  console.error(`✗ ${msg}`);
  process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
