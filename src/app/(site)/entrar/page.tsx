import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { AuthShell } from '@/components/auth/AuthShell';
import { LoginForm } from '@/components/auth/LoginForm';
import { getAuth } from '@/lib/auth';
import { getSettings } from '@/lib/data';

export const metadata: Metadata = {
  title: 'Entrar',
  description: 'Acesse sua conta de cliente, área do barbeiro ou painel administrativo da Vértice Barbearia.',
};

type SearchParams = Promise<{ next?: string }>;

export default async function LoginPage({ searchParams }: { searchParams: SearchParams }) {
  const [auth, settings, params] = await Promise.all([getAuth(), getSettings(), searchParams]);

  if (auth.user) {
    redirect(auth.user.role === 'admin' ? '/admin' : auth.user.role === 'barber' ? '/barber' : '/minha-conta');
  }

  const nextPath = typeof params.next === 'string' && params.next.startsWith('/') && !params.next.startsWith('//')
    ? params.next
    : undefined;

  // O cartão entrega a senha do administrador demo: ligado apenas quando DEMO_CREDENTIALS=true,
  // para que uma instalação pública não distribua acesso ao painel.
  const demoAccounts = settings.demoMode && process.env.DEMO_CREDENTIALS === 'true'
    ? [
        { label: 'Administrador', email: process.env.DEMO_ADMIN_EMAIL ?? 'admin@vertice.demo', role: 'admin' },
        { label: 'Barbeiro', email: process.env.DEMO_BARBER_EMAIL ?? 'rafael@vertice.demo', role: 'barber' },
        { label: 'Cliente', email: process.env.DEMO_CLIENT_EMAIL ?? 'cliente@vertice.demo', role: 'client' },
      ]
    : [];
  // Sem o cartão ligado a prop precisa chegar vazia: o payload RSC serializa o que o cliente recebe,
  // e uma senha aí ficaria legível no HTML público mesmo sem aparecer na tela.
  const demoPassword = demoAccounts.length ? (process.env.DEMO_PASSWORD ?? 'Vertice@2026') : '';

  return (
    <AuthShell
      kicker="Acesso à conta"
      title={(
        <>
          Acesse sua conta
          <br />
          e cuide dos seus <span className="font-serif font-normal italic text-copper-deep">horários.</span>
        </>
      )}
      subtitle="O mesmo login para cliente, barbeiro e administração. Cada perfil vê só o que é da sua função."
    >
      <LoginForm demoMode={settings.demoMode} demoAccounts={demoAccounts} demoPassword={demoPassword} nextPath={nextPath} />
    </AuthShell>
  );
}
