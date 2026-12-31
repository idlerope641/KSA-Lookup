// Central CopHub™ brand configuration. User-facing strings, metadata, PWA
// assets and share text should read from here so future brand updates do not
// require sweeping changes across unrelated files.
//
// Internal compatibility namespaces (IndexedDB names, localStorage keys,
// backup kinds and entitlement issuer for already-issued tokens) intentionally
// retain the historical "ksa" prefix so existing GitHub Pages user data and
// encrypted backups continue to work without migration or data loss.
export const BRAND = {
  productName: 'CopHub',
  displayName: 'CopHub™',
  trademark: 'CopHub™',
  slogan: 'Your One-Stop Shop for Law Enforcement.',
  metaTitle: 'CopHub™ — Your One-Stop Shop for Law Enforcement',
  metaDescription:
    'CopHub™ — Your One-Stop Shop for Law Enforcement. Kansas statutes, regulations, case law, legislative news, citations, Court Calendar and offline tools for law enforcement.',
  shortDescription: 'Kansas law reference and officer productivity tools, offline-capable.',
  shareDescription: 'CopHub — Your One-Stop Shop for Law Enforcement. Kansas law reference for the field. Works offline after the first load.',
  welcomeTitle: 'Welcome to CopHub',
  legalDisclaimer:
    'CopHub is a legal reference and officer productivity tool for Kansas law enforcement, not legal advice. Verify the current official statute, regulation, court decision and local policy before enforcement or citation.',
  privacyBrandNote:
    'CopHub does not imply affiliation with any government agency or police department. CopHub is not an official government publication.',
  domains: {
    primary: 'https://cophub.app',
    beta: 'https://beta.cophub.app',
    www: 'https://www.cophub.app',
  },
  membership: {
    free: 'CopHub Free',
    pro: 'CopHub Pro',
    beta: 'Beta Tester',
    complimentary: 'Complimentary Pro',
  },
  pwa: {
    name: 'CopHub™',
    shortName: 'CopHub',
    themeColor: '#0b1f3a',
    backgroundColor: '#071426',
    lightThemeColor: '#f3f5f9',
  },
  colors: {
    navy: '#0b1f3a',
    navyDeep: '#071426',
    navyMid: '#123054',
    navyLight: '#1b4477',
    gold: '#d4a017',
    goldBright: '#f2b705',
    goldDeep: '#8a5a00',
    lightBg: '#f3f5f9',
    white: '#ffffff',
    onGold: '#071426',
  },
  // Internal storage/format namespace retained for existing users.
  storageNamespace: 'ksa',
  legacyBackupAppNames: ['KSA Lookup', 'CopHub'],
  issuer: 'cophub',
  entitlementAudience: 'CopHub',
} as const

export const BRAND_APP_TITLE = BRAND.displayName
export const BRAND_COPYRIGHT = `© ${new Date().getFullYear()} CopHub`
