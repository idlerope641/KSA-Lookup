export function shouldShowCitationBasket(input: { tab?: string; screen?: string; hasCharges?: boolean; keyboardOpen?: boolean }): boolean
export function shouldShowInstallBanner(input: { standalone?: boolean; dismissed?: boolean; keyboardOpen?: boolean; showCitationBasket?: boolean }): boolean
export function chooseChargeGroupIndex(groupLengths: number[], activeGroup?: number | null, maxPerGroup?: number): number
export function findChargeLocation(groups: any[][], key: string, keyOf: (value: any) => string): { groupIndex: number; chargeIndex: number } | null
export function needsScrollIntoView(input: { elementTop: number; elementBottom: number; viewportOffsetTop?: number; viewportHeight: number; marginTop?: number; marginBottom?: number }): boolean
export function scrollDeltaForVisibility(input: { elementTop: number; elementBottom: number; viewportOffsetTop?: number; viewportHeight: number; marginTop?: number; marginBottom?: number }): number
