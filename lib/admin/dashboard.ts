import 'server-only';

import { adminClient } from './client';
import { listPendingReviews, type PendingReview } from './review';
import { adminHrefFor, publishedId, TYPE_LABELS } from './routes';

const CONTENT_TYPES = [
  'aiWork',
  'photographer',
  'productionProject',
  'aiPortfolioItem',
  'siteAssets',
  'seoOverride',
  'homeV2PageCopy',
  'productionPageCopy',
  'aiPoweredPageCopy',
  'contactPageCopy',
  'aboutPageCopy',
];
const SLUG_TYPES = ['aiWork', 'productionProject', 'photographer'];
const IMAGE_TYPES = ['aiWork', 'productionProject'];

const LABEL = `"label": coalesce(brand + " — " + title, brand, fullName, title, name, pageKey)`;

interface Row {
  _id: string;
  _type: string;
  _updatedAt?: string;
  label?: string;
  slug?: string;
}

export interface DashboardItem {
  id: string;
  type: string;
  typeLabel: string;
  label: string;
  href: string;
  updatedAt?: string;
}

export interface DashboardData {
  counts: { aiWorks: number; portfolio: number; artists: number; production: number };
  drafts: DashboardItem[];
  recent: DashboardItem[];
  health: {
    missingAlt: DashboardItem[];
    missingSlug: DashboardItem[];
    duplicateSlugs: { slug: string; items: DashboardItem[] }[];
    noImages: DashboardItem[];
  };
}

function toItem(row: Row): DashboardItem {
  return {
    id: publishedId(row._id),
    type: row._type,
    typeLabel: TYPE_LABELS[row._type] ?? row._type,
    label: row.label?.trim() || 'İsimsiz',
    href: adminHrefFor(row._type, row._id),
    updatedAt: row._updatedAt,
  };
}

/** Everything the overview shows, in one GROQ round trip. */
export async function getDashboardData(): Promise<DashboardData> {
  const r = await adminClient().fetch<{
    aiWorks: number;
    portfolio: number;
    artists: number;
    production: number;
    drafts: Row[];
    recent: Row[];
    missingAlt: Row[];
    missingSlug: Row[];
    slugs: Row[];
    noImages: Row[];
  }>(
    `{
      "aiWorks": count(*[_type == "aiWork" && !(_id in path("drafts.**"))]),
      "portfolio": count(*[_type == "aiPortfolioItem" && !(_id in path("drafts.**"))]),
      "artists": count(*[_type == "photographer" && !(_id in path("drafts.**"))]),
      "production": count(*[_type == "productionProject" && !(_id in path("drafts.**"))]),
      "drafts": *[_id in path("drafts.**") && _type in $types] | order(_updatedAt desc)[0...20]{_id, _type, _updatedAt, ${LABEL}},
      "recent": *[_type in $types] | order(_updatedAt desc)[0...12]{_id, _type, _updatedAt, ${LABEL}},
      "missingAlt": *[_type in $imageTypes && !(_id in path("drafts.**")) && !defined(imageAlt)]{_id, _type, ${LABEL}},
      "missingSlug": *[_type in $slugTypes && !(_id in path("drafts.**")) && !defined(slug.current)]{_id, _type, ${LABEL}},
      "slugs": *[_type in $slugTypes && !(_id in path("drafts.**")) && defined(slug.current)]{_id, _type, "slug": slug.current, ${LABEL}},
      "noImages": *[_type in $imageTypes && !(_id in path("drafts.**")) && !(count(images) > 0) && !defined(image.asset)]{_id, _type, ${LABEL}}
    }`,
    { types: CONTENT_TYPES, slugTypes: SLUG_TYPES, imageTypes: IMAGE_TYPES },
  );

  const bySlug = new Map<string, Row[]>();
  for (const row of r.slugs) {
    const key = `${row._type}:${row.slug}`;
    bySlug.set(key, [...(bySlug.get(key) ?? []), row]);
  }
  const duplicateSlugs = [...bySlug.entries()]
    .filter(([, rows]) => rows.length > 1)
    .map(([key, rows]) => ({ slug: key.split(':').slice(1).join(':'), items: rows.map(toItem) }));

  // A draft row and its published twin are one document in "recent".
  const seen = new Set<string>();
  const recent = r.recent
    .filter((row) => {
      const id = publishedId(row._id);
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    })
    .slice(0, 8)
    .map(toItem);

  return {
    counts: { aiWorks: r.aiWorks, portfolio: r.portfolio, artists: r.artists, production: r.production },
    drafts: r.drafts.map(toItem),
    recent,
    health: {
      missingAlt: r.missingAlt.map(toItem),
      missingSlug: r.missingSlug.map(toItem),
      duplicateSlugs,
      noImages: r.noImages.map(toItem),
    },
  };
}

/* ── Widgets (each loaded separately so one failure never breaks the page) ── */

export interface DashboardSchedule {
  id: string;
  docId: string;
  docType: string;
  label: string;
  action: 'publish' | 'unpublish';
  runAt: string;
  href: string;
}

/** Next 5 pending scheduled publish/unpublish runs. */
export async function getUpcomingSchedules(): Promise<DashboardSchedule[]> {
  const rows = await adminClient().fetch<
    { _id: string; docId?: string; docType?: string; label?: string; action?: string; runAt?: string }[]
  >(
    `*[_type == "adminSchedule" && _id in path("admin.schedule.*") && status == "pending"] | order(runAt asc)[0...5]{_id, docId, docType, label, action, runAt}`,
  );
  return rows
    .filter((r) => r.docId && r.docType && r.runAt)
    .map((r) => ({
      id: r._id,
      docId: r.docId!,
      docType: r.docType!,
      label: r.label?.trim() || TYPE_LABELS[r.docType!] || 'İsimsiz',
      action: r.action === 'unpublish' ? 'unpublish' : 'publish',
      runAt: r.runAt!,
      href: adminHrefFor(r.docType!, r.docId!),
    }));
}

export interface DashboardMessage {
  id: string;
  name: string;
  subject: string;
  receivedAt?: string;
  href: string;
}

/** Unread contact messages: count + the 3 newest. */
export async function getUnreadMessagesSummary(): Promise<{ count: number; latest: DashboardMessage[] }> {
  const r = await adminClient().fetch<{
    count: number;
    latest: { _id: string; name?: string; subject?: string; receivedAt?: string }[];
  }>(
    `{
      "count": count(*[_type == "adminMessage" && _id in path("admin.msg.*") && status == "unread"]),
      "latest": *[_type == "adminMessage" && _id in path("admin.msg.*") && status == "unread"] | order(receivedAt desc)[0...3]{_id, name, subject, receivedAt}
    }`,
  );
  return {
    count: r.count ?? 0,
    latest: (r.latest ?? []).map((m) => ({
      id: m._id,
      name: m.name?.trim() || 'İsimsiz',
      subject: m.subject?.trim() || '(konu yok)',
      receivedAt: m.receivedAt,
      href: adminHrefFor('adminMessage', m._id),
    })),
  };
}

export type DashboardReview = PendingReview;

/** "İnceleme bekleyenler": open review requests (newest first, max 8) + the total. */
export async function getPendingReviewsSummary(): Promise<{ count: number; items: DashboardReview[] }> {
  const all = await listPendingReviews(200);
  return { count: all.length, items: all.slice(0, 8) };
}
