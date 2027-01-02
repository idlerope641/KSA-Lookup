import type { Metadata, Viewport } from 'next'
import { BRAND } from '../lib/branding'
import './globals.css'
import './brand.css'
import './pill-identifier.css'
import './lookup-redesign.css'
import './pill-photo-viewer.css'
import './desktop.css'

export const metadata: Metadata = {
  metadataBase: new URL(BRAND.domains.beta),
  applicationName: BRAND.productName,
  title: {
    default: BRAND.metaTitle,
    template: `%s — ${BRAND.productName}`,
  },
  description: BRAND.metaDescription,
  keywords: ['CopHub', 'Kansas law enforcement', 'K.S.A.', 'K.A.R.', 'statutes', 'court calendar', 'citations'],
  manifest: './manifest.webmanifest',
  appleWebApp: { capable: true, title: BRAND.productName, statusBarStyle: 'black-translucent' },
  icons: {
    icon: [
      { url: './icons/cophub-icon.svg', type: 'image/svg+xml' },
      { url: './icons/cophub-favicon-32.png', sizes: '32x32', type: 'image/png' },
      { url: './icons/cophub-192.png', sizes: '192x192', type: 'image/png' },
    ],
    apple: [{ url: './icons/cophub-180.png', sizes: '180x180', type: 'image/png' }],
    shortcut: './icons/cophub-192.png',
  },
  openGraph: {
    type: 'website',
    siteName: BRAND.displayName,
    title: BRAND.metaTitle,
    description: BRAND.metaDescription,
    url: BRAND.domains.beta,
    images: [{ url: './icons/cophub-social-card.png', width: 1200, height: 630, alt: `${BRAND.displayName} — ${BRAND.slogan}` }],
  },
  twitter: {
    card: 'summary_large_image',
    title: BRAND.metaTitle,
    description: BRAND.metaDescription,
    images: ['./icons/cophub-social-card.png'],
  },
}

export const viewport: Viewport = {
  themeColor: BRAND.pwa.themeColor,
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
}

const themeBoot = `(function(){try{
  localStorage.removeItem('cophub.beta.nav-layout');
  delete document.documentElement.dataset.navLayout;
  var s=JSON.parse(localStorage.getItem('ksa.settings')||'null');
  var t=s&&s.theme?s.theme:'dark';
  var dark=t==='dark'||(t==='system'&&matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme=dark?'dark':'light';
  if(s&&s.size) document.documentElement.dataset.size=s.size;
  document.documentElement.style.backgroundColor=dark?'${BRAND.pwa.backgroundColor}':'${BRAND.colors.lightBg}';
  var syncVp=function(){try{var vv=window.visualViewport;var h=vv?vv.height:window.innerHeight;var top=vv?vv.offsetTop:0;var b=window.innerHeight-h-top;var r=document.documentElement;r.style.setProperty('--app-height',Math.round(Math.max(0,h))+'px');r.style.setProperty('--app-offset-top',Math.round(top)+'px');r.style.setProperty('--app-bottom-offset',Math.round(b)+'px')}catch(e){}};
  syncVp();window.addEventListener('resize',syncVp);window.addEventListener('orientationchange',syncVp);if(window.visualViewport){window.visualViewport.addEventListener('resize',syncVp);window.visualViewport.addEventListener('scroll',syncVp)}
}catch(e){}})();`

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark" style={{ backgroundColor: BRAND.pwa.backgroundColor }}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeBoot }} />
      </head>
      <body className="min-h-dvh antialiased">{children}</body>
    </html>
  )
}
