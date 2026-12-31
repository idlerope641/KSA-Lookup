// Centralized commercial pricing configuration (draft for future launch).
// No purchase button or payment processing is enabled while billing is inactive.
export const PRICING = {
  currency: 'USD',
  free: { id: 'free', name: 'CopHub Free', price: 0, interval: null as 'month' | 'year' | null, features: 'Legal lookup, Cheat Sheet, Favorites, News, basic offline' },
  proMonthly: { id: 'pro_monthly', name: 'CopHub Pro Monthly', price: 1.99, interval: 'month' as const },
  proAnnual: { id: 'pro_annual', name: 'CopHub Pro Annual', price: 14.99, interval: 'year' as const },
  introductoryTrialDays: 30,
  billingEnabled: false,
} as const

export function formatPrice(amount: number, currency = PRICING.currency): string {
  try { return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(amount) } catch { return `$${amount.toFixed(2)}` }
}

export function planSummary(plan: 'free' | 'proMonthly' | 'proAnnual'): string {
  const p = PRICING[plan]
  if (plan === 'free') return `${p.name} — ${formatPrice(0)}`
  return `${p.name} — ${formatPrice(p.price)}/${p.interval === 'month' ? 'month' : 'year'}`
}
