import type { Metadata, Viewport } from 'next'
import './globals.css'

export const metadata: Metadata = {
  title: 'KSA Lookup',
  description: 'KSA Lookup — Atchison PD offence sheet and Kansas statutes, offline.',
  manifest: './manifest.webmanifest',
  appleWebApp: { capable: true, title: 'KSA Lookup', statusBarStyle: 'black-translucent' },
  icons: { icon: './icons/icon-192.png', apple: './icons/icon-180.png' },
}

export const viewport: Viewport = {
  themeColor: '#0b0f16',
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-dvh bg-[#0b0f16] text-slate-100 antialiased">{children}</body>
    </html>
  )
}
