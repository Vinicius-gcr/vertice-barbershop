import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { AuthShell } from '@/components/auth/AuthShell';
import { RegisterForm } from '@/components/auth/RegisterForm';
import { getAuth } from '@/lib/auth';

export const metadata: Metadata = {
  title: 'Criar conta',
  description: 'Crie sua conta para ver todas as suas reservas, reagendar ou cancelar horários.',
};

type SearchParams = Promise<{ next?: string }>;

export default async function RegisterPage({ searchParams }: { searchParams: SearchParams }) {
  const [auth, params] = await Promise.all([getAuth(), searchParams]);
  if (auth.user) {
    redirect(auth.user.role === 'admin' ? '/admin' : auth.user.role === 'barber' ? '/barber' : '/minha-conta');
  }
  const nextPath = typeof params.next === 'string' && params.next.startsWith('/') && !params.next.startsWith('//')
    ? params.next
    : undefined;

  return (
    <AuthShell
      kicker="Conta de cliente"
      title={(
        <>
          Reservas e histórico
          <br />
          <span className="font-serif font-normal italic text-copper-deep">em um só lugar.</span>
        </>
      )}
      subtitle="Com uma conta você vê todas as reservas, reagenda ou cancela sem precisar do código e mantém seus dados em dia."
      image="/images/barber-rafael.jpg"
    >
      <RegisterForm nextPath={nextPath} />
      <p className="mt-6 text-center text-[13px] text-ink/55">
        Já tem conta?{' '}
        <a href={nextPath ? `/entrar?next=${encodeURIComponent(nextPath)}` : '/entrar'} className="font-semibold text-copper-deep underline-offset-2 hover:underline">
          Entrar
        </a>
      </p>
    </AuthShell>
  );
}
