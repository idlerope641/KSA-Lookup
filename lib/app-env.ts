// Environment identity for browser storage. The production and beta sites are
// both served from idlerope641.github.io, so IndexedDB is shared unless every
// database name is namespaced by environment. The value is injected at build
// time by next.config.ts (production default, beta override), with the URL
// path as a second guard for client runtimes.
export type AppEnvironment = 'beta' | 'production'

const BUILD_ENV: AppEnvironment =
  process.env.NEXT_PUBLIC_APP_ENV === 'beta' ? 'beta' : 'production'

export function appEnvironmentFor(
  pathname: string,
  buildEnv: AppEnvironment = BUILD_ENV,
): AppEnvironment {
  return pathname === '/KSA-Lookup-Beta' || pathname.startsWith('/KSA-Lookup-Beta/')
    ? 'beta'
    : buildEnv
}

export const APP_ENV: AppEnvironment = appEnvironmentFor(
  typeof window === 'undefined' ? '' : window.location.pathname,
)

const CITATIONS_DB_NAMES: Record<AppEnvironment, string> = {
  beta: 'ksa-lookup-citations-beta',
  production: 'ksa-lookup-citations-prod',
}

/**
 * IndexedDB database for saved citation records. Beta and production must
 * never share a database because both sites live on the same origin.
 */
export const CITATIONS_DB_NAME = CITATIONS_DB_NAMES[APP_ENV]

export const CITATIONS_DB_VERSION = 1

export function citationsDbName(appEnv: AppEnvironment = APP_ENV): string {
  return CITATIONS_DB_NAMES[appEnv]
}
