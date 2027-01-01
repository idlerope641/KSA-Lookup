import type { PillEngine, PillRecord } from './types'
export function createPillSearch(records: PillRecord[]): PillEngine
export function normalizeText(value: unknown): string
export function normalizeImprint(value: unknown): { raw: string; compact: string; tokens: string[]; folded: string }
export function appearanceSignature(record: Partial<PillRecord> | null | undefined): string
