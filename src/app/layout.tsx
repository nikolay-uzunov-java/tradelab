import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'TradeLab',
  description: 'Trading journal and strategy optimization',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
