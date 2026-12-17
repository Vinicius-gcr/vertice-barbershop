import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { redirect } from 'next/navigation';
import { getAuth } from '@/lib/auth';
import { getSettings } from '@/lib/data';
import { AdminShell } from '@/components/admin/AdminShell';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Painel administrativo',
  robots: { index: false, follow: false },
};

export default async function AdminLayout({ children }: { children: ReactNode }) {
  const auth = await getAuth();
  if (!auth.user) redirect('/entrar?next=/admin');
  if (auth.user.role === 'barber') redirect('/barber');
  if (auth.user.role !== 'admin') redirect('/minha-conta');

  const settings = await getSettings().catch(() => null);

  return (
    <AdminShell
      user={{ name: auth.user.name, email: auth.user.email }}
      businessName={settings?.businessName ?? 'Vértice Barbearia'}
      demoMode={settings?.demoMode ?? false}
    >
      {children}
    </AdminShell>
  );
}
