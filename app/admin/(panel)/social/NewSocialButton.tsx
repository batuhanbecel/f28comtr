'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { Button } from '../../_ui/Button';
import { useToast } from '../../_ui/Toast';
import { useAdminUser } from '../../_ui/useAdminUser';
import { createSocialAction } from './actions';

/** Creates an empty draft and opens it (draft-first, like the other modules). */
export function NewSocialButton({ defaultAccountId }: { defaultAccountId: string }) {
  const router = useRouter();
  const toast = useToast();
  const user = useAdminUser();
  const [busy, setBusy] = useState(false);
  if (!user.can('social.edit')) return null;
  const create = async () => {
    setBusy(true);
    const res = await createSocialAction({ kind: 'image', media: [], caption: '', userTags: [], accountId: defaultAccountId });
    if (res.ok) {
      router.push(`/admin/social/${res.data.id}`);
      return;
    }
    setBusy(false);
    toast.error(res.error);
  };
  return (
    <Button variant="primary" onClick={() => void create()} disabled={busy}>
      {busy ? 'Oluşturuluyor…' : 'Yeni paylaşım'}
    </Button>
  );
}
