'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef } from 'react';

import Image from '@/components/Image';
import { RESERVED_ARTIST_SLUGS, type ArtistForm } from '@/lib/admin/artist.shared';
import { assetUrl } from '@/lib/admin/image';
import type { DocStatus } from '@/lib/admin/types';
import { ARTIST_ROLE_STUDIO_LABELS, ARTIST_ROLES, type ArtistRole } from '@/lib/artistRoles';
import { toNameCase } from '@/lib/displayCase';
import { coverSizes } from '@/lib/imageSizes';

import { checkSlugAvailable } from '../../_lib/actions';
import { EditorLayout, EditorSection } from '../../_ui/EditorLayout';
import { TextField } from '../../_ui/Field';
import { Icon } from '../../_ui/Icon';
import { ImageGrid } from '../../_ui/ImageGrid';
import { SlugField } from '../../_ui/SlugField';
import { useToast } from '../../_ui/Toast';
import { useDocumentEditor } from '../../_ui/useDocumentEditor';
import { deleteArtist, discardArtistDraft, publishArtist, saveArtistDraft, unpublishArtist } from './actions';
import './artists.css';

/** Aside cover: 2:3 object-cover, aside is ≤320px wide (full width below 1024px). */
const COVER_SLOTS = [
  { media: '(max-width: 1023px)', width: 100, height: 150 },
  { width: 320, height: 480, unit: 'px' as const },
];

export function ArtistEditor({ id, initial, status, exists }: { id: string; initial: ArtistForm; status: DocStatus; exists: boolean }) {
  const router = useRouter();
  const toast = useToast();

  const editor = useDocumentEditor<ArtistForm>({
    initial,
    initialStatus: status,
    exists,
    save: (changed) => saveArtistDraft(id, changed),
    publish: () => publishArtist(id),
    discard: () => discardArtistDraft(id),
  });
  const v = editor.values;
  const set = editor.setField;

  // A new artist gets its real URL after the first save, without remounting the editor.
  const announced = useRef(exists);
  useEffect(() => {
    if (!announced.current && editor.exists) {
      announced.current = true;
      window.history.replaceState(null, '', `/admin/artists/${id}`);
    }
  }, [editor.exists, id]);

  const checkSlug = useCallback((slug: string) => checkSlugAvailable('photographer', slug, id), [id]);

  const problems: string[] = [];
  if (!v.fullName.trim()) problems.push('Tam isim zorunlu.');
  if (!v.name.trim()) problems.push('Kısa ad zorunlu.');
  if (v.roles.length === 0) problems.push('En az bir görev seçin.');
  if (!v.preview) problems.push('Kapak görseli ekleyin.');
  if (!v.slug) problems.push('Slug zorunlu.');
  else if (RESERVED_ARTIST_SLUGS.includes(v.slug)) problems.push('Bu slug sitenin bir sayfasına ait.');

  const cover = assetUrl(v.preview?.asset._ref);
  const title = v.fullName ? toNameCase(v.fullName) : '';

  const toggleRole = (role: ArtistRole) =>
    set('roles', v.roles.includes(role) ? v.roles.filter((r) => r !== role) : ARTIST_ROLES.filter((r) => r === role || v.roles.includes(r)));

  return (
    <EditorLayout
      editor={editor}
      title={title || 'Yeni sanatçı'}
      backHref="/admin/artists"
      backLabel="Sanatçılara dön"
      previewHref={editor.status !== 'draft' && v.slug ? `/${v.slug}` : null}
      publishProblems={problems}
      docRef={{ id, type: 'photographer' }}
      onUnpublish={() => unpublishArtist(id)}
      deleteDescription="Sanatçı siteden kalkar ve 30 gün boyunca Çöp Kutusu’ndan geri yüklenebilir. Bir işte veya listede kullanılıyorsa önce oradan kaldırmanız istenir."
      onDelete={async () => {
        const res = await deleteArtist(id);
        if (res.ok) {
          toast.success('Sanatçı çöpe taşındı.');
          router.push('/admin/artists');
          router.refresh();
        }
        return res;
      }}
      onDiscarded={() => {
        toast.success('Taslak silindi.');
        router.push('/admin/artists');
        router.refresh();
      }}
      aside={
        <div className="a-stack">
          <div className="a-asidecover">
            {cover ? (
              <Image src={cover} alt={title || 'Kapak'} fill sizes={coverSizes(cover, COVER_SLOTS)} className="a-cover" />
            ) : (
              <span className="a-workcard__noimg">
                <Icon name="image" /> Kapak yok
              </span>
            )}
          </div>
          <div>
            <p className="a-label">Yayın kontrolü</p>
            {problems.length ? (
              <ul className="a-checklist">
                {problems.map((p) => (
                  <li key={p} className="a-warn">
                    <Icon name="alert" size={14} /> {p}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="a-ok">
                <Icon name="check" size={14} /> Yayına hazır
              </p>
            )}
          </div>
          {editor.status !== 'draft' && v.slug ? (
            <p className="a-hint">
              Önizle yayındaki sürümü açar: <span className="a-mono">/{v.slug}</span>
            </p>
          ) : null}
          <p className="a-hint">
            <kbd className="a-kbd">Ctrl S</kbd> kaydet · <kbd className="a-kbd">Ctrl Enter</kbd> yayınla
          </p>
        </div>
      }
    >
      <EditorSection index="01" title="Kimlik">
        <TextField
          label="Tam isim"
          required
          value={v.fullName}
          onChange={(x) => set('fullName', x)}
          placeholder="ör. OZAN ÇAKMAK"
          maxLength={120}
          hint="Büyük harfle yazılabilir; sitede isim düzeniyle gösterilir."
        />
        <TextField label="Kısa ad" required value={v.name} onChange={(x) => set('name', x)} placeholder="ör. Ozan" maxLength={60} hint="Yalnızca ilk ad — hero bölümü ve selamlamalar için." />
        <SlugField
          label="Slug (sayfa adresi)"
          required
          value={v.slug}
          onChange={(x) => set('slug', x)}
          source={v.fullName}
          prefix="/"
          checkAvailable={checkSlug}
        />
        <fieldset className="a-fieldset">
          <legend className="a-label">
            Görev / ünvan <span className="a-req">*</span>
          </legend>
          <div className="a-segmented" role="group" aria-label="Görev / ünvan">
            {ARTIST_ROLES.map((role) => {
              const on = v.roles.includes(role);
              return (
                <button
                  key={role}
                  type="button"
                  className={`a-segmented__opt ${on ? 'is-on' : ''}`}
                  aria-pressed={on}
                  onClick={() => toggleRole(role)}
                >
                  {on ? <Icon name="check" size={14} /> : null}
                  {ARTIST_ROLE_STUDIO_LABELS[role]}
                </button>
              );
            })}
          </div>
          <p className="a-hint">Birden fazla seçilebilir. AI işlerin künyesinde ilgili seçici bu göreve göre listeler.</p>
        </fieldset>
      </EditorSection>

      <EditorSection index="02" title="Kapak görseli">
        <ImageGrid
          label="Kapak"
          value={v.preview ? [v.preview] : []}
          onChange={(x) => set('preview', x[0] ?? null)}
          max={1}
          hint="Portfolyolar listesinde ve sosyal paylaşımlarda kullanılır; dikey (2:3) önerilir. Değiştirmek için önce mevcut görseli kaldırın."
        />
      </EditorSection>

      <EditorSection index="03" title="Portfolyo görselleri">
        <ImageGrid
          label="Görseller"
          value={v.portfolioImages}
          onChange={(x) => set('portfolioImages', x)}
          max={500}
          hint="Detay sayfasındaki ızgara. Sürükleyin ya da oklarla sıralayın. Seçili İşler bu görsellerden seçilir."
        />
      </EditorSection>
    </EditorLayout>
  );
}
