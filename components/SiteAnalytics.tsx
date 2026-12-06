'use client';

import { Analytics } from '@vercel/analytics/react';
import { SpeedInsights } from '@vercel/speed-insights/next';

/** Client preview links (/preview/<token>) carry a bearer token: never record their paths. */
export function isPreviewLinkUrl(url: string): boolean {
  try {
    return new URL(url, 'https://x.invalid').pathname.startsWith('/preview/');
  } catch {
    return false;
  }
}

function dropPreviewLinks<T extends { url: string }>(event: T): T | null {
  return isPreviewLinkUrl(event.url) ? null : event;
}

/** Vercel Analytics + Speed Insights, both with the preview-link filter (function props need a client component). */
export function SiteAnalytics() {
  return (
    <>
      <Analytics beforeSend={dropPreviewLinks} />
      <SpeedInsights beforeSend={dropPreviewLinks} />
    </>
  );
}
