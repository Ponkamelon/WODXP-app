import type { Metadata } from 'next';

// The beta app is a separate test: not linked from the game, and hidden from search engines.
export const metadata: Metadata = {
  title: 'WODXP Beta',
  description: 'WODXP Beta: a training app test.',
  robots: { index: false, follow: false, nocache: true },
};

export default function BetaLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
