/** Client-safe AI portfolio types. */

import type { DocStatus } from './types';

export interface PortfolioItem {
  _id: string;
  /** Sanity asset id of the image ("image-<hash>-<w>x<h>-<ext>"). */
  assetRef: string;
  orderRank: string;
  tagIds: string[];
  /** published · draft (Studio-only, never published) · changed (published with a pending draft). */
  status: DocStatus;
}

export interface PortfolioTag {
  _id: string;
  en: string;
  tr: string;
  count: number;
}

export const PORTFOLIO_MAX_BULK = 500;
