import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { redirect } from 'next/navigation';
import { getAuth } from '@/lib/auth';
import { getSettings } from '@/lib/data';
import { BarberShell } from '@/components/barber/BarberShell';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Área do profissional',
  robots: { index: false, follow: false },
};

export default async function BarberLayout({ children }: { children: ReactNode }) {
  const auth = await getAuth();
  if (!auth.user) redirect('/entrar?next=/barber');
  if (auth.user.role === 'admin') redirect('/admin');
  if (auth.user.role !== 'barber') redirect('/minha-conta');

  const settings = await getSettings().catch(() => null);

  return (
    <BarberShell
      user={{ name: auth.user.name, email: auth.user.email }}
      businessName={settings?.businessName ?? 'Vértice Barbearia'}
      demoMode={settings?.demoMode ?? false}
    >
      {children}
    </BarberShell>
  );
}
