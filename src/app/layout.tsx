import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import './globals.css';

export const metadata: Metadata = {
  title: 'Habb',
  description: 'Sdílené návyky, výzvy a chat pro dva.',
  manifest: '/manifest.json',
  icons: { icon: '/icons/icon-192.png', apple: '/icons/apple-touch-icon.png' },
  appleWebApp: { capable: true, title: 'Habb', statusBarStyle: 'black-translucent' },
  other: { 'apple-mobile-web-app-capable': 'yes' },
  formatDetection: { telephone: false },
  robots: { index: false },
};
export const viewport: Viewport = {
  width: 'device-width', initialScale: 1, viewportFit: 'cover', interactiveWidget: 'resizes-content', themeColor: '#0f3d30',
};

// Motiv se nastaví před prvním vykreslením, aby tmavý režim neproblikl bíle.
const theme = `try{var t=JSON.parse(localStorage.getItem('habb:theme'))}catch(e){}document.documentElement.dataset.theme=t==='light'||t==='dark'?t:matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'`;

// iOS v appce z plochy hlásí výšku stránky kratší o stavový řádek a dole nechá prázdný pruh.
// Skutečnou výšku zná jen screen; větší rozdíl znamená klávesnici nebo rozdělenou obrazovku, tehdy se nic nemění.
const height = `if(navigator.standalone){var fit=function(){var l=innerWidth>innerHeight,h=l?Math.min(screen.width,screen.height):Math.max(screen.width,screen.height),d=h-innerHeight;if(d>=0&&d<90)document.documentElement.style.setProperty('--app-h',h+'px')};fit();addEventListener('resize',fit);addEventListener('orientationchange',function(){document.documentElement.style.removeProperty('--app-h');setTimeout(fit,300)});addEventListener('focusout',function(){setTimeout(function(){var a=document.activeElement;if(!a||!/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))scrollTo(0,0)},50)})}`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="cs" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: `${theme};${height}` }} /></head>
      <body>{children}</body>
    </html>
  );
}
