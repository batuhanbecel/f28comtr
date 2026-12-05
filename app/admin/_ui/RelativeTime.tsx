'use client';

import { useEffect, useState } from 'react';

const ABSOLUTE = new Intl.DateTimeFormat('tr-TR', {
  timeZone: 'Europe/Istanbul',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});
const SHORT_DATE = new Intl.DateTimeFormat('tr-TR', {
  timeZone: 'Europe/Istanbul',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});

/** "5 Aralık 2026 14:05" in Europe/Istanbul. */
export function formatAbsolute(iso: string): string {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? ABSOLUTE.format(t) : '';
}

/** Turkish relative time: 'az önce', '5 dk önce', '3 sa önce', 'dün', '4 gün önce', '5 dk sonra'… Pure. */
export function formatRelative(iso: string, now: number = Date.now()): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  const diff = now - t;
  const future = diff < 0;
  const abs = Math.abs(diff);
  const min = Math.round(abs / 60_000);
  const suffix = future ? 'sonra' : 'önce';
  if (abs < 45_000) return future ? 'birazdan' : 'az önce';
  if (min < 60) return `${Math.max(1, min)} dk ${suffix}`;
  const hours = Math.round(abs / 3_600_000);
  if (hours < 24) return `${hours} sa ${suffix}`;
  const days = Math.round(abs / 86_400_000);
  if (days === 1) return future ? 'yarın' : 'dün';
  if (days < 30) return `${days} gün ${suffix}`;
  return SHORT_DATE.format(t);
}

/** <time> with a relative label and the absolute Istanbul time as title. Refreshes every minute. */
export function RelativeTime({ iso, className }: { iso: string; className?: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);
  const absolute = formatAbsolute(iso);
  return (
    <time dateTime={iso} title={absolute} className={`a-mono a-reltime ${className ?? ''}`} suppressHydrationWarning>
      {formatRelative(iso, now)}
    </time>
  );
}
