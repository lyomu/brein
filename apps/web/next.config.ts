import path from 'node:path';
import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // The design system ships TypeScript source; Next compiles it.
  transpilePackages: ['@company-brain/design-system', '@company-brain/api-client'],
  // Self-contained server bundle for the Docker image (apps/web/Dockerfile).
  output: 'standalone',
  outputFileTracingRoot: path.join(import.meta.dirname, '../..'),
  // Keep the dev badge off the rail's account button in the bottom-left.
  devIndicators: { position: 'bottom-right' },
  // Do not announce the framework.
  poweredByHeader: false,
  // Customers became CRM (ADR 0047); old links and bookmarks keep the rest of their path.
  async redirects() {
    return [{ source: '/operations/customers/:path*', destination: '/operations/crm/:path*', permanent: true }];
  },
  // Browser hardening on every page (release gate p6-12, ADR 0035). A full script-src policy needs
  // per-request nonces and is listed as remaining work in docs/security-review.md.
  async headers() {
    const headers: { key: string; value: string }[] = [
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'X-Frame-Options', value: 'DENY' },
      { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
      { key: 'Permissions-Policy', value: 'camera=(), microphone=(self), geolocation=(), payment=()' },
      { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
      { key: 'Content-Security-Policy', value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'" },
    ];
    // Strict-Transport-Security belongs on the HTTPS proxy in front (it is build-time here); see docs/security-review.md.
    return [{ source: '/:path*', headers }];
  },
};

export default nextConfig;
