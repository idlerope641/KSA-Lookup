export const PHOTO_ADMIN_PAGE_SIZE: number
export function adminPhotoImprint(photo: any): string
export function adminPhotoLabelerChanged(photo: any): boolean
export function adminPhotoLicenseStatus(photo: any): string
export function adminPhotoHaystack(photo: any): string
export function photoMatchesAdminQuery(photo: any, query: string): boolean
export function photoMatchesAdminFilters(photo: any, filters?: { query?: string; provider?: string; schedule?: string; status?: string }): boolean
export function filterAdminPhotos(photos: any[], filters?: { query?: string; provider?: string; schedule?: string; status?: string }): any[]
export function paginateAdminPhotos(photos: any[], requestedPage?: number, pageSize?: number): { page: number; pageSize: number; pages: number; total: number; start: number; end: number; items: any[] }
export function buildAdminPhotoRows(catalog: any): any[]
