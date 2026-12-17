import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { AuthShell } from '@/components/auth/AuthShell';
import { ForgotPasswordForm } from '@/components/auth/ForgotPasswordForm';
import { getAuth } from '@/lib/auth';

export const metadata: Metadata = {
  title: 'Recuperar senha',
  description: 'Solicite um link seguro para redefinir a senha da sua conta Vértice Barbearia.',
  robots: { index: false, follow: false },
};

type SearchParams = Promise<{ email?: string }>;

export default async function ForgotPasswordPage({ searchParams }: { searchParams: SearchParams }) {
  const [auth, params] = await Promise.all([getAuth(), searchParams]);
  if (auth.user) {
    redirect(auth.user.role === 'admin' ? '/admin' : auth.user.role === 'barber' ? '/barber' : '/minha-conta');
  }
  const initialEmail = typeof params.email === 'string' ? params.email.slice(0, 160) : undefined;

  return (
    <AuthShell
      kicker="Esqueci a senha"
      title={(
        <>
          Esqueceu a senha?
          <br />
          Recupere o <span className="font-serif font-normal italic text-copper-deep">acesso.</span>
        </>
      )}
      subtitle="Informe o e-mail da sua conta. A gente envia um link para você criar uma nova senha."
    >
      <ForgotPasswordForm initialEmail={initialEmail} />
    </AuthShell>
  );
}
