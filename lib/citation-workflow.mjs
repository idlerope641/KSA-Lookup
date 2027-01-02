// Pure citation-workflow decisions used by page.tsx and regression tests.
// Keeping these decisions pure makes it possible to prove the floating basket
// cannot render outside Lookup and that charge-group limits are preserved.

/** The floating citation basket only belongs to the Lookup workflow. */
export function shouldShowCitationBasket({ tab, screen = 'main', hasCharges, keyboardOpen = false } = {}) {
  return screen === 'main' && tab === 'lookup' && hasCharges === true && keyboardOpen !== true
}

/** Secondary floating install prompt should never compete with the keyboard or basket. */
export function shouldShowInstallBanner({ standalone, dismissed, keyboardOpen = false, showCitationBasket = false } = {}) {
  return standalone !== true && dismissed !== true && keyboardOpen !== true && showCitationBasket !== true
}

/**
 * Choose the charge group that receives a newly added violation.
 * The selected/active citation group is preferred when it has room; otherwise
 * the next group with room is used, or a new group is appended. Every group is
 * hard-capped at maxPerGroup (4). Duplicate checks happen before this call.
 */
export function chooseChargeGroupIndex(groupLengths, activeGroup = null, maxPerGroup = 4) {
  const lengths = Array.isArray(groupLengths) && groupLengths.length ? groupLengths.map((n) => Number(n) || 0) : [0]
  const preferred = Number.isInteger(activeGroup) && activeGroup >= 0 && activeGroup < lengths.length
    ? activeGroup
    : lengths.length - 1
  if (lengths[preferred] < maxPerGroup) return preferred
  for (let i = preferred + 1; i < lengths.length; i++) {
    if (lengths[i] < maxPerGroup) return i
  }
  return lengths.length
}

/** Find an existing charge by stable key across all groups (prevents duplicates). */
export function findChargeLocation(groups, key, keyOf) {
  if (!Array.isArray(groups) || typeof keyOf !== 'function') return null
  for (let groupIndex = 0; groupIndex < groups.length; groupIndex++) {
    const group = Array.isArray(groups[groupIndex]) ? groups[groupIndex] : []
    for (let chargeIndex = 0; chargeIndex < group.length; chargeIndex++) {
      if (keyOf(group[chargeIndex]) === key) return { groupIndex, chargeIndex }
    }
  }
  return null
}

/**
 * Whether the active element needs scrolling to stay visible inside the
 * visual viewport (accounting for an iOS Safari/standalone visual viewport
 * offset and a small breathing margin above the keyboard).
 */
export function needsScrollIntoView({ elementTop, elementBottom, viewportOffsetTop = 0, viewportHeight, marginTop = 12, marginBottom = 24 }) {
  if (!Number.isFinite(elementTop) || !Number.isFinite(elementBottom) || !Number.isFinite(viewportHeight)) return false
  const visibleTop = viewportOffsetTop + marginTop
  const visibleBottom = viewportOffsetTop + viewportHeight - marginBottom
  return elementTop < visibleTop || elementBottom > visibleBottom
}

/**
 * Signed scroll-container delta needed to bring an element inside the visual
 * viewport margins. Positive moves content upward (scrolling down). This is
 * intentionally based on the visual viewport, not the taller layout viewport
 * used by installed iOS PWAs when the software keyboard is open.
 */
export function scrollDeltaForVisibility({ elementTop, elementBottom, viewportOffsetTop = 0, viewportHeight, marginTop = 12, marginBottom = 24 }) {
  if (!needsScrollIntoView({ elementTop, elementBottom, viewportOffsetTop, viewportHeight, marginTop, marginBottom })) return 0
  const visibleTop = viewportOffsetTop + marginTop
  const visibleBottom = viewportOffsetTop + viewportHeight - marginBottom
  if (elementBottom > visibleBottom) return elementBottom - visibleBottom
  if (elementTop < visibleTop) return elementTop - visibleTop
  return 0
}
