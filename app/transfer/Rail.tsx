'use client';

import Link from 'next/link';
import { useState } from 'react';

import { logoutAction } from '@/app/admin/_lib/actions';
import { F28LogoMark } from '@/components/F28LogoMark';

const RAIL_COOKIE = 'f28_tx_rail';

function Icon({ d }: { d: string }) {
  return (
    <svg width="22" height="22" viewBox="0 0 22 22" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

/**
 * Left rail, from 768px. Folded, only the logo and the two square buttons stay, over the photograph;
 * transfer.css moves the card with it through `.tx:has(.tx-rail[data-folded])`.
 */
export function Rail({ home, showPanel, folded: initial }: { home: string; showPanel: boolean; folded: boolean }) {
  const [folded, setFolded] = useState(initial);

  function toggle() {
    const next = !folded;
    setFolded(next);
    document.cookie = `${RAIL_COOKIE}=${next ? 'folded' : 'open'}; path=/; max-age=31536000; samesite=lax`;
  }

  return (
    <aside className="tx-rail" data-folded={folded || undefined} aria-label="Transfer menüsü">
      <a href={home} className="tx-rail__logo" aria-label="f/2.8 ana sayfa">
        <F28LogoMark className="h-10 w-auto" aria-hidden />
      </a>
      <nav className="tx-rail__nav" aria-label="Bölümler" inert={folded}>
        <Link href="/transfer" prefetch={false} aria-current="page">
          <Icon d="M11 15V7M7.5 10.2 11 6.7l3.5 3.5M4 2.5h14A1.5 1.5 0 0 1 19.5 4v14a1.5 1.5 0 0 1-1.5 1.5H4A1.5 1.5 0 0 1 2.5 18V4A1.5 1.5 0 0 1 4 2.5Z" />
          Gönder
        </Link>
        {showPanel ? (
          <Link href="/admin" prefetch={false}>
            <Icon d="M3 3h7v7H3zM12.5 3H19v7h-6.5zM3 12.5h7V19H3zM12.5 12.5H19V19h-6.5z" />
            Panel
          </Link>
        ) : null}
        <Link href="/admin/profile" prefetch={false}>
          <Icon d="M11 11.5a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM3.5 19c.8-3.2 3.8-4.8 7.5-4.8s6.7 1.6 7.5 4.8" />
          Hesap
        </Link>
      </nav>
      <div className="tx-rail__foot">
        <form action={logoutAction}>
          <button type="submit" className="tx-square" aria-label="Çıkış yap" title="Çıkış yap">
            <Icon d="M9 3H4.5A1.5 1.5 0 0 0 3 4.5v13A1.5 1.5 0 0 0 4.5 19H9M14 15l4-4-4-4M18 11H8.5" />
          </button>
        </form>
        <button
          type="button"
          className="tx-square"
          aria-expanded={!folded}
          aria-label={folded ? 'Kenar çubuğunu aç' : 'Kenar çubuğunu daralt'}
          title={folded ? 'Kenar çubuğunu aç' : 'Kenar çubuğunu daralt'}
          onClick={toggle}
        >
          <Icon d={folded ? 'M5 3.5v15M10 11h8M14.5 7.5 18 11l-3.5 3.5' : 'M17 3.5v15M12 11H4M7.5 7.5 4 11l3.5 3.5'} />
        </button>
      </div>
    </aside>
  );
}
