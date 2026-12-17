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
};

export default nextConfig;
