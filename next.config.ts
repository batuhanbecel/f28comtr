import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async redirects() {
    return [
      {
        source: '/ai-based',
        destination: '/ai-powered',
        permanent: true,
      },
      {
        source: '/ai-based/:path*',
        destination: '/ai-powered/:path*',
        permanent: true,
      },
      {
        source: '/generative-workflow',
        destination: '/ai-powered',
        permanent: true,
      },
      {
        source: '/generative-workflow/:path*',
        destination: '/ai-powered/:path*',
        permanent: true,
      },
      {
        // The works index never existed as a page; the grid lives at /ai-powered
        source: '/ai-powered/works',
        destination: '/ai-powered',
        permanent: true,
      },
      {
        source: '/ai-powered/work/:id',
        destination: '/ai-powered',
        permanent: false,
      },
      {
        source: '/portfolio/:id',
        destination: '/:id',
        permanent: true,
      },
    ];
  },
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          // Sanity Studio (same-origin under /studio) needs to embed the
          // site in its Presentation Tool iframe — SAMEORIGIN allows that.
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
          { key: 'Content-Security-Policy', value: "frame-ancestors 'self'" },
          { key: 'X-XSS-Protection', value: '1; mode=block' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
        ],
      },
      {
        source: '/studio/:path*',
        headers: [
          { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
        ],
      },
      {
        // Client preview links (/preview/<token>): the token is a bearer secret.
        // Cache-Control comes from force-dynamic (no-store) and cannot be set here for pages.
        source: '/preview/:path*',
        headers: [
          { key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' },
          { key: 'Referrer-Policy', value: 'no-referrer' },
        ],
      },
    ];
  },
  outputFileTracingExcludes: {
    '*': ['./public/**/*'],
  },
  images: {
    formats: ['image/avif', 'image/webp'],
    qualities: [75, 85, 90],
    deviceSizes: [640, 828, 1080, 1200, 1920, 2560, 3840],
    imageSizes: [16, 32, 48, 64, 96, 128, 256, 384],
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'cdn.sanity.io',
      },
    ],
  },
  compress: true,
  poweredByHeader: false,
  reactStrictMode: true,
  compiler: {
    // Keep console.error/warn in production so server failures reach the Vercel logs.
    removeConsole: process.env.NODE_ENV === 'production' ? { exclude: ['error', 'warn'] } : false,
  },
  experimental: {
    optimizePackageImports: ['next/image'],
    optimizeCss: true,
  },
};

export default nextConfig;
