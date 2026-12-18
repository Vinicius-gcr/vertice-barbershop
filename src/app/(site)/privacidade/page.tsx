import type { Metadata } from 'next';
import Link from 'next/link';
import { ChevronRight, Lock, Mail, Phone } from 'lucide-react';
import { getSettings } from '@/lib/data';
import { fullAddress } from '@/lib/links';
import { formatPhone } from '@/lib/format';

export const metadata: Metadata = {
  title: 'Política de Privacidade',
  description: 'Como a Vértice Barbearia coleta, usa, protege e descarta dados pessoais, em conformidade com a LGPD.',
};

const SECTIONS = [
  {
    id: 'dados',
    title: '1. Quais dados coletamos',
    paragraphs: [
      'Para agendar e atender você, coletamos apenas o necessário: nome, e-mail, telefone/WhatsApp, observações que você escolher informar sobre o atendimento e o histórico de agendamentos e pagamentos realizados na barbearia.',
      'Quando você cria uma conta de cliente, armazenamos também uma versão criptografada (hash) da sua senha. Nunca temos acesso à sua senha em texto puro.',
    ],
  },
  {
    id: 'finalidades',
    title: '2. Para que usamos e com qual base legal',
    paragraphs: [
      'Execução de contrato e procedimentos preliminares: confirmar, gerenciar, reagendar e cancelar reservas, registrar atendimentos e pagamentos e organizar a agenda dos profissionais.',
      'Legítimo interesse: segurança, prevenção a fraudes, registro de auditoria de operações administrativas e melhoria do atendimento.',
      'Consentimento: envio de mensagens de confirmação ou lembretes quando aplicável. Você pode revogar o consentimento a qualquer momento falando com a barbearia.',
    ],
  },
  {
    id: 'compartilhamento',
    title: '3. Com quem compartilhamos',
    paragraphs: [
      'Não vendemos nem alugamos dados pessoais. O acesso é restrito por perfil: administradores veem os dados necessários à operação; cada barbeiro vê apenas os clientes e atendimentos vinculados à própria agenda; cada cliente vê apenas as próprias reservas e dados.',
      'Dados podem ser processados por provedores de infraestrutura (hospedagem, banco de dados e armazenamento de imagens) estritamente para operar o sistema, com obrigações contratuais de confidencialidade e segurança.',
    ],
  },
  {
    id: 'cookies',
    title: '4. Cookies e armazenamento local',
    paragraphs: [
      'Usamos apenas um cookie essencial de sessão (HttpOnly, SameSite=Lax), que mantém você conectado à sua conta com segurança. Não utilizamos cookies de publicidade nem rastreadores de terceiros.',
      'O armazenamento local do navegador é usado apenas para lembrar o contato da última reserva feita neste dispositivo, facilitando a consulta do comprovante.',
    ],
  },
  {
    id: 'seguranca',
    title: '5. Como protegemos seus dados',
    paragraphs: [
      'Adotamos senhas com hash bcrypt, sessões opacas com validade limitada, controle de acesso por perfil (RBAC), isolamento de linhas no banco de dados (Row Level Security), validação de dados no servidor, proteção contra CSRF, limitação de tentativas em rotas sensíveis e registros de auditoria das operações importantes.',
      'Em produção, a comunicação deve ocorrer sempre por HTTPS e o acesso administrativo exige credenciais individuais.',
    ],
  },
  {
    id: 'retencao',
    title: '6. Retenção e descarte',
    paragraphs: [
      'Mantemos os dados enquanto sua conta estiver ativa ou enquanto forem necessários para prestar o serviço e cumprir obrigações legais, fiscais e regulatórias. Registros financeiros podem ser retidos pelo prazo legal aplicável e depois anonimizados ou excluídos com segurança.',
    ],
  },
  {
    id: 'direitos',
    title: '7. Seus direitos (LGPD)',
    paragraphs: [
      'Você pode solicitar confirmação de tratamento, acesso, correção de dados incompletos ou desatualizados, anonimização, bloqueio ou eliminação de dados desnecessários, portabilidade, informação sobre compartilhamentos e revogação do consentimento.',
      'Para exercer seus direitos, fale com a barbearia pelos canais de contato abaixo. Responderemos no prazo legal aplicável, mediante confirmação de identidade.',
    ],
  },
];

export default async function PrivacyPage() {
  const settings = await getSettings();
  const contactEmail = settings.email;
  const contactPhone = settings.phone;

  return (
    <>
      <section className="bg-ink pb-14 pt-32 text-paper sm:pb-16 sm:pt-40">
        <div className="container-v">
          <nav aria-label="Trilha de navegação" className="flex items-center gap-1.5 text-[11.5px] text-white/40">
            <Link href="/" className="transition-colors hover:text-white/75">Início</Link>
            <ChevronRight className="h-3 w-3" />
            <span className="text-white/70">Privacidade</span>
          </nav>
          <div className="mt-6 flex items-center gap-3 text-copper-soft">
            <span className="h-px w-9 bg-copper" />
            <span className="kicker">LGPD · Transparência</span>
          </div>
          <h1 className="mt-5 max-w-3xl text-[clamp(2.4rem,5.4vw,4.4rem)] font-semibold leading-[1.06] tracking-[-0.02em]">
            Política de <span className="font-serif font-normal italic text-copper-soft">Privacidade</span>
          </h1>
          <p className="mt-5 max-w-2xl text-[14.5px] leading-relaxed text-white/60">
            Esta política explica, em linguagem simples, quais dados a {settings.businessName} coleta, por que precisa deles, como os protege e como você pode exercer seus direitos como titular.
          </p>
        </div>
      </section>

      <section className="bg-paper py-14 sm:py-20">
        <div className="container-v">
          <div className="grid gap-10 lg:grid-cols-12">
            <div className="space-y-9 lg:col-span-8">
              {SECTIONS.map((section) => (
                <article key={section.id} id={section.id} className="scroll-mt-24">
                  <h2 className="text-[22px] font-semibold tracking-[-0.03em] text-ink">{section.title}</h2>
                  <div className="mt-3 space-y-3.5 text-[14px] leading-[1.8] text-ink/65">
                    {section.paragraphs.map((text) => <p key={text.slice(0, 32)}>{text}</p>)}
                  </div>
                </article>
              ))}

              <article id="contato" className="scroll-mt-24 rounded-[26px] bg-graphite p-7 text-paper sm:p-8">
                <h2 className="text-[22px] font-semibold tracking-[-0.03em]">8. Canal de privacidade</h2>
                <p className="mt-3 text-[14px] leading-relaxed text-white/60">
                  Solicitações relacionadas aos seus dados pessoais podem ser feitas diretamente à barbearia responsável pelo tratamento:
                </p>
                <ul className="mt-5 space-y-2.5 text-[13.5px] text-white/80">
                  <li className="flex items-center gap-2.5"><Lock className="h-4 w-4 text-copper-soft" /> {settings.businessName}{fullAddress(settings) ? ` · ${fullAddress(settings)}` : ''}</li>
                  {contactEmail ? <li className="flex items-center gap-2.5"><Mail className="h-4 w-4 text-copper-soft" /> <a href={`mailto:${contactEmail}`} className="underline-offset-2 hover:underline">{contactEmail}</a></li> : null}
                  {contactPhone ? <li className="flex items-center gap-2.5"><Phone className="h-4 w-4 text-copper-soft" /> {formatPhone(contactPhone)}</li> : null}
                </ul>
              </article>
            </div>

            <aside className="lg:col-span-4">
              <div className="rounded-[24px] border border-ink/10 bg-white/55 p-6 lg:sticky lg:top-24">
                <p className="kicker text-ink/40">Nesta página</p>
                <nav className="mt-4 space-y-2.5">
                  {SECTIONS.map((section) => (
                    <a key={section.id} href={`#${section.id}`} className="block text-[13px] font-medium text-ink/60 transition-colors hover:text-copper-deep">
                      {section.title}
                    </a>
                  ))}
                  <a href="#contato" className="block text-[13px] font-medium text-ink/60 transition-colors hover:text-copper-deep">8. Canal de privacidade</a>
                </nav>
                {settings.demoMode ? (
                  <p className="mt-6 rounded-2xl bg-bone px-4 py-3 text-[11.5px] leading-relaxed text-ink/55">
                    Este é um ambiente de demonstração: os dados exibidos são fictícios e existem apenas para ilustrar o funcionamento do sistema.
                  </p>
                ) : null}
              </div>
            </aside>
          </div>
        </div>
      </section>
    </>
  );
}
