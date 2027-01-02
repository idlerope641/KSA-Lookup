export const GAP_REASON_LABELS: Record<string, string>
export function gapReasonLabel(code: string): string
export function filterMissingQueue(entries: any[], filters?: { query?: string; reason?: string; priority?: string; schedule?: string }): any[]
export function missingQueueSummary(entries: any[]): { appearances: number; records: number; controlledAppearances: number; dailyMedMediaAppearances: number; adminReportedAppearances: number; reasons: Record<string, number>; priorities: Record<string, number> }
export function priorityBoostMap(queue: any): Map<string, number>
export function prioritizeRecords(records: any[], queue: any, priorityNdcs?: Map<string, number> | null): any[]
