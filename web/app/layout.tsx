import type { Metadata } from 'next';
import { assetUrl } from '@/lib/asset-url';
import './globals.css';
import './workspace.css';

export const metadata: Metadata = {
  title: 'SPSO',
  icons: {
    icon: [{ url: assetUrl('/favicon.ico'), type: 'image/x-icon' }],
    apple: assetUrl('/spso-logo.png'),
  },
  description:
    'Stormworks vehicle analysis and optimization, entirely on your device.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ja">
      <body>
        {children}
        <script
          type="module"
          src="https://static.cloudflareinsights.com/beacon.min.js"
          data-cf-beacon='{"token":"a67f5ab046a745f4b0ed7b56bbd27ce4"}'
        />
      </body>
    </html>
  );
}
