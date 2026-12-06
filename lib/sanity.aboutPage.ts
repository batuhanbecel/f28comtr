import { ABOUT_PAGE_PROJECTION, type AboutPageDoc } from '@/lib/aboutPage.shared';
import { sanityFetch } from '@/lib/sanity.fetch';

/**
 * The "Hakkımızda" singleton (both languages). Draft-aware through sanityFetch.
 * Null when the document does not exist or the read fails — the page then
 * renders its built-in copy (lib/aboutPage.shared.ts → resolveAboutCopy).
 */
export async function getAboutPageDoc(): Promise<AboutPageDoc | null> {
  try {
    return await sanityFetch<AboutPageDoc | null>(`*[_id == "aboutPageCopy"][0]${ABOUT_PAGE_PROJECTION}`);
  } catch (error) {
    console.error('[CMS] getAboutPageDoc failed, using defaults:', error);
    return null;
  }
}
