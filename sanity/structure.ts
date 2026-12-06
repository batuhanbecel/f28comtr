import type { StructureResolver } from 'sanity/structure';
import { orderableDocumentListDeskItem } from '@sanity/orderable-document-list';
import { AiPortfolioGalleryDesk } from './components/AiPortfolioGalleryDesk';
import { StudioOverview } from './components/StudioOverview';
import {
  UsersIcon,
  RobotIcon,
  ImagesIcon,
  HomeIcon,
  ImageIcon,
  DesktopIcon,
  EarthGlobeIcon,
  ControlsIcon,
  ArchiveIcon,
  TagIcon,
  DashboardIcon,
  DocumentIcon,
  EnvelopeIcon,
  CaseIcon,
  ArrowRightIcon,
} from '@sanity/icons';

const SINGLETONS = new Set([
  'siteAssets',
  'aiPoweredCollection',
  'homeV2PageCopy',
  'productionPageCopy',
  'aiPoweredPageCopy',
  'contactPageCopy',
  'aboutPageCopy',
]);

/** Legacy single-document gallery — kept as a read-only archive, never offered for creation. */
const LEGACY_TYPES = new Set(['aiPoweredCollection']);

const singleDoc = (S: Parameters<StructureResolver>[0], type: string, title: string) =>
  S.document().schemaType(type).documentId(type).title(title);

/**
 * Desk order follows the site: overview, home, the AI works (drag-sortable,
 * one document each), AI portfolio, artists, production, page copy, media,
 * SEO — and the legacy archive last. List ids are stable — the overview links
 * to them (`sanatcilar`, `projeler`, `ai-powered;ai-portfolyo`, `seo`).
 */
export const structure: StructureResolver = (S, context) =>
  S.list()
    .title('f/2.8 Yönetim')
    .items([
      S.listItem()
        .id('genel-bakis')
        .title('Genel Bakış')
        .icon(DashboardIcon)
        .child(S.component().id('f28-overview').title('Genel Bakış').component(StudioOverview)),

      S.listItem()
        .id('anasayfa')
        .title('Anasayfa')
        .icon(HomeIcon)
        .child(
          S.document()
            .id('metinlerHomeV2')
            .schemaType('homeV2PageCopy')
            .documentId('homeV2PageCopy')
            .title('Anasayfa'),
        ),

      S.divider(),

      orderableDocumentListDeskItem({
        type: 'aiWork',
        id: 'ai-calismalar',
        title: 'AI Çalışmalar',
        icon: RobotIcon,
        S,
        context,
      }),

      S.listItem()
        .id('ai-powered')
        .title('AI Portfolyo')
        .icon(ImagesIcon)
        .child(
          S.list()
            .title('AI Portfolyo')
            .items([
              S.listItem()
                .id('ai-portfolyo')
                .title('Görseller')
                .icon(ImagesIcon)
                .child(
                  S.component()
                    .id('ai-portfolio-gallery')
                    .title('AI Portfolyo Görselleri')
                    .component(AiPortfolioGalleryDesk),
                ),
              S.listItem()
                .id('ai-etiketler')
                .title('Etiketler')
                .icon(TagIcon)
                .child(S.documentTypeList('aiTag').title('AI Portfolyo Etiketleri')),
            ]),
        ),

      orderableDocumentListDeskItem({
        type: 'photographer',
        id: 'sanatcilar',
        title: 'Sanatçılar',
        icon: UsersIcon,
        S,
        context,
      }),

      orderableDocumentListDeskItem({
        type: 'productionProject',
        id: 'projeler',
        title: 'Prodüksiyon İşleri',
        icon: CaseIcon,
        S,
        context,
      }),

      S.divider(),

      S.listItem()
        .id('sayfalar')
        .title('Sayfa Metinleri')
        .icon(DocumentIcon)
        .child(
          S.list()
            .title('Sayfa Metinleri')
            .items([
              S.listItem()
                .id('production')
                .title('Prodüksiyon')
                .icon(DesktopIcon)
                .child(singleDoc(S, 'productionPageCopy', 'Prodüksiyon Sayfası')),
              S.listItem()
                .id('ai-powered-sayfasi')
                .title('AI Powered')
                .icon(RobotIcon)
                .child(singleDoc(S, 'aiPoweredPageCopy', 'AI Powered Sayfası')),
              S.listItem()
                .id('iletisim')
                .title('İletişim')
                .icon(EnvelopeIcon)
                .child(singleDoc(S, 'contactPageCopy', 'İletişim Sayfası')),
              S.listItem()
                .id('hakkimizda')
                .title('Hakkımızda')
                .icon(UsersIcon)
                .child(singleDoc(S, 'aboutPageCopy', 'Hakkımızda Sayfası')),
            ]),
        ),

      S.listItem()
        .id('site-gorselleri')
        .title('Site Görselleri & Logolar')
        .icon(ImageIcon)
        .child(singleDoc(S, 'siteAssets', 'Site Görselleri & Logolar')),

      S.listItem()
        .id('seo')
        .title('SEO')
        .icon(EarthGlobeIcon)
        .child(S.documentTypeList('seoOverride').title('SEO Düzenlemeleri')),

      S.listItem()
        .id('yonlendirmeler')
        .title('Yönlendirmeler')
        .icon(ArrowRightIcon)
        .child(S.documentTypeList('redirect').title('Yönlendirmeler')),

      S.divider(),

      S.listItem()
        .id('arsiv')
        .title('Arşiv')
        .icon(ArchiveIcon)
        .child(
          S.list()
            .title('Arşiv')
            .items([
              S.listItem()
                .id('ai-calisma-arsivi')
                .title('Eski AI çalışma listesi')
                .icon(ControlsIcon)
                .child(singleDoc(S, 'aiPoweredCollection', 'Eski AI çalışma listesi (arşiv)')),
            ]),
        ),
    ]);

export const isSingleton = (type: string): boolean => SINGLETONS.has(type);

/** Types that exist only as an archive: hidden from every "create new" menu. */
export const isLegacyType = (type: string): boolean => LEGACY_TYPES.has(type);
