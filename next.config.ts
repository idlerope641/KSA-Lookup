import type { NextConfig } from 'next'

// Served from a sub-path on Pages, so assets must carry it. The isolated beta
// build overrides this with NEXT_PUBLIC_BASE_PATH=/KSA-Lookup-Beta; production
// keeps the default /KSA-Lookup.
const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? '/KSA-Lookup'

// Static export: the whole app ships as files, so it runs offline and can be
// hosted on Pages.
const nextConfig: NextConfig = {
  output: 'export',
  trailingSlash: true,
  images: { unoptimized: true },
  // tsc is pathologically slow on this JSON payload; check it separately.
  typescript: { ignoreBuildErrors: true },
  basePath,
  assetPrefix: basePath || undefined,
}

export default nextConfig
