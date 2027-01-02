// Pure desktop/PWA helpers shared by the app shell and regression tests.
// No browser globals so these can be unit-checked in Node.

export function isMobileUserAgent(ua = '') {
  return /Android|iPhone|iPad|iPod|Mobile|Windows Phone/i.test(String(ua || ''))
}

/**
 * Install guidance for the dismissible first-run banner. Mobile keeps the
 * existing Home Screen instructions; desktop browsers get instructions that
 * match their own install flow (including Safari's Add to Dock on macOS).
 */
export function installBannerCopy(ua = '') {
  const agent = String(ua || '')
  if (isMobileUserAgent(agent)) {
    return {
      title: 'Add CopHub to your Home Screen',
      body: 'Tap Share, then Add to Home Screen. It opens full screen and searches offline.',
      steps: 'Tap Share, then Add to Home Screen.',
    }
  }
  const isMac = /Macintosh|Mac OS X/i.test(agent)
  const isSafari = isMac && /Safari\//i.test(agent) && !/Chrome|Chromium|CriOS|Edg|OPR|Firefox|FxiOS/i.test(agent)
  const isFirefox = /Firefox\//i.test(agent) && !/Seafox|FxiOS/i.test(agent)
  const isChromium = /Chrome\/|Chromium\/|Edg\//i.test(agent) && !/OPR\//i.test(agent)
  if (isSafari) {
    return {
      title: 'Add CopHub to your Dock',
      body: 'In Safari, choose File → Add to Dock (macOS Sonoma or later). It opens like an app and searches offline.',
      steps: 'Safari: File → Add to Dock (macOS Sonoma or later).',
    }
  }
  if (isFirefox) {
    return {
      title: 'Install CopHub for desktop',
      body: 'Firefox does not install web apps directly. Use Chrome, Edge, or Safari (Add to Dock), or keep CopHub open in a tab. It searches offline after first load.',
      steps: 'Firefox does not install web apps directly; use Chrome, Edge, or Safari Add to Dock, or keep CopHub open in a tab.',
    }
  }
  if (isChromium) {
    return {
      title: 'Install CopHub on this computer',
      body: 'Use the install icon in the address bar, or open the browser menu and choose Install CopHub. It opens in its own window and searches offline.',
      steps: 'Chrome or Edge (Windows/macOS): use the install icon in the address bar, or browser menu → Install CopHub.',
    }
  }
  return {
    title: 'Install CopHub on this computer',
    body: 'Use your browser’s install or Add to Dock option, or keep CopHub open in a tab. It searches offline after first load.',
    steps: 'Use your browser’s install or Add to Dock option, or keep CopHub open in a tab.',
  }
}

/** Static desktop install reference shown in Settings without prompting. */
export const DESKTOP_INSTALL_GUIDE = [
  'Windows / macOS Chrome or Edge: use the install icon in the address bar, or the browser menu → Install CopHub.',
  'macOS Safari (Sonoma or later): File → Add to Dock.',
  'Firefox desktop: install is not supported; use Chrome, Edge, or Safari Add to Dock, or keep CopHub open in a tab.',
]
