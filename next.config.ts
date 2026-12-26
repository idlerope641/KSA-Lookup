import type { NextConfig } from 'next'

// Static export: the whole app ships as files, so it runs offline and can be
// hosted on Pages.
const nextConfig: NextConfig = {
  output: 'export',
  trailingSlash: true,
  images: { unoptimized: true },
  // Served from a sub-path on Pages, so assets must carry it.
  basePath: '/ks-law',
  assetPrefix: '/ks-law',
}

export default nextConfig
