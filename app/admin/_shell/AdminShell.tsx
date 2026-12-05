'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';

import { ADMIN_THEME_COOKIE } from '@/lib/admin/constants';

import { logoutAction } from '../_lib/actions';
import { Icon } from '../_ui/Icon';
import { ToastProvider } from '../_ui/Toast';
import { CommandPalette } from './CommandPalette';
import { ADMIN_NAV, isActive } from './nav';

type Theme = 'dark' | 'light';

function NavList({ pathname, onNavigate, large }: { pathname: string; onNavigate?: () => void; large?: boolean }) {
  return (
    <ul className={large ? 'a-nav a-nav--large' : 'a-nav'}>
      {ADMIN_NAV.map((item) => {
        const current = isActive(pathname, item.href);
        return (
          <li key={item.href}>
            <Link
              href={item.href}
              className={`a-nav__link ${current ? 'is-current' : ''}`}
              aria-current={current ? 'page' : undefined}
              onClick={onNavigate}
            >
              <span className="a-nav__index a-mono">{item.index}</span>
              <span>{item.label}</span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

function RailFooter({ theme, onTheme, onPalette }: { theme: Theme; onTheme: () => void; onPalette: () => void }) {
  return (
    <div className="a-rail__foot">
      <button type="button" className="a-railbtn" onClick={onPalette}>
        <Icon name="search" size={16} /> Ara <kbd className="a-kbd">Ctrl K</kbd>
      </button>
      <a className="a-railbtn" href="/" target="_blank" rel="noopener noreferrer">
        Siteyi aç <span aria-hidden="true">↗</span>
      </a>
      <a className="a-railbtn" href="/studio" target="_blank" rel="noopener noreferrer">
        Studio <span aria-hidden="true">↗</span>
      </a>
      <button type="button" className="a-railbtn" onClick={onTheme} aria-pressed={theme === 'light'}>
        <Icon name={theme === 'dark' ? 'sun' : 'moon'} size={16} />
        {theme === 'dark' ? 'Açık tema' : 'Koyu tema'}
      </button>
      <form action={logoutAction}>
        <button type="submit" className="a-railbtn">
          <Icon name="logout" size={16} /> Çıkış
        </button>
      </form>
    </div>
  );
}

/** Panel chrome: left rail ≥1024px, top bar + sheet below; command palette; toasts. */
export function AdminShell({ children, initialTheme }: { children: ReactNode; initialTheme: Theme }) {
  const pathname = usePathname();
  const [theme, setTheme] = useState<Theme>(initialTheme);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const sheetRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const root = document.querySelector<HTMLElement>('.admin');
    if (root) root.dataset.adminTheme = theme;
  }, [theme]);

  useEffect(() => {
    const d = sheetRef.current;
    if (!d) return;
    if (sheetOpen && !d.open) d.showModal();
    else if (!sheetOpen && d.open) d.close();
  }, [sheetOpen]);

  const toggleTheme = () => {
    const next: Theme = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    document.cookie = `${ADMIN_THEME_COOKIE}=${next}; path=/admin; max-age=31536000; samesite=strict`;
  };

  const brand = (
    <Link href="/admin" className="a-brand" aria-label="Panel anasayfası">
      <span className="a-mono">f/2.8</span> <span className="a-brand__word">Panel</span>
    </Link>
  );

  return (
    <ToastProvider>
      <a href="#admin-main" className="a-skip">
        İçeriğe geç
      </a>
      <div className="a-shell">
        <nav className="a-rail" aria-label="Panel menüsü">
          {brand}
          <NavList pathname={pathname} />
          <RailFooter theme={theme} onTheme={toggleTheme} onPalette={() => setPaletteOpen(true)} />
        </nav>

        <header className="a-topbar">
          {brand}
          <div className="a-topbar__actions">
            <button type="button" className="a-iconbtn" aria-label="Ara" onClick={() => setPaletteOpen(true)}>
              <Icon name="search" />
            </button>
            <button type="button" className="a-btn a-btn--ghost a-btn--sm" onClick={() => setSheetOpen(true)} aria-haspopup="dialog">
              Menü
            </button>
          </div>
        </header>

        <dialog
          ref={sheetRef}
          className="a-sheet"
          aria-label="Panel menüsü"
          onCancel={(e) => {
            e.preventDefault();
            setSheetOpen(false);
          }}
        >
          <div className="a-sheet__head">
            {brand}
            <button type="button" className="a-iconbtn" aria-label="Menüyü kapat" onClick={() => setSheetOpen(false)}>
              <Icon name="close" />
            </button>
          </div>
          <NavList pathname={pathname} large onNavigate={() => setSheetOpen(false)} />
          <RailFooter
            theme={theme}
            onTheme={toggleTheme}
            onPalette={() => {
              setSheetOpen(false);
              setPaletteOpen(true);
            }}
          />
        </dialog>

        <main id="admin-main" className="a-main" tabIndex={-1}>
          {children}
        </main>
      </div>
      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
    </ToastProvider>
  );
}
