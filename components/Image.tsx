'use client';

import NextImage, { type ImageProps } from 'next/image';

import { isSanityImageUrl, sanityImageLoader, sanityLqipUrl } from '@/lib/sanityImageLoader';

/**
 * Drop-in next/image that sends Sanity CDN URLs through Sanity's own resizer
 * instead of /_next/image. A Client Component, so Server Components can use it
 * without passing a loader function across the RSC boundary.
 */
export default function Image(props: ImageProps) {
  const { src } = props;
  if (typeof src === 'string' && isSanityImageUrl(src)) {
    // A first-screen photograph decodes slowly enough to read as a black box,
    // so the LCP candidates get a tiny blurred stand-in first. Lazy images
    // below the fold don't — a second request each would cost more than it buys.
    const isFirstScreen =
      props.priority === true || props.loading === 'eager' || props.fetchPriority === 'high';
    const placeholder =
      isFirstScreen && !props.placeholder && !props.blurDataURL
        ? { placeholder: 'blur' as const, blurDataURL: sanityLqipUrl(src) }
        : undefined;
    // Photography is the product: 85 unless a caller asks otherwise (Next's default is 75)
    return <NextImage loader={sanityImageLoader} quality={85} {...placeholder} {...props} />;
  }
  return <NextImage {...props} />;
}
