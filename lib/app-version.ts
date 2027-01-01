// Centralized semantic application version and verified release history.
// Routine legal-database synchronization never changes appVersion; the build
// identifier and deployment date are generated automatically by stamp.mjs.
import meta from '../app-version.json'
import { APP_ENV } from './app-env'
import { formatDateTime, formatMonthDayYear } from './dates'

export type AppRelease = {
  version: string
  date: string
  title: string
  items: string[]
}

export type AppVersionMeta = {
  name: string
  version: string
  releaseDate: string
  releases: AppRelease[]
}

export const APP_META = meta as AppVersionMeta

export type RuntimeBuildInfo = {
  v?: string
  appVersion?: string
  appName?: string
  beta?: boolean
  builtAt?: string
  releaseDate?: string
}

export function isBetaDeployment(info?: RuntimeBuildInfo | null): boolean {
  if (info && typeof info.beta === 'boolean') return info.beta
  return APP_ENV === 'beta'
}

export function versionLabel(info?: RuntimeBuildInfo | null): string {
  const v = info?.appVersion || APP_META.version
  return `Version ${v}${isBetaDeployment(info) ? ' Beta' : ''}`
}

export function formatUpdateDate(iso?: string | null): string {
  if (!iso) return 'Not available offline'
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso.trim())) return formatMonthDayYear(iso)
  return formatDateTime(iso, { fallback: String(iso) })
}
