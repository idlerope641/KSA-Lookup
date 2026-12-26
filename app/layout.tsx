import type { Metadata, Viewport } from 'next'
import './globals.css'

export const metadata: Metadata = {
  title: 'KSA Lookup',
  description: 'KSA Lookup — Atchison PD offense sheet and Kansas statutes, offline.',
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


const themeBoot = `(function(){try{
  var s=JSON.parse(localStorage.getItem('ksa.settings')||'null');
  var t=s&&s.theme?s.theme:'dark';
  var dark=t==='dark'||(t==='system'&&matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme=dark?'dark':'light';
  if(s&&s.size) document.documentElement.dataset.size=s.size;
  document.documentElement.style.backgroundColor=dark?'#0b0f16':'#eef1f6';
}catch(e){}})();`

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark" style={{ backgroundColor: '#0b0f16' }}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeBoot }} />
      </head>
      <body className="min-h-dvh bg-[#0b0f16] text-slate-100 antialiased">{children}</body>
    </html>
  )
}
