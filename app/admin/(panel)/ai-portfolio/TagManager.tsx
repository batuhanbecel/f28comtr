'use client';

import { useState } from 'react';

import type { PortfolioTag } from '@/lib/admin/aiPortfolio.shared';

import { Button } from '../../_ui/Button';
import { ConfirmDialog } from '../../_ui/ConfirmDialog';
import { useToast } from '../../_ui/Toast';
import { createTagAction, deleteTagAction, updateTagAction } from './actions';

/** Tag CRUD: rename (EN is the filter key, TR the label), create, delete (removed from every image). */
export function TagManager({
  tags,
  onChange,
  onDeleted,
}: {
  tags: PortfolioTag[];
  onChange: (next: PortfolioTag[]) => void;
  onDeleted: (id: string) => void;
}) {
  const toast = useToast();
  const [drafts, setDrafts] = useState<Record<string, { en: string; tr: string }>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [newEn, setNewEn] = useState('');
  const [newTr, setNewTr] = useState('');
  const [toDelete, setToDelete] = useState<PortfolioTag | null>(null);

  const valueOf = (t: PortfolioTag) => drafts[t._id] ?? { en: t.en, tr: t.tr };
  const dirty = (t: PortfolioTag) => {
    const d = drafts[t._id];
    return Boolean(d) && (d.en !== t.en || d.tr !== t.tr);
  };

  const save = async (t: PortfolioTag) => {
    const d = valueOf(t);
    setBusyId(t._id);
    const res = await updateTagAction(t._id, d.en, d.tr);
    setBusyId(null);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    onChange(tags.map((x) => (x._id === t._id ? { ...x, en: d.en.trim(), tr: d.tr.trim() || d.en.trim() } : x)));
    setDrafts(({ [t._id]: _gone, ...rest }) => {
      void _gone;
      return rest;
    });
    toast.success('Etiket güncellendi.');
  };

  const create = async () => {
    setBusyId('new');
    const res = await createTagAction(newEn, newTr);
    setBusyId(null);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    onChange([...tags, res.data].sort((a, b) => a.en.localeCompare(b.en)));
    setNewEn('');
    setNewTr('');
    toast.success('Etiket oluşturuldu.');
  };

  const remove = async () => {
    if (!toDelete) return;
    setBusyId(toDelete._id);
    const res = await deleteTagAction(toDelete._id);
    setBusyId(null);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    onChange(tags.filter((t) => t._id !== toDelete._id));
    onDeleted(toDelete._id);
    toast.success('Etiket silindi.');
    setToDelete(null);
  };

  return (
    <section className="a-esection" aria-label="Etiket tanımları">
      <h2 className="a-esection__title">Etiketler</h2>
      <p className="a-hint">İngilizce ad sitedeki filtre anahtarıdır; Türkçe ad Türkçe arayüzde görünür.</p>
      <div>
        {tags.map((t) => {
          const d = valueOf(t);
          return (
            <div key={t._id} className="ap-tagrow">
              <input className="a-input" aria-label={`${t.en} — İngilizce`} value={d.en} maxLength={80} onChange={(e) => setDrafts((p) => ({ ...p, [t._id]: { ...valueOf(t), en: e.target.value } }))} />
              <input className="a-input" aria-label={`${t.en} — Türkçe`} value={d.tr} maxLength={80} onChange={(e) => setDrafts((p) => ({ ...p, [t._id]: { ...valueOf(t), tr: e.target.value } }))} />
              <span className="a-mono a-faint">{t.count} görsel</span>
              <span style={{ display: 'inline-flex', gap: '0.25rem' }}>
                <Button size="sm" onClick={() => void save(t)} disabled={!dirty(t) || !d.en.trim() || busyId === t._id}>
                  Kaydet
                </Button>
                <Button size="sm" variant="ghost" icon="trash" iconOnly label={`${t.en} etiketini sil`} onClick={() => setToDelete(t)} disabled={busyId === t._id} />
              </span>
            </div>
          );
        })}
        <form
          className="ap-tagrow"
          onSubmit={(e) => {
            e.preventDefault();
            void create();
          }}
        >
          <input className="a-input" aria-label="Yeni etiket — İngilizce" placeholder="Yeni etiket (EN)" value={newEn} maxLength={80} onChange={(e) => setNewEn(e.target.value)} />
          <input className="a-input" aria-label="Yeni etiket — Türkçe" placeholder="Türkçe (boşsa aynı)" value={newTr} maxLength={80} onChange={(e) => setNewTr(e.target.value)} />
          <span />
          <Button type="submit" size="sm" icon="plus" disabled={!newEn.trim() || busyId === 'new'}>
            Ekle
          </Button>
        </form>
      </div>
      <ConfirmDialog
        open={toDelete !== null}
        title={`“${toDelete?.en ?? ''}” etiketi silinsin mi?`}
        confirmLabel="Etiketi sil"
        busy={busyId === toDelete?._id}
        onCancel={() => setToDelete(null)}
        onConfirm={() => void remove()}
      >
        Etiket {toDelete?.count ?? 0} görselden kaldırılır ve silinir. Görseller silinmez.
      </ConfirmDialog>
    </section>
  );
}
