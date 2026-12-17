import type { Metadata, Viewport } from 'next';
import { Instrument_Serif, Manrope } from 'next/font/google';
import { Toaster } from 'sonner';
import './globals.css';

const manrope = Manrope({
  subsets: ['latin'],
  variable: '--font-manrope',
  display: 'swap',
});

const instrumentSerif = Instrument_Serif({
  subsets: ['latin'],
  weight: '400',
  style: ['normal', 'italic'],
  variable: '--font-instrument-serif',
  display: 'swap',
});

export const metadata: Metadata = {
  title: {
    default: 'Vértice Barbearia — Corte, barba e hora marcada',
    template: '%s · Vértice Barbearia',
  },
  description:
    'Corte, barba e acabamento com hora marcada. Veja serviços, preços e horários e agende online.',
  applicationName: 'Vértice Barbearia',
  robots: { index: true, follow: true },
};

export const viewport: Viewport = {
  themeColor: '#09090a',
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="pt-BR" className={`${manrope.variable} ${instrumentSerif.variable}`}>
      <body className="min-h-screen bg-paper font-sans text-ink antialiased">
        {children}
        <Toaster
          position="top-right"
          toastOptions={{
            style: {
              borderRadius: '10px',
              border: '1px solid rgba(9,9,10,0.1)',
              background: '#ffffff',
              color: '#111113',
              fontSize: '13px',
              boxShadow: '0 18px 50px -20px rgba(9,9,10,0.35)',
            },
          }}
        />
      </body>
    </html>
  );
}
