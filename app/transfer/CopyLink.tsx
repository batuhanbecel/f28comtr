'use client';

import { useRef, useState } from 'react';

import { EditorialButton } from '@/components/EditorialButton';

/** The transfer link in a selectable field with a copy button. */
export function CopyLink({ link }: { link: string }) {
  const field = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<'idle' | 'copied' | 'manual'>('idle');

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setState('copied');
    } catch {
      field.current?.select();
      setState('manual');
    }
  }

  return (
    <div className="tx-link">
      <input ref={field} className="contact-input" readOnly value={link} aria-label="Transfer bağlantısı" onFocus={(e) => e.target.select()} />
      <EditorialButton variant="primary" className="tx-submit" onClick={copy}>
        {state === 'copied' ? 'Kopyalandı' : 'Bağlantıyı kopyala'}
      </EditorialButton>
      <p className="tx-hint" role="status">
        {state === 'manual' ? 'Kopyalanamadı. Bağlantı seçildi, Ctrl+C ile kopyalayın.' : ''}
      </p>
    </div>
  );
}
