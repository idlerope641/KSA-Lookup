export const PHOTO_DISCLAIMER: string
export const PHOTO_PRIVACY_NOTE: string
export const PHOTO_UNAVAILABLE: string
export const PHOTO_OFFLINE: string
export const PHOTO_POLICY_UNAVAILABLE: string
export type PhotoProvider = {
  id: string; name: string; approved: boolean; permissionStatus: string; permissionSummary: string;
  attribution: string; allowedImageHosts: string[]; allowedPageHosts: string[]; enabledByDefault: boolean;
  historicalReference?: boolean; contributorCredit?: string;
  infoUrl: string; blockedReason?: string;
}
export const PHOTO_PROVIDERS: readonly PhotoProvider[]
export const APPROVED_PHOTO_PROVIDER_IDS: string[]
export function getPhotoProvider(id: string): PhotoProvider | null
export function isApprovedPhotoProvider(id: string): boolean
export function photoHostAllowed(providerId: string, url: string, kind?: 'image' | 'page'): boolean
export type PillPhotoConfig = { schema: 1; enabled: boolean; providers: { wikimedia_nlm: boolean; github_nlm_pillbox: boolean }; disabledPhotoIds: string[]; updatedAt: string | null }
export function validatePhotoConfig(raw: unknown): PillPhotoConfig | null
export type PillPhotoView = { id: string; label: string; url: string; pageUrl: string | null; mime: string; width: number | null; height: number | null; bytes: number | null; attribution: string; license: 'Public domain'; licenseCode: 'pd'; artist: string; credit: string }
export type ResolvedPillPhoto = { id: string; photographId: string; productNdc: string; sourceProductNdc: string; provider: string; providerName: string; attribution: string; permissionStatus: string; historicalReference: boolean; confidence: string; continuityStatus: string; sourceDate: string; archiveDate: string; labelerChanged: boolean; matchFields: string[]; sharedPhotograph: boolean; relationship: Record<string, unknown> | null; provenance: { origin: string; sha256: string; nlmCreatedFile: string; splSubmittedFile?: string; [key: string]: unknown } | null; views: PillPhotoView[] }
export type PillPhotoCatalog = { schema: 1; generatedAt: string; verifiedAt: string; disclaimer: string; photos: unknown[]; associations?: unknown[]; stats: Record<string, unknown>; [key: string]: unknown }
export function validatePhotoCatalog(raw: unknown): PillPhotoCatalog | null
export function verifyPhotoAssociation(photo: any, record: any): boolean
export function verifySharedPhotoAssociation(association: any, sourcePhoto: any, record: any): boolean
export function resolveApprovedPhotos(input: { config: unknown; catalog: unknown; record: any }): { ok: boolean; reason: string; message: string; photos: ResolvedPillPhoto[]; config: PillPhotoConfig | null }
export function isPhotoReferenceDisabled(config: unknown, photoId: string): boolean
export function approvedProvidersSummary(): Array<{ id: string; name: string; approved: boolean; permissionStatus: string; permissionSummary: string; attribution: string; enabledByDefault: boolean; infoUrl: string; blockedReason: string }>
