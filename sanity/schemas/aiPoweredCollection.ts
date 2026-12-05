import { defineArrayMember, defineField, defineType } from 'sanity';
import { RobotIcon } from '@sanity/icons';
import { AiPoweredWorksInput } from '../components/AiPoweredWorksInput';
import { PortfolioImagesInput } from '../components/PortfolioImagesInput';
import { slugifyTr } from '../lib/slugify';
import { hasRoleFilter } from '@/lib/artistRoles';

// ARCHIVED: replaced by one "aiWork" document per work. Kept registered
// (read-only) because scripts/migrate-ai-works-to-documents.mjs reads it and
// lib/sanity.aiPowered.ts falls back to it until the migration has run.
export const aiPoweredCollection = defineType({
  name: 'aiPoweredCollection',
  title: 'AI Powered Çalışmalar (arşiv)',
  type: 'document',
  icon: RobotIcon,
  readOnly: true,
  description:
    'Arşivlendi — bu liste artık düzenlenmiyor. AI işleri "AI Çalışmalar" bölümünde her iş ayrı bir belge olarak yönetilir.',
  fields: [
    defineField({
      name: 'works',
      title: 'Çalışmalar',
      description:
        '/ai-powered sayfasında gösterilen AI destekli işler. Sıralamayı sürükleyerek değiştirebilirsin.',
      type: 'array',
      options: {
        layout: 'grid',
        modal: { type: 'dialog', width: 5 },
      },
      of: [
        defineArrayMember({
          type: 'object',
          name: 'aiPoweredWork',
          title: 'Çalışma',
          groups: [
            { name: 'basic', title: 'Temel', default: true },
            { name: 'content', title: 'İçerik' },
            { name: 'credits', title: 'Künye & Sosyal' },
          ],
          fields: [
            defineField({
              group: 'basic',
              name: 'brand',
              title: 'Marka',
              type: 'string',
              description: 'Marka adı, örn. "PUMA"',
              validation: (Rule) => Rule.required(),
            }),
            defineField({
              group: 'basic',
              name: 'title',
              title: 'Başlık',
              type: 'string',
            }),
            defineField({
              group: 'basic',
              name: 'images',
              title: 'Görseller',
              description:
                'Projeye ait tüm görseller (ör. 5 fotoğraf). İlk sıradaki görsel liste ve kapakta kullanılır.',
              type: 'array',
              of: [{ type: 'image', options: { hotspot: true } }],
              components: {
                input: PortfolioImagesInput,
              },
              validation: (Rule) =>
                Rule.custom((images, context) => {
                  const parent = (context.parent ?? {}) as { image?: unknown };
                  if (Array.isArray(images) && images.length > 0) return true;
                  if (parent.image) return true;
                  return 'En az bir görsel ekleyin';
                }),
            }),
            defineField({
              group: 'basic',
              name: 'image',
              title: 'Görsel (eski — gizli)',
              type: 'image',
              options: { hotspot: true },
              hidden: true,
            }),
            defineField({
              group: 'basic',
              name: 'category',
              title: 'Tür',
              type: 'string',
              options: {
                list: [
                  { title: 'Tamamen YZ (Full AI)', value: 'fullAi' },
                  { title: 'Hibrit (Hybrid)', value: 'hybrid' },
                ],
                layout: 'radio',
              },
              initialValue: 'fullAi',
              validation: (Rule) => Rule.required(),
            }),
            defineField({
              group: 'basic',
              name: 'slug',
              title: 'Slug (detay sayfası URL)',
              type: 'slug',
              description: '/ai-powered/works/<slug> — başlık veya markadan otomatik üretilir.',
              options: {
                source: (doc, ctx) => {
                  const parent = (ctx.parent ?? {}) as { title?: string; brand?: string };
                  return parent.title || parent.brand || 'work';
                },
                maxLength: 80,
                slugify: slugifyTr,
                disableArrayWarning: true,
              },
              validation: (Rule) =>
                Rule.required().custom((slug, context) => {
                  const current = (slug as { current?: string } | undefined)?.current;
                  if (!current) return true;
                  const parentKey = (context.parent as { _key?: string } | undefined)?._key;
                  const works = ((context.document as { works?: unknown[] } | undefined)?.works ?? []) as {
                    _key?: string;
                    slug?: { current?: string };
                  }[];
                  const duplicate = works.some((w) => w._key !== parentKey && w.slug?.current === current);
                  return duplicate
                    ? 'Bu slug başka bir çalışmada da kullanılıyor — iki sayfa aynı adrese düşer. Farklı bir slug girin.'
                    : true;
                }),
            }),
            defineField({
              group: 'content',
              name: 'description',
              title: 'Açıklama',
              type: 'text',
              rows: 3,
            }),
            defineField({
              group: 'content',
              name: 'year',
              title: 'Yıl',
              type: 'number',
              validation: (Rule) => Rule.integer().min(2000).max(2100),
            }),
            defineField({
              group: 'content',
              name: 'agency',
              title: 'Ajans',
              type: 'string',
              description: 'Hangi ajansla çalışıldı? (opsiyonel)',
            }),
            defineField({
              group: 'content',
              name: 'tags',
              title: 'Etiketler',
              type: 'array',
              of: [{ type: 'string' }],
              options: { layout: 'tags' },
            }),
            defineField({
              group: 'content',
              name: 'imageAlt',
              title: 'Görsel Alt Metni',
              description:
                'Görseli görmeyen kullanıcılar (ekran okuyucu) ve Google için kısa açıklama, örn. "PUMA Speedcat — stüdyoda kırmızı ayakkabı". Boş bırakılırsa "Marka — Başlık" kullanılır.',
              type: 'string',
              validation: (Rule) => [
                Rule.max(160).warning('Alt metin 160 karakteri geçmesin.'),
                Rule.custom((value) =>
                  typeof value === 'string' && value.trim() ? true : 'Alt metin önerilir — erişilebilirlik ve SEO için.',
                ).warning(),
              ],
            }),
            defineField({
              group: 'credits',
              name: 'instagramUrl',
              title: 'Instagram Post URL',
              type: 'url',
              description: "Bu işin Instagram'daki post linki (opsiyonel).",
            }),
            defineField({
              group: 'credits',
              name: 'brandKey',
              title: 'Marka Anahtarı (otomatik)',
              type: 'string',
              // The site derives the filter key from the brand name, so works
              // that share a brand always group together. This manual field is
              // no longer read — hidden to avoid confusion.
              hidden: true,
              description: 'Filtre anahtarı marka adından otomatik üretilir.',
            }),
            defineField({
              group: 'credits',
              name: 'credits',
              title: 'Künye',
              type: 'object',
              description: 'Bu işte yer alan kişiler (opsiyonel).',
              options: { collapsible: true, collapsed: false },
              fields: [
                defineField({
                  name: 'photographers',
                  title: 'Fotoğrafçı',
                  type: 'array',
                  description:
                    'Bu iş için tek fotoğrafçı. Portfolyosu olanları referans olarak seçin.',
                  validation: (Rule) => Rule.max(1),
                  of: [
                    {
                      type: 'reference',
                      to: [{ type: 'photographer' }],
                      options: { filter: hasRoleFilter('PHOTOGRAPHER') },
                    },
                  ],
                }),
                defineField({
                  name: 'aiArtistProfiles',
                  title: 'AI Sanatçıları',
                  type: 'array',
                  description:
                    'Sitede portfolyosu olanları referans olarak seç — Görev / Ünvan\'ında "AI Artist" işaretli sanatçılar listelenir.',
                  of: [
                    {
                      type: 'reference',
                      to: [{ type: 'photographer' }],
                      options: { filter: hasRoleFilter('AI_ARTIST') },
                    },
                  ],
                }),
                defineField({
                  name: 'aiArtists',
                  title: 'Diğer AI Sanatçıları',
                  type: 'array',
                  description: 'Portfolyosu olmayan AI sanatçıları (genelde freelance — isim yeterli).',
                  of: [{ type: 'string' }],
                  options: { layout: 'tags' },
                }),
                defineField({
                  name: 'retouchers',
                  title: "Retoucher'lar",
                  type: 'array',
                  description: 'Sitede portfolyosu olanları referans olarak seç.',
                  of: [
                    {
                      type: 'reference',
                      to: [{ type: 'photographer' }],
                      options: { filter: hasRoleFilter('RETOUCHER') },
                    },
                  ],
                }),
              ],
            }),
          ],
          preview: {
            select: {
              brand: 'brand',
              title: 'title',
              category: 'category',
              year: 'year',
              cover: 'images.0',
              legacy: 'image',
            },
            prepare({ brand, title, category, year, cover, legacy }) {
              const meta = [category, year].filter(Boolean).join(' · ');
              return {
                title: brand || 'İsimsiz',
                subtitle: [title, meta].filter(Boolean).join('  —  ') || undefined,
                media: cover ?? legacy,
              };
            },
          },
        }),
      ],
      components: {
        input: AiPoweredWorksInput,
      },
    }),
  ],
  preview: {
    prepare() {
      return { title: 'AI Powered Çalışmalar (arşiv)', subtitle: 'Yerine "AI Çalışmalar" kullanılıyor' };
    },
  },
});
