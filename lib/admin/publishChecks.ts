import 'server-only';

import { seoPublishProblems } from '@/app/admin/(panel)/seo/data';

import { aiWorkPublishProblems } from './aiWorks';
import { artistPublishProblems } from './artistsAdmin';
import { productionPublishProblems } from './production';

/**
 * The per-type publish validator (required fields, slug / pageKey
 * uniqueness). Every publish path runs it before publishDocument: the
 * module editors, bulk publish and scheduled publishes. Types without
 * checks return [].
 */
export async function publishProblemsFor(type: string, id: string): Promise<string[]> {
  switch (type) {
    case 'aiWork':
      return aiWorkPublishProblems(id);
    case 'photographer':
      return artistPublishProblems(id);
    case 'productionProject':
      return productionPublishProblems(id);
    case 'seoOverride':
      return seoPublishProblems(id);
    default:
      return [];
  }
}
