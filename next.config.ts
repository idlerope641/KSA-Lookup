import type { NextConfig } from 'next'

// CopHub legacy GitHub Pages compatibility: old KSA Lookup beta/prod paths stay
// supported so existing bookmarks and storage namespaces keep working. The
// Cloudflare CopHub beta (beta.cophub.app) is built with
// NEXT_PUBLIC_DEPLOY_TARGET=cloudflare-beta and NEXT_PUBLIC_BASE_PATH="", which
// serves the app at the origin root with the beta environment marker.
const deployTarget = process.env.NEXT_PUBLIC_DEPLOY_TARGET ?? ''
const isCloudflareBeta = deployTarget === 'cloudflare-beta'
const basePath =
  process.env.NEXT_PUBLIC_BASE_PATH !== undefined
    ? process.env.NEXT_PUBLIC_BASE_PATH
    : isCloudflareBeta
      ? ''
      : '/KSA-Lookup'

// Browser storage (IndexedDB) is shared across the whole GitHub Pages origin,
// so beta and production need a build-time environment marker to pick separate
// database names. GitHub Pages beta uses /KSA-Lookup-Beta; the Cloudflare beta
// is a separate origin but is also marked beta so local data never mixes.
const appEnv =
  process.env.NEXT_PUBLIC_APP_ENV === 'beta' ||
  basePath.replace(/\/+$/, '') === '/KSA-Lookup-Beta' ||
  isCloudflareBeta
    ? 'beta'
    : 'production'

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
  env: {
    NEXT_PUBLIC_APP_ENV: appEnv,
    NEXT_PUBLIC_DEPLOY_TARGET: deployTarget || (appEnv === 'beta' ? 'github-pages-beta' : 'github-pages-production'),
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL ?? '',
    NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? '',
    NEXT_PUBLIC_ENTITLEMENT_PUBLIC_JWK: process.env.NEXT_PUBLIC_ENTITLEMENT_PUBLIC_JWK ?? '',
    NEXT_PUBLIC_R2_PUBLIC_BASE_URL: process.env.NEXT_PUBLIC_R2_PUBLIC_BASE_URL ?? '',
  },
}

export default nextConfig
