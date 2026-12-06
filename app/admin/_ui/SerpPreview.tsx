'use client';

import {
  SERP_DESCRIPTION_IDEAL,
  SERP_TITLE_IDEAL,
  serpLengthStatus,
  serpUrlLine,
  truncateSerp,
  type SerpLengthStatus,
} from '@/lib/seoFields.shared';
import { absoluteUrl } from '@/lib/siteUrl';

import './serpPreview.css';

const STATUS_TEXT: Record<SerpLengthStatus, string> = {
  empty: 'boş',
  short: 'kısa',
  ok: 'iyi',
  long: 'uzun — kesilebilir',
};

function LengthMeter({ label, length, ideal }: { label: string; length: number; ideal: number }) {
  const status = serpLengthStatus(length, ideal);
  const fill = Math.min(100, Math.round((length / ideal) * 100));
  return (
    <div className={`serp-meter is-${status}`}>
      <span className="serp-meter__text">
        {label}: <span className="a-mono">{length}/{ideal}</span> · {STATUS_TEXT[status]}
      </span>
      <span className="serp-meter__bar" aria-hidden="true">
        <span className="serp-meter__fill" style={{ width: `${fill}%` }} />
      </span>
    </div>
  );
}

/**
 * Google-style search result preview with length meters (~60 title / ~160
 * description characters). Empty overrides show the fallback the page uses
 * today, marked "varsayılan", so editors see the real result either way.
 */
export function SerpPreview({
  path,
  title,
  description,
  fallbackTitle = '',
  fallbackDescription = '',
  titleSuffix = '',
  label = 'Arama sonucu önizlemesi',
  noindex = false,
}: {
  /** Public path ("/ai-powered/works/slug") or absolute URL. */
  path: string;
  title: string;
  description: string;
  /** What the page shows when `title` is empty (today's behaviour). */
  fallbackTitle?: string;
  fallbackDescription?: string;
  /** Appended by the site's title template, e.g. " | f/2.8 Production Agency". */
  titleSuffix?: string;
  label?: string;
  noindex?: boolean;
}) {
  const ownTitle = title.replace(/\s+/g, ' ').trim();
  const ownDescription = description.replace(/\s+/g, ' ').trim();
  const baseTitle = ownTitle || fallbackTitle.trim();
  const fullTitle = baseTitle ? `${baseTitle}${titleSuffix}` : '';
  const shownDescription = ownDescription || fallbackDescription.trim();
  const url = /^https?:\/\//i.test(path) ? path : absoluteUrl(path);

  return (
    <section className="serp" aria-label={label}>
      <p className="a-label">{label}</p>
      <div className="serp-card">
        <p className="serp-url">{serpUrlLine(url)}</p>
        <p className="serp-title">{fullTitle ? truncateSerp(fullTitle, SERP_TITLE_IDEAL) : 'Başlık yok'}</p>
        <p className="serp-desc">
          {shownDescription ? truncateSerp(shownDescription, SERP_DESCRIPTION_IDEAL) : 'Açıklama yok.'}
        </p>
      </div>
      {!ownTitle && fallbackTitle ? <p className="a-hint serp-note">Başlık boş: varsayılan başlık gösteriliyor.</p> : null}
      {!ownDescription && fallbackDescription ? (
        <p className="a-hint serp-note">Açıklama boş: varsayılan açıklama gösteriliyor.</p>
      ) : null}
      {noindex ? <p className="a-warn serp-note">noindex açık: sayfa arama sonuçlarında listelenmez.</p> : null}
      <LengthMeter label="Başlık" length={fullTitle.length} ideal={SERP_TITLE_IDEAL} />
      <LengthMeter label="Açıklama" length={shownDescription.length} ideal={SERP_DESCRIPTION_IDEAL} />
    </section>
  );
}
