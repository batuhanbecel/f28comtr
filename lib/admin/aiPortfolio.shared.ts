/** Client-safe AI portfolio types. */

export interface PortfolioItem {
  _id: string;
  /** Sanity asset id of the image ("image-<hash>-<w>x<h>-<ext>"). */
  assetRef: string;
  orderRank: string;
  tagIds: string[];
}

export interface PortfolioTag {
  _id: string;
  en: string;
  tr: string;
  count: number;
}

export const PORTFOLIO_MAX_BULK = 500;
