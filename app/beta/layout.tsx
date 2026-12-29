import type { Metadata } from 'next';

// The beta app is a separate test: not linked from the game, and hidden from search engines.
// It has its own manifest and icons (pink, yellow and purple) so it installs as "WODXP Beta".
export const metadata: Metadata = {
  title: 'WODXP Beta',
  description: 'WODXP Beta: a training app test.',
  robots: { index: false, follow: false, nocache: true },
  manifest: '/beta/manifest.json',
  themeColor: '#14081F',
  icons: {
    icon: [
      { url: '/beta/favicon-32x32.png', sizes: '32x32', type: 'image/png' },
      { url: '/beta/icon-192.png', sizes: '192x192', type: 'image/png' },
      { url: '/beta/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
    apple: [{ url: '/beta/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }],
  },
  appleWebApp: { capable: true, statusBarStyle: 'black-translucent', title: 'WODXP Beta' },
};

export default function BetaLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
