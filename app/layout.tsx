import type { Metadata, Viewport } from 'next'
import { BRAND } from '../lib/branding'
import './globals.css'
import './brand.css'

export const metadata: Metadata = {
  metadataBase: new URL(BRAND.domains.beta),
  applicationName: BRAND.productName,
  title: {
    default: BRAND.metaTitle,
    template: `%s · ${BRAND.productName}`,
  },
  description: BRAND.metaDescription,
  keywords: ['CopHub', 'Kansas law enforcement', 'K.S.A.', 'K.A.R.', 'statutes', 'court calendar', 'citations'],
  manifest: './manifest.webmanifest',
  appleWebApp: { capable: true, title: BRAND.productName, statusBarStyle: 'black-translucent' },
  icons: {
    icon: [
      { url: './icons/icon.svg', type: 'image/svg+xml' },
      { url: './icons/icon-192.png', sizes: '192x192', type: 'image/png' },
    ],
    apple: [{ url: './icons/icon-180.png', sizes: '180x180' }],
    shortcut: './icons/icon-192.png',
  },
  openGraph: {
    type: 'website',
    siteName: BRAND.displayName,
    title: BRAND.metaTitle,
    description: BRAND.metaDescription,
    url: BRAND.domains.beta,
    images: [{ url: './icons/social-card.png', width: 1200, height: 630, alt: `${BRAND.displayName} — ${BRAND.slogan}` }],
  },
  twitter: {
    card: 'summary_large_image',
    title: BRAND.metaTitle,
    description: BRAND.metaDescription,
    images: ['./icons/social-card.png'],
  },
}

export const viewport: Viewport = {
  themeColor: BRAND.pwa.themeColor,
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
}

const themeBoot = `(function(){try{
  var s=JSON.parse(localStorage.getItem('ksa.settings')||'null');
  var t=s&&s.theme?s.theme:'dark';
  var dark=t==='dark'||(t==='system'&&matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme=dark?'dark':'light';
  if(s&&s.size) document.documentElement.dataset.size=s.size;
  document.documentElement.style.backgroundColor=dark?'${BRAND.pwa.backgroundColor}':'${BRAND.colors.lightBg}';
}catch(e){}})();`

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark" style={{ backgroundColor: BRAND.pwa.backgroundColor }}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeBoot }} />
      </head>
      <body className="min-h-dvh bg-[#071426] text-slate-100 antialiased">{children}</body>
    </html>
  )
}
