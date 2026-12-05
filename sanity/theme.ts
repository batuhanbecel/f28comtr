import { buildLegacyTheme } from 'sanity';

/**
 * f/2.8 Studio teması — sitenin "galeri" diliyle aynı: saf siyah zemin, yumuşak
 * beyaz tipografi, ince çizgiler ve tek, ölçülü vurgu (siteyle aynı: kırık beyaz).
 * Tüm vurgu rengi `STUDIO_ACCENT` tokenından gelir.
 *
 * NOT (kontrast): `buildLegacyTheme` birincil buton yazı rengini brand renginden
 * hesaplar; açık bir vurguyla yazı koyu çıkar (Yayınla düğmesi: koyu yazı, açık
 * zemin — sitenin CTA'sı gibi). studio.css ayrıca güvenlik ağı olarak zorlar.
 */

/** Tek vurgu tonu — studio.css içindeki `--f28-accent` ile aynı kalmalı. */
export const STUDIO_ACCENT = '#EDEDF0';

/** Studio karanlık şemaya zorlanır (bkz. StudioShell); değerler dark için ayarlı. */
const NEAR_BLACK = '#000000';
const PANEL_BG = '#0B0B0C';
const SOFT_WHITE = '#ECECEF';
const MUTED_GRAY = '#8A8A93';

export const studioTheme = buildLegacyTheme({
  '--black': NEAR_BLACK,
  '--white': '#F4F4F6',

  '--gray-base': MUTED_GRAY,
  '--gray': MUTED_GRAY,

  '--component-bg': PANEL_BG,
  '--component-text-color': SOFT_WHITE,

  // Marka / vurgu
  '--brand-primary': STUDIO_ACCENT,

  // Butonlar
  '--default-button-color': '#141416',
  '--default-button-primary-color': STUDIO_ACCENT,
  '--default-button-success-color': '#3AA76D',
  '--default-button-warning-color': '#D9A441',
  '--default-button-danger-color': '#D8503E',

  // Durum renkleri
  '--state-info-color': STUDIO_ACCENT,
  '--state-success-color': '#3AA76D',
  '--state-warning-color': '#D9A441',
  '--state-danger-color': '#D8503E',

  // Navigasyon (üst bar + workspace menüsü)
  '--main-navigation-color': NEAR_BLACK,
  '--main-navigation-color--inverted': SOFT_WHITE,

  '--focus-color': STUDIO_ACCENT,
});
