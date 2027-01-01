export function decodeIndex(index: unknown): import('./types').PillRecord[]
export function encodeRecords(records: unknown[], generatedAt: string): { schema: number; generatedAt: string; dictionary: string[]; records: unknown[] }
export function decodeRecordAt(index: unknown, rowIndex: number): import('./types').PillRecord
export const SCHEMA_VERSION: number
