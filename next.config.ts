import type { NextConfig } from 'next'

// Static export: the whole app ships as files, so it runs offline and can be
// hosted on Pages.
const nextConfig: NextConfig = {
  output: 'export',
  trailingSlash: true,
  images: { unoptimized: true },
  // tsc is pathologically slow on this JSON payload; check it separately.
  typescript: { ignoreBuildErrors: true },
  // Served from a sub-path on Pages, so assets must carry it.
  basePath: '/KSA-Lookup',
  assetPrefix: '/KSA-Lookup',
}

export default nextConfig
