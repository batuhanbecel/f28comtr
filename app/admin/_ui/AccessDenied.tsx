import Link from 'next/link';

/** Shown on /admin/denied (requireCapability redirects there) and wherever a role lacks a capability. */
export function AccessDenied({ detail }: { detail?: string }) {
  return (
    <div className="a-page">
      <div className="a-empty a-denied" role="status">
        <p className="a-eyebrow a-mono">403</p>
        <p className="a-empty__title">Bu sayfaya erişim yetkiniz yok.</p>
        <p className="a-muted">{detail ?? 'Rolünüz bu bölümü kapsamıyor. Erişim gerekiyorsa bir yöneticiyle görüşün.'}</p>
        <div className="a-empty__action">
          <Link className="a-btn a-btn--secondary" href="/admin">
            Genel Bakış&apos;a dön
          </Link>
        </div>
      </div>
    </div>
  );
}
