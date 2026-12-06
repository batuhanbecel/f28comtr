import Link from 'next/link';

import {
  countByStatus,
  HEALTH_SECTIONS,
  HEALTH_STATUS_LABELS,
  runHealthChecks,
  type HealthCheck,
} from '@/lib/admin/health';

import { Skeleton } from '../../_ui/Skeleton';

/** Server component: runs every check (in parallel, each with a timeout) and renders the rows. */
export async function HealthChecks() {
  const checks = await runHealthChecks();
  const counts = countByStatus(checks);
  return (
    <div className="a-health-checks">
      <p className="a-health-summary" role="status">
        <span className={counts.error ? 'a-health-status--error' : undefined}>{counts.error} hata</span>
        <span aria-hidden="true"> · </span>
        <span className={counts.warn ? 'a-health-status--warn' : undefined}>{counts.warn} uyarı</span>
        <span aria-hidden="true"> · </span>
        <span>{counts.ok} tamam</span>
      </p>
      {HEALTH_SECTIONS.map((section) => {
        const rows = checks.filter((c) => c.section === section.value);
        if (!rows.length) return null;
        return (
          <section key={section.value} className="a-health-section" aria-labelledby={`a-health-${section.value}`}>
            <h2 id={`a-health-${section.value}`} className="a-eyebrow a-health-section__title">
              {section.label}
            </h2>
            <ul className="a-health-list">
              {rows.map((c) => (
                <HealthRow key={c.id} check={c} />
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

function HealthRow({ check }: { check: HealthCheck }) {
  return (
    <li className={`a-health-row a-health-row--${check.status}`}>
      <p className={`a-health-status a-health-status--${check.status} a-mono`}>
        <span className="a-health-dot" aria-hidden="true" />
        {HEALTH_STATUS_LABELS[check.status]}
      </p>
      <div className="a-health-body">
        <h3 className="a-health-title">{check.title}</h3>
        <p className="a-health-text">{check.summary}</p>
        {check.status !== 'ok' && check.fix ? (
          <p className="a-health-fix">
            <span className="a-health-fix__label">Nasıl düzeltilir: </span>
            {check.fix}
          </p>
        ) : null}
        {check.details?.length ? (
          <ul className="a-health-details a-mono">
            {check.details.map((d) => (
              <li key={d}>{d}</li>
            ))}
          </ul>
        ) : null}
        {check.links?.length ? (
          <ul className="a-health-links">
            {check.links.map((l) => (
              <li key={`${l.href}|${l.label}`}>
                <Link href={l.href} className="a-link" prefetch={false}>
                  {l.label}
                </Link>
              </li>
            ))}
            {check.more ? <li className="a-fine">ve {check.more} tane daha</li> : null}
          </ul>
        ) : null}
      </div>
    </li>
  );
}

export function HealthChecksSkeleton() {
  return (
    <div className="a-health-checks" aria-busy="true" aria-label="Kontroller çalışıyor">
      <Skeleton width={220} height={14} />
      <ul className="a-health-list">
        {Array.from({ length: 8 }, (_, i) => (
          <li key={i} className="a-health-row">
            <Skeleton width={64} height={14} />
            <div className="a-health-body">
              <Skeleton width="40%" height={16} />
              <Skeleton width="80%" height={14} />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
