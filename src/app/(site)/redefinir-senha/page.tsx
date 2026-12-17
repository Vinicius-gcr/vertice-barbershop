import type { Metadata } from 'next';
import { AuthShell } from '@/components/auth/AuthShell';
import { ResetPasswordForm } from '@/components/auth/ResetPasswordForm';

export const metadata: Metadata = {
  title: 'Redefinir senha',
  description: 'Defina uma nova senha para a sua conta Vértice Barbearia.',
  robots: { index: false, follow: false },
};

type SearchParams = Promise<{ token?: string }>;

export default async function ResetPasswordPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const token = typeof params.token === 'string' ? params.token.slice(0, 200) : null;

  return (
    <AuthShell
      kicker="Nova senha"
      title={(
        <>
          Crie uma nova
          <br />
          <span className="font-serif font-normal italic text-copper-deep">senha.</span>
        </>
      )}
      subtitle="Escolha uma senha com pelo menos 8 caracteres, misturando letras e números."
    >
      <ResetPasswordForm token={token} />
    </AuthShell>
  );
}
