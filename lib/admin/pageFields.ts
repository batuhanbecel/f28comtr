/**
 * Typed field config for the "Sayfa Metinleri" and "Site Görselleri" modules,
 * hand-derived from sanity/schemas/*PageCopy.ts and siteAssets.ts. Client-safe:
 * the editor renders from it, the server actions sanitize with it.
 *
 * Left out on purpose: hidden legacy fields and the fields owned by the
 * Seçili İşler module (selectedWorks, hero "works", aiSceneItems).
 */

import { randomKey } from './image';
import { sanitizeImage } from './sanitize';
import type { AdminImage } from './types';

export type PageFieldType =
  | 'localizedString'
  | 'localizedText'
  | 'string'
  | 'text'
  | 'url'
  | 'number'
  | 'image'
  | 'images'
  | 'string[]'
  | 'localizedString[]'
  | 'object'
  | 'repeater';

export interface PageField {
  name: string;
  title: string;
  description?: string;
  type: PageFieldType;
  /** Top-level only: id of a group from PageDocConfig.groups. */
  group?: string;
  /** object / repeater: member fields. */
  fields?: PageField[];
  /** repeater: _type of each array item. */
  itemType?: string;
  /** repeater: label for the add button / item heading. */
  itemLabel?: string;
  /** images: most the list may hold. */
  max?: number;
  /** images: each one carries its own alt text. */
  withAlt?: boolean;
}

export interface PageGroup {
  id: string;
  title: string;
}

export interface PageDocConfig {
  type: string;
  title: string;
  intro: string;
  /** Public path to open from the editor's "Önizle" button. */
  previewHref: string;
  groups: PageGroup[];
  fields: PageField[];
}

const ls = (name: string, title: string, group?: string, description?: string): PageField => ({
  name,
  title,
  type: 'localizedString',
  group,
  description,
});
const lt = (name: string, title: string, group?: string, description?: string): PageField => ({
  name,
  title,
  type: 'localizedText',
  group,
  description,
});
const obj = (name: string, title: string, group: string, fields: PageField[], description?: string): PageField => ({
  name,
  title,
  type: 'object',
  group,
  fields,
  description,
});
const seoField = (): PageField =>
  obj('seo', 'SEO', 'seo', [ls('title', 'Başlık'), lt('description', 'Açıklama')]);

const HOME: PageDocConfig = {
  type: 'homeV2PageCopy',
  title: 'Anasayfa',
  intro: 'Hero, öne çıkan işler, sanatçılar, AI sahnesi ve müşteri bölümlerinin metinleri.',
  previewHref: '/',
  groups: [
    { id: 'hero', title: 'Hero' },
    { id: 'selectedWorks', title: 'Öne Çıkan İşler' },
    { id: 'artists', title: 'Sanatçılar' },
    { id: 'aiSplit', title: 'AI Sahnesi' },
    { id: 'other', title: 'Müşteriler' },
  ],
  fields: [
    ls('heroLabel', 'Hero etiketi', 'hero', 'Üst satır, örn. "İstanbul — 2008\'den Beri"'),
    ls('heroTitle', 'Hero başlığı', 'hero', 'Hero cümlesinin beyaz ilk kısmı, örn. "Prodüksiyonun en iyi hali".'),
    lt(
      'heroDescription',
      'Hero açıklaması',
      'hero',
      'Cümlenin devamı. İçindeki "fotoğrafçılık", "rötuş" ve "hibrit AI prodüksiyon" (EN: "photography", "retouch", "hybrid AI production") kelimeleri otomatik olarak ilgili sayfaya bağlanır.',
    ),

    ls('selectedWorksLabel', 'Bölüm etiketi', 'selectedWorks'),
    ls('selectedWorksHeading', 'Bölüm başlığı', 'selectedWorks'),
    ls('workTitleFallback', 'İş başlığı yedeği', 'selectedWorks', 'Öne çıkan işte başlık boşsa kullanılır.'),

    ls('artistsLabel', 'Sanatçılar etiketi', 'artists'),
    ls('artistsHeading', 'Sanatçılar başlığı', 'artists'),
    ls(
      'artistsIntro',
      'Sanatçılar açıklaması',
      'artists',
      'Başlığın sağındaki kısa cümle, örn. "Birlikte çalıştığımız fotoğrafçı ve retoucherlar".',
    ),
    ls('viewAllArtists', '"Tümünü gör" yazısı', 'artists'),

    ls('aiSceneLeft', 'Sahne — üst yazı', 'aiSplit', 'Kaydırınca büyüyen görselin üstündeki kısa cümle, örn. "Made with AI."'),
    ls('aiSceneRight', 'Sahne — alt yazı', 'aiSplit', 'Görselin altındaki kısa cümle, örn. "Finished by hand."'),
    ls('aiSplitLabel', 'AI bölüm etiketi', 'aiSplit'),
    ls('aiSplitTitle', 'AI bölüm başlığı', 'aiSplit'),
    lt('aiSplitBody', 'AI bölüm metni', 'aiSplit'),
    ls(
      'aiSplitCta',
      'AI buton yazısı',
      'aiSplit',
      'Sahnedeki beyaz buton, AI Powered Portfolyo sayfasına gider. Örn. "View portfolio" / "Portfolyoyu gör".',
    ),

    ls(
      'clientsMarqueeLabel',
      'Müşteriler etiketi',
      'other',
      'Logo duvarının üstündeki küçük etiket, örn. "Clients". Logolar Site Görselleri & Logolar bölümünden yönetilir.',
    ),
    ls('clientsHeading', 'Müşteriler başlığı', 'other', 'Örn. "Birlikte çalıştığımız markalar".'),
    lt('clientsIntro', 'Müşteriler açıklaması', 'other'),
  ],
};

const PRODUCTION: PageDocConfig = {
  type: 'productionPageCopy',
  title: 'Prodüksiyon sayfası',
  intro: 'Üst bölüm, projeler, hizmetler, süreç, çıktılar ve iş şeridi metinleri. Seçili işler listesi ayrı bölümde.',
  previewHref: '/production',
  groups: [
    { id: 'hero', title: 'Üst bölüm' },
    { id: 'projects', title: 'Projeler' },
    { id: 'services', title: 'Hizmetler' },
    { id: 'process', title: 'Süreç' },
    { id: 'deliverables', title: 'Çıktılar' },
    { id: 'team', title: 'İş şeridi' },
    { id: 'seo', title: 'SEO' },
  ],
  fields: [
    ls('sectionLabel', 'Bölüm etiketi', 'hero'),
    ls('heading', 'Başlık', 'hero'),
    lt('description', 'Açıklama', 'hero'),
    obj(
      'stats',
      'İstatistikler',
      'hero',
      [
        ls('projectsLabel', 'Projeler etiketi'),
        ls('brandsLabel', 'Markalar etiketi'),
        ls('sinceLabel', '"-den beri" etiketi'),
        { name: 'projectsValue', title: 'Proje sayısı (örn. 1000+)', type: 'string' },
        { name: 'brandsValue', title: 'Marka sayısı (örn. 150+)', type: 'string' },
        { name: 'sinceYear', title: 'Kuruluş yılı (örn. 2008)', type: 'string' },
      ],
      'Rakamlar "Hakkımızda" sayfasında gösterilir (proje, marka sayısı ve kuruluş yılı) — orada ayrı bir değer girilmediyse.',
    ),

    ls(
      'projectsLabel',
      'Projeler etiketi',
      'projects',
      'Proje ızgarasının üstündeki küçük etiket. Projeler "Prodüksiyon" bölümünden yönetilir.',
    ),
    ls('projectsHeading', 'Projeler başlığı', 'projects'),

    obj('services', 'Hizmetler bölümü', 'services', [
      ls('sectionLabel', 'Bölüm etiketi'),
      ls('heading', 'Başlık (örn. "WHAT WE DO")'),
      {
        name: 'items',
        title: 'Hizmet kartları',
        type: 'repeater',
        itemType: 'service',
        itemLabel: 'Hizmet',
        fields: [ls('title', 'Başlık'), lt('description', 'Açıklama')],
      },
    ]),

    obj('process', 'Süreç bölümü', 'process', [
      ls('sectionLabel', 'Bölüm etiketi'),
      ls('heading', 'Başlık (örn. "HOW WE WORK")'),
      {
        name: 'steps',
        title: 'Adımlar',
        type: 'repeater',
        itemType: 'processStep',
        itemLabel: 'Adım',
        fields: [ls('title', 'Başlık'), ls('sub', 'Alt başlık')],
      },
    ]),

    obj('deliverables', 'Çıktılar bölümü', 'deliverables', [
      ls('sectionLabel', 'Bölüm etiketi'),
      ls('heading', 'Başlık'),
      { name: 'items', title: 'Çıktı maddeleri', type: 'localizedString[]', itemLabel: 'Madde' },
    ]),

    obj(
      'team',
      'İş şeridi',
      'team',
      [ls('sectionLabel', 'Bölüm etiketi'), lt('description', 'Açıklama'), ls('cta', 'Buton yazısı')],
      'Sayfadaki kaydırılabilir iş şeridi: etiket, sağdaki kısa açıklama ve "portfolyolar" bağlantısı.',
    ),
    ls('marqueeLabel', 'İş şeridi başlığı', 'team', 'Örn. "Seçili prodüksiyon işleri".'),

    seoField(),
  ],
};

const AI_POWERED: PageDocConfig = {
  type: 'aiPoweredPageCopy',
  title: 'AI Powered sayfası',
  intro: 'AI Powered sayfasının üst bölümü, süreci ve filtre etiketleri.',
  previewHref: '/ai-powered',
  groups: [
    { id: 'hero', title: 'Üst bölüm' },
    { id: 'process', title: 'Süreç' },
    { id: 'filters', title: 'Filtreler' },
    { id: 'seo', title: 'SEO' },
  ],
  fields: [
    ls('sectionLabel', 'Bölüm etiketi', 'hero'),
    ls('heading', 'Başlık', 'hero'),
    lt('description', 'Açıklama', 'hero'),
    ls('worksLabel', 'Çalışma etiketi', 'hero'),
    obj('stats', 'İstatistikler', 'hero', [
      ls('projectsLabel', 'Projeler etiketi'),
      ls('brandsLabel', 'Markalar etiketi'),
      ls('sinceLabel', '"-den beri" etiketi'),
      { name: 'sinceYear', title: 'Kuruluş yılı', type: 'string' },
    ]),

    obj('process', 'Süreç bölümü', 'process', [
      ls('sectionLabel', 'Bölüm etiketi'),
      ls('heading', 'Başlık'),
      {
        name: 'steps',
        title: 'Adımlar',
        type: 'repeater',
        itemType: 'processStep',
        itemLabel: 'Adım',
        fields: [ls('title', 'Başlık'), ls('sub', 'Alt başlık')],
      },
    ]),

    obj(
      'filters',
      'Filtre etiketleri',
      'filters',
      [
        ls('brand', 'Marka etiketi'),
        ls('type', 'Tür etiketi'),
        ls('all', 'Tümü'),
        ls('allBrands', 'Tüm markalar'),
        ls('allTypes', 'Tüm türler'),
        ls('resultsSuffix', 'Sonuç soneki'),
        ls('empty', 'Boş durum mesajı'),
      ],
      'Tür adları (Tamamen YZ / Hibrit) koddan gelir, burada düzenlenmez.',
    ),

    seoField(),
  ],
};

const CONTACT: PageDocConfig = {
  type: 'contactPageCopy',
  title: 'İletişim sayfası',
  intro: 'İletişim sayfası, form etiketleri, iletişim bilgileri ve her sayfanın sonundaki çağrı.',
  previewHref: '/contact',
  groups: [
    { id: 'hero', title: 'Üst bölüm' },
    { id: 'channels', title: 'Kanallar' },
    { id: 'form', title: 'Form' },
    { id: 'info', title: 'İletişim bilgileri' },
    { id: 'footer', title: 'Footer çağrısı' },
    { id: 'seo', title: 'SEO' },
  ],
  fields: [
    ls('sectionLabel', 'Bölüm etiketi', 'hero'),
    ls('heading', 'Başlık', 'hero'),
    lt('description', 'Açıklama', 'hero'),

    ls('channelsLabel', 'Kanallar bölüm etiketi', 'channels'),
    ls('channelsHeading', 'Kanallar başlığı', 'channels'),
    ls('emailLabel', 'Email etiketi', 'channels'),
    ls('instagramLabel', 'Instagram etiketi', 'channels'),
    ls('linkedinLabel', 'LinkedIn etiketi', 'channels'),
    ls('addressLabel', 'Adres etiketi', 'channels'),

    ls('formLabel', 'Form bölüm etiketi', 'form'),
    ls('formHeading', 'Form başlığı', 'form'),
    obj('form', 'Form alan etiketleri', 'form', [
      ls('name', 'İsim'),
      ls('email', 'Email'),
      ls('subject', 'Konu'),
      ls('message', 'Mesaj'),
      ls('submit', 'Gönder butonu'),
      ls('sending', 'Gönderiliyor durumu'),
      ls('success', 'Başarı mesajı'),
      ls('error', 'Hata mesajı'),
      ls('required', 'Zorunlu alan mesajı'),
      ls('invalidEmail', 'Geçersiz email mesajı'),
      ls('fieldRequired', 'Boş alan mesajı', undefined, 'Her boş alanın altında gösterilir, örn. "Bu alan zorunludur."'),
      ls('rateLimited', 'Çok fazla mesaj uyarısı', undefined, 'Kısa sürede çok fazla gönderim yapılırsa gösterilir.'),
    ]),

    ls(
      'footerCtaLabel',
      'Footer etiketi',
      'footer',
      'Her sayfanın sonundaki büyük çağrının üstündeki küçük etiket, örn. "İletişime geçin".',
    ),
    ls(
      'footerCtaHeading',
      'Footer başlığı',
      'footer',
      'Örn. "Aklınızda bir proje mi var?" — altında e-posta adresi (İletişim bilgileri) gösterilir.',
    ),

    obj('info', 'İletişim bilgileri', 'info', [
      { name: 'email', title: 'Email', type: 'string' },
      { name: 'instagram', title: 'Instagram URL', type: 'url' },
      { name: 'linkedin', title: 'LinkedIn URL', type: 'url' },
      { name: 'address', title: 'Adres', type: 'string' },
      { name: 'city', title: 'Şehir', type: 'string' },
    ]),

    seoField(),
  ],
};

/** Mirrors sanity/schemas/aboutPageCopy.ts. Empty fields keep today's text (lib/aboutPage.shared.ts). */
const ABOUT: PageDocConfig = {
  type: 'aboutPageCopy',
  title: 'Hakkımızda sayfası',
  intro: 'Üst bölüm, rakamlar ve logo bölümlerinin metinleri. Boş alanlar sitedeki mevcut metni korur.',
  previewHref: '/about',
  groups: [
    { id: 'hero', title: 'Üst bölüm' },
    { id: 'stats', title: 'Rakamlar' },
    { id: 'brands', title: 'Markalar ve ajanslar' },
  ],
  fields: [
    ls('sectionLabel', 'Bölüm etiketi', 'hero', `Boşsa: "İstanbul — 2008'den Beri" / "Istanbul — Since 2008".`),
    ls('heading', 'Başlık', 'hero', 'Boşsa: "Prodüksiyon tutkumuz" / "Production is our life".'),
    lt('description', 'Açıklama', 'hero', 'Başlığın yanındaki giriş metni. Boşsa mevcut metin kullanılır.'),

    ls('statsLabel', 'Rakamlar etiketi', 'stats', `Boşsa: "2008'den beri" / "Since 2008".`),
    ls('statsHeading', 'Rakamlar başlığı', 'stats', 'Boşsa: "Rakamlarla stüdyo" / "The studio in numbers".'),
    obj(
      'stats',
      'Rakamlar',
      'stats',
      [
        { name: 'projectsValue', title: 'Proje sayısı (örn. 1000+)', type: 'string' },
        ls('projectsLabel', 'Proje etiketi'),
        { name: 'brandsValue', title: 'Marka sayısı (örn. 150+)', type: 'string' },
        ls('brandsLabel', 'Marka etiketi'),
        {
          name: 'artistsValue',
          title: 'Sanatçı sayısı',
          type: 'string',
          description: 'Boşsa yayındaki sanatçı sayısı otomatik gösterilir.',
        },
        ls('artistsLabel', 'Sanatçı etiketi', undefined, 'Boşsa: "Sanatçı" / "Artists".'),
        { name: 'sinceYear', title: 'Kuruluş yılı (örn. 2008)', type: 'string' },
        ls('sinceLabel', 'Kuruluş etiketi', undefined, 'Boşsa: "Kuruluş, İstanbul" / "Founded in Istanbul".'),
      ],
      'Boş bırakılan rakam ve etiketler Prodüksiyon sayfası → İstatistikler alanından gelir.',
    ),

    ls(
      'clientsLabel',
      'Müşteriler etiketi',
      'brands',
      'Boşsa: "Birlikte Çalıştıklarımız" / "Who We Work With". Logolar Site Görselleri & Logolar bölümünden yönetilir.',
    ),
    ls('clientsHeading', 'Müşteriler başlığı', 'brands', 'Boşsa: "Müşteriler" / "Clients".'),
    ls('partnersLabel', 'Ajanslar etiketi', 'brands', 'Boşsa: "İşbirlikleri" / "Collaborations".'),
    ls('partnersHeading', 'Ajanslar başlığı', 'brands', 'Boşsa: "Ortak ajanslar" / "Partner agencies".'),
  ],
};

export const PAGE_DOCS: PageDocConfig[] = [HOME, PRODUCTION, AI_POWERED, CONTACT, ABOUT];

/** Singleton _ids equal the _type (sanity/structure.ts). */
export function getPageDoc(type: string): PageDocConfig | undefined {
  return PAGE_DOCS.find((d) => d.type === type);
}

/** Rotating photographs behind transfer.f28.com.tr. */
export const TRANSFER_IMAGES_FIELD: PageField = {
  name: 'transferImages',
  title: 'Transfer arka planı',
  type: 'images',
  max: 10,
  withAlt: true,
  description:
    'Transfer sayfasının arkasında sırayla dönen fotoğraflar, en fazla 10. Yatay görseller en iyi sonucu verir. Alt metin, sağ altta imza olarak görünür (ör. “Sanatçı · Marka”). Boşsa Seçili İşler gösterilir.',
};

/** Site Görselleri & Logolar (singleton "siteAssets"). */
export const SITE_ASSETS_TYPE = 'siteAssets';
export const SITE_ASSETS_FIELDS: PageField[] = [
  {
    name: 'landingImages',
    title: 'Anasayfa görselleri',
    type: 'images',
    description:
      'Yedek hero görselleri: Anasayfa hero\'su "Anasayfa → Öne Çıkan İşler" listesinden gelir; bu görseller yalnızca o liste boşsa kullanılır.',
  },
  {
    name: 'logos',
    title: 'Logolar',
    type: 'object',
    fields: [
      {
        name: 'clients',
        title: 'Müşteri logoları',
        type: 'images',
        description: 'Hakkımızda sayfasında "Çalıştığımız markalar" bölümünde gösterilir.',
      },
      {
        name: 'partners',
        title: 'Ajans / iş ortağı logoları',
        type: 'images',
        description: 'Hakkımızda sayfasında ajans ve iş ortağı logoları.',
      },
      {
        name: 'f28',
        title: 'F/28 logoları',
        type: 'images',
        description: 'f/2.8 markasının farklı varyantları (favicon, siyah/beyaz, vs).',
      },
      {
        name: 'social',
        title: 'Sosyal medya ikonları',
        type: 'images',
        description: 'Instagram, LinkedIn vb. ikonlar.',
      },
    ],
  },
  TRANSFER_IMAGES_FIELD,
];

/* ── Sanitising (server actions receive untrusted JSON) ───────────────── */

const KEY_RE = /^[A-Za-z0-9_-]{1,64}$/;
const keyOf = (raw: unknown) => (typeof raw === 'string' && KEY_RE.test(raw) ? raw : randomKey());
const isObj = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

const cleanImage = (raw: unknown): AdminImage | undefined => sanitizeImage(raw) ?? undefined;

function cleanLocalized(raw: unknown, type: 'localizedString' | 'localizedText') {
  if (!isObj(raw)) return undefined;
  const max = type === 'localizedText' ? 5000 : 500;
  const out: Record<string, unknown> = { _type: type };
  let any = false;
  for (const l of ['en', 'tr'] as const) {
    const v = typeof raw[l] === 'string' ? (raw[l] as string).slice(0, max).trim() : '';
    if (v) {
      out[l] = v;
      any = true;
    }
  }
  return any ? out : undefined;
}

/** Clean one value; undefined means "empty — leave out / unset". */
export function cleanPageValue(field: PageField, raw: unknown): unknown {
  switch (field.type) {
    case 'localizedString':
    case 'localizedText':
      return cleanLocalized(raw, field.type);
    case 'string':
    case 'text': {
      if (typeof raw !== 'string') return undefined;
      const v = raw.slice(0, field.type === 'text' ? 5000 : 500).trim();
      return v || undefined;
    }
    case 'url': {
      if (typeof raw !== 'string') return undefined;
      const v = raw.trim().slice(0, 500);
      return /^https?:\/\//i.test(v) ? v : undefined;
    }
    case 'number':
      return typeof raw === 'number' && Number.isFinite(raw) ? raw : undefined;
    case 'image':
      return cleanImage(raw);
    case 'images': {
      if (!Array.isArray(raw)) return undefined;
      const list = raw
        .map((item) => {
          const img = cleanImage(item);
          const alt = field.withAlt && isObj(item) && typeof item.alt === 'string' ? item.alt.trim().slice(0, 160) : '';
          return img && alt ? { ...img, alt } : img;
        })
        .filter((x): x is AdminImage => Boolean(x))
        .slice(0, field.max ?? 200);
      return list.length ? list : undefined;
    }
    case 'string[]': {
      if (!Array.isArray(raw)) return undefined;
      const list = raw
        .filter((x): x is string => typeof x === 'string' && x.trim() !== '')
        .slice(0, 60)
        .map((x) => x.trim().slice(0, 200));
      return list.length ? list : undefined;
    }
    case 'localizedString[]': {
      if (!Array.isArray(raw)) return undefined;
      const list: unknown[] = [];
      for (const item of raw.slice(0, 60)) {
        const v = cleanLocalized(item, 'localizedString');
        if (v) list.push({ ...v, _key: keyOf(isObj(item) ? item._key : undefined) });
      }
      return list.length ? list : undefined;
    }
    case 'object': {
      if (!isObj(raw)) return undefined;
      const out: Record<string, unknown> = {};
      for (const f of field.fields ?? []) {
        const v = cleanPageValue(f, raw[f.name]);
        if (v !== undefined) out[f.name] = v;
      }
      return Object.keys(out).length ? out : undefined;
    }
    case 'repeater': {
      if (!Array.isArray(raw)) return undefined;
      const list: unknown[] = [];
      for (const item of raw.slice(0, 60)) {
        if (!isObj(item)) continue;
        const out: Record<string, unknown> = {};
        for (const f of field.fields ?? []) {
          const v = cleanPageValue(f, item[f.name]);
          if (v !== undefined) out[f.name] = v;
        }
        if (Object.keys(out).length === 0) continue;
        list.push({ _type: field.itemType, _key: keyOf(item._key), ...out });
      }
      return list.length ? list : undefined;
    }
  }
}

/** Whitelist + clean the top-level fields present in `input`; empty values become null (unset). */
export function sanitizePageFields(fields: PageField[], input: unknown): Record<string, unknown> {
  const src = isObj(input) ? input : {};
  const out: Record<string, unknown> = {};
  for (const f of fields) {
    if (!Object.prototype.hasOwnProperty.call(src, f.name)) continue;
    out[f.name] = cleanPageValue(f, src[f.name]) ?? null;
  }
  return out;
}

/** Editor form values: only the configured top-level fields of a document. */
export function pageFormValues(fields: PageField[], doc: Record<string, unknown> | null): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of fields) out[f.name] = doc?.[f.name] ?? null;
  return out;
}
