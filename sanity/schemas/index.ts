import type { SchemaTypeDefinition } from 'sanity';

import { localizedString, localizedText } from './_objects/localizedString';
import { photographer } from './photographer';
import { productionProject } from './productionProject';
import { aiPoweredCollection } from './aiPoweredCollection';
import { aiWork } from './aiWork';
import { aiPortfolioItem } from './aiPortfolioItem';
import { siteAssets } from './siteAssets';
import { productionPageCopy } from './productionPageCopy';
import { aiPoweredPageCopy } from './aiPoweredPageCopy';
import { contactPageCopy } from './contactPageCopy';
import { aboutPageCopy } from './aboutPageCopy';
import { homeV2PageCopy } from './homeV2PageCopy';
import { aiTag } from './aiTag';
import { seoOverride } from './seoOverride';
import { redirect } from './redirect';

export const schemaTypes: SchemaTypeDefinition[] = [
  localizedString,
  localizedText,
  photographer,
  productionProject,
  aiWork,
  aiPoweredCollection,
  aiPortfolioItem,
  aiTag,
  homeV2PageCopy,
  siteAssets,
  productionPageCopy,
  aiPoweredPageCopy,
  contactPageCopy,
  aboutPageCopy,
  seoOverride,
  redirect,
];
