import type { Metadata, Viewport } from 'next'
import { BRAND } from '../lib/branding'
import './globals.css'
import './brand.css'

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
  document.documentElement.dataset.navLayout=localStorage.getItem('cophub.beta.nav-layout')==='five'?'five':'four';
  var s=JSON.parse(localStorage.getItem('ksa.settings')||'null');
  var t=s&&s.theme?s.theme:'dark';
  var dark=t==='dark'||(t==='system'&&matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme=dark?'dark':'light';
  if(s&&s.size) document.documentElement.dataset.size=s.size;
  document.documentElement.style.backgroundColor=dark?'${BRAND.pwa.backgroundColor}':'${BRAND.colors.lightBg}';
  var syncVp=function(){try{var vv=window.visualViewport;var h=vv?vv.height:window.innerHeight;var top=vv?vv.offsetTop:0;var b=window.innerHeight-h-top;var r=document.documentElement;r.style.setProperty('--app-height',Math.round(Math.max(0,h))+'px');r.style.setProperty('--app-offset-top',Math.round(top)+'px');r.style.setProperty('--app-bottom-offset',Math.round(b)+'px')}catch(e){}};
  syncVp();window.addEventListener('resize',syncVp);window.addEventListener('orientationchange',syncVp);if(window.visualViewport){window.visualViewport.addEventListener('resize',syncVp);window.visualViewport.addEventListener('scroll',syncVp)}
}catch(e){}})();`

const viewportDiagnostic = `(function(){
var history=[], panel, probe, last='';
function sample(reason){
 var nav=document.querySelector('.app-tabbar'), shell=document.querySelector('.app-shell'), main=document.querySelector('.app-main');
 if(!nav||!shell)return;
 if(!probe){probe=document.createElement('div');probe.style.cssText='position:fixed;visibility:hidden;pointer-events:none;padding-bottom:env(safe-area-inset-bottom);height:100lvh;width:1px';document.body.appendChild(probe)}
 var v=window.visualViewport,r=nav.getBoundingClientRect(),s=shell.getBoundingClientRect(),cs=getComputedStyle(nav);
 var data={build:'viewport-diag-02',screen:[screen.width,screen.height],dpr:devicePixelRatio,standalone:!!navigator.standalone,inner:[innerWidth,innerHeight],root:document.documentElement.clientHeight,visual:v?[v.height,v.offsetTop,v.scale]:null,large:probe.getBoundingClientRect().height,safe:getComputedStyle(probe).paddingBottom,shell:[s.top,s.bottom,s.height],nav:[r.top,r.bottom,r.height],padding:cs.paddingBottom,position:cs.position,hidden:nav.dataset.hidden,main:main?main.getBoundingClientRect().bottom:null,scroll:scrollY};
 var str=JSON.stringify(data);if(str!==last){last=str;history.push({reason:reason,data:data});if(history.length>30)history.shift()}
 if(!panel){panel=document.createElement('button');panel.type='button';panel.style.cssText='position:fixed;top:calc(env(safe-area-inset-top) + 2px);right:4px;z-index:9999;font:11px monospace;background:#ffe082;color:#111;padding:5px;border-radius:5px';panel.textContent='Layout diagnostic';panel.onclick=function(){sample('manual');var report=JSON.stringify(history,null,2);if(navigator.clipboard){navigator.clipboard.writeText(report).then(function(){panel.textContent='Copied diagnostic'},function(){prompt('Copy diagnostic',report)})}else prompt('Copy diagnostic',report)};document.body.appendChild(panel)}
}
function queue(e){requestAnimationFrame(function(){sample(e.type)})}
document.addEventListener('DOMContentLoaded',function(){sample('launch');[100,500,1500,3000].forEach(function(t){setTimeout(function(){sample('startup '+t)},t)});document.addEventListener('click',function(){setTimeout(function(){sample('tap')},100)},true);new MutationObserver(function(){sample('layout')}).observe(document.body,{childList:true,subtree:true})});
window.addEventListener('resize',queue);window.addEventListener('pageshow',queue);if(window.visualViewport){visualViewport.addEventListener('resize',queue);visualViewport.addEventListener('scroll',queue)}
})();`

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark" style={{ backgroundColor: BRAND.pwa.backgroundColor }}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeBoot }} />
      </head>
      <body className="min-h-dvh antialiased">{children}<script dangerouslySetInnerHTML={{ __html: viewportDiagnostic }} /></body>
    </html>
  )
}
