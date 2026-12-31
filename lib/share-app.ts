// Helpers shared by the Settings Share CopHub sheet and tests. No network calls
// are made here: everything uses the native Web Share API, clipboard or a
// local file download.
import { BRAND } from './branding'

export function appShareUrl(loc: Pick<Location, 'origin' | 'pathname'> & { hostname?: string } | undefined = typeof window !== 'undefined' ? window.location : undefined, baseUri?: string): string {
  try {
    const path = loc?.pathname ?? ''
    const origin = loc?.origin ?? ''
    const host = (loc as { hostname?: string } | undefined)?.hostname ?? ''
    if (host === 'beta.cophub.app') return `${BRAND.domains.beta}/`
    if (host === 'cophub.app' || host === 'www.cophub.app') return `${BRAND.domains.primary}/`
    if (path.startsWith('/KSA-Lookup-Beta')) return `${origin}/KSA-Lookup-Beta/`
    if (path.startsWith('/KSA-Lookup')) return `${origin}/KSA-Lookup/`
    if (baseUri) return new URL('./', baseUri).href
    return origin ? `${origin}/` : ''
  } catch {
    return ''
  }
}

export function appInstallInstructions(): string {
  return [
    'iPhone/iPad: Open the link in Safari, tap Share, then Add to Home Screen.',
    'Android: Open the link in Chrome, tap the menu (⋮), then Add to Home screen or Install app.',
  ].join('\n')
}

export function appShareIntro(): string {
  return BRAND.shareDescription
}

export function appShareMessage(url = appShareUrl()): string {
  return `${appShareIntro()}\n${url}\n\n${appInstallInstructions()}`
}

export function appSharePayload(url = appShareUrl()): ShareData {
  return {
    title: BRAND.displayName,
    text: `${appShareIntro()}\n\n${appInstallInstructions()}`,
    url,
  }
}

export function combinedShareMessage({
  url = appShareUrl(),
  fileName,
  departmentName,
  encrypted = false,
}: {
  url?: string
  fileName: string
  departmentName?: string
  encrypted?: boolean
}): string {
  const dept = departmentName ? `${departmentName} department profile` : 'department profile'
  const passwordNote = encrypted
    ? 'The attached profile is password protected. Use the separate password provided by the sharing officer.'
    : 'The attached profile is not password protected.'
  return [
    appShareIntro(),
    url,
    '',
    `Attached: ${dept} (${fileName}) with fine schedule, court costs, speeding brackets, school-zone penalties, local ordinances and department configuration.`,
    passwordNote,
    '',
    appInstallInstructions(),
    '',
    `After installing: choose "Import Department Profile" during first-run setup, or open Settings → Department Profile → Import Department Profile, select the attached file and confirm the preview. Imported profiles are independent copies and do not sync automatically.`,
  ].join('\n')
}

export async function copyText(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {}
  try {
    if (typeof document !== 'undefined') {
      const ta = document.createElement('textarea')
      ta.value = text
      ta.setAttribute('readonly', '')
      ta.style.position = 'fixed'
      ta.style.opacity = '0'
      document.body.appendChild(ta)
      ta.select()
      const ok = document.execCommand('copy')
      ta.remove()
      return ok
    }
  } catch {}
  return false
}

/** Native share with app URL + install instructions; clipboard fallback with the complete message. */
export async function shareAppOnly(): Promise<{ ok: boolean; mode: 'shared' | 'copied' | 'manual' | 'cancelled'; message: string; url: string }> {
  const url = appShareUrl()
  const full = appShareMessage(url)
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share(appSharePayload(url))
      return { ok: true, mode: 'shared', message: 'Shared with the device share sheet.', url }
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') {
        return { ok: false, mode: 'cancelled', message: 'Share cancelled. Nothing was sent.', url }
      }
    }
  }
  const copied = await copyText(full)
  if (copied) {
    return { ok: true, mode: 'copied', message: 'Share sheet unavailable — app link and installation instructions copied to the clipboard.', url }
  }
  return { ok: true, mode: 'manual', message: `Share sheet unavailable. Copy this link: ${url} — iPhone: Safari Share → Add to Home Screen. Android: Chrome menu → Add to Home screen.`, url }
}

export type CombinedShareResult = {
  ok: boolean
  mode: 'shared-combined' | 'fallback' | 'cancelled'
  message: string
  url: string
  fileName: string
  fallback?: { copied: boolean; file: 'shared' | 'downloaded' | 'cancelled' | 'failed' }
}

/**
 * Try to share the app link (as text, not a separate `url` member, because
 * browsers reject `url` together with `files`) and the department profile file
 * in one native share action. If the browser cannot share files together with
 * text, copy the complete invitation and share/download the profile file
 * separately, explaining the fallback to the user.
 */
export async function shareAppAndDepartment({
  profileFile,
  departmentName,
  encrypted,
  saveFile,
}: {
  profileFile: { fileName: string; content: string }
  departmentName?: string
  encrypted: boolean
  saveFile: (content: string, fileName: string) => Promise<'shared' | 'downloaded' | 'cancelled'>
}): Promise<CombinedShareResult> {
  const url = appShareUrl()
  const fileName = profileFile.fileName
  const text = combinedShareMessage({ url, fileName, departmentName, encrypted })
  let file: File | null = null
  try {
    if (typeof File !== 'undefined') file = new File([profileFile.content], fileName, { type: 'application/json' })
  } catch { file = null }

  if (file && typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    const payload: ShareData = { title: `${BRAND.displayName} — App & Department Profile`, text, files: [file] }
    let can = false
    try {
      can = typeof navigator.canShare === 'function' ? navigator.canShare(payload) : true
    } catch { can = false }
    if (can) {
      try {
        await navigator.share(payload)
        return { ok: true, mode: 'shared-combined', message: `Shared the app link, installation/import instructions and ${fileName} in one share.`, url, fileName }
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') {
          return { ok: false, mode: 'cancelled', message: 'Share cancelled. Nothing was sent.', url, fileName }
        }
        // Some browsers advertise file support but reject text + files. Fall back clearly.
      }
    }
  }

  const copied = await copyText(text)
  let fileResult: 'shared' | 'downloaded' | 'cancelled' | 'failed' = 'failed'
  try {
    fileResult = await saveFile(profileFile.content, fileName)
  } catch {
    fileResult = 'failed'
  }
  if (fileResult === 'cancelled') {
    return {
      ok: false,
      mode: 'cancelled',
      message: `File share was cancelled. ${copied ? 'The app invitation and import instructions were copied to the clipboard.' : 'No link was copied; copy the app link separately.'}`,
      url,
      fileName,
      fallback: { copied, file: fileResult },
    }
  }
  const fileMessage = fileResult === 'downloaded'
    ? `${fileName} was downloaded so you can attach it to a text or email.`
    : `The profile file was opened in a separate share sheet.`
  const linkMessage = copied
    ? 'The app link and install/import instructions were copied to the clipboard.'
    : 'Clipboard copy was unavailable; use the Copy App Link button below.'
  return {
    ok: fileResult === 'shared' || fileResult === 'downloaded' || copied,
    mode: 'fallback',
    message: `This device cannot share a link and file together in one action. ${linkMessage} ${fileMessage} Send both to the receiving officer.`,
    url,
    fileName,
    fallback: { copied, file: fileResult },
  }
}
