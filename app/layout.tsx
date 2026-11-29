import type { Metadata } from 'next';
import { Plus_Jakarta_Sans, DM_Sans, JetBrains_Mono } from 'next/font/google';
import './globals.css';

const displayFont = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['500', '600', '700'],
  variable: '--font-display',
});

const bodyFont = DM_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-body',
});

const monoFont = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['400', '500'],
  variable: '--font-mono',
});

export const metadata: Metadata = {
  title: 'SirenZero — Disaster Preparedness & 3D Rehearsal',
  description:
    'AI-powered, location-aware disaster preparedness and 3D neighbourhood simulation platform. A warning is only useful if you are ready.',
  openGraph: {
    title: 'SirenZero — Disaster Preparedness & 3D Rehearsal',
    description:
      'Reconstruct your real-world neighbourhood in 3D and rehearse emergency scenarios with context-aware AI preparedness guidance.',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'SirenZero — Disaster Preparedness & 3D Rehearsal',
    description:
      'A warning is only useful if you are ready. Interactive 3D disaster rehearsal platform.',
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="en"
      className={`${displayFont.variable} ${bodyFont.variable} ${monoFont.variable}`}
    >
      <body
        suppressHydrationWarning
        className="font-sans bg-[#F8FAFC] text-[#0F172A] antialiased overflow-hidden selection:bg-emerald-100 selection:text-emerald-900"
      >
        {children}
      </body>
    </html>
  );
}
