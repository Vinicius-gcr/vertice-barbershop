# Vértice Barbearia — sistema completo de gestão e agendamento online

Sistema web completo para barbearias: site público com agendamento online em tempo real, painel administrativo, área do profissional, área do cliente, financeiro com controle de pagamentos e banco PostgreSQL com Row Level Security.

> **Ambiente de demonstração:** todos os dados criados pelo seed (marca, endereço, profissionais, imagens, clientes, agendamentos, pagamentos e depoimentos) são fictícios, marcados com `is_demo = true` e exibidos com o aviso de modo demonstração (`settings.demo_mode`). Nenhum dado real de cliente é utilizado.

---

## Sumário

- [Funcionalidades](#funcionalidades)
- [Stack e arquitetura](#stack-e-arquitetura)
- [Configuração local](#configuração-local)
- [Variáveis de ambiente](#variáveis-de-ambiente)
- [Banco de dados](#banco-de-dados)
- [Credenciais de demonstração](#credenciais-de-demonstração)
- [Segurança](#segurança)
- [Regra de faturamento](#regra-de-faturamento)
- [Testes](#testes)
- [Scripts](#scripts)
- [Implantação em produção (Supabase / PostgreSQL gerenciado)](#implantação-em-produção-supabase--postgresql-gerenciado)
- [Backup e recuperação](#backup-e-recuperação)
- [LGPD e minimização de dados](#lgpd-e-minimização-de-dados)

---

## Funcionalidades

### Site público
- **Home**: hero com foto, identidade visual própria, chamada para agendamento, serviços, seção "A casa", galeria, equipe, depoimentos, endereço/mapa, horários de funcionamento, botão flutuante de WhatsApp e rodapé completo com redes sociais.
- **Serviços**: lista completa com nome, descrição, preço, duração e foto opcional (tudo editável no painel).
- **Agendamento online em 4 passos**: serviço → profissional → data e horários livres em tempo real → dados de contato → confirmação com código, resumo e orientações de cancelamento/reagendamento.
  - Sem conflitos por profissional (constraint de exclusão no banco + validação em função transacional).
  - Respeita duração do serviço, horário da barbearia, horário do profissional, intervalos (almoço), folgas, férias, bloqueios, antecedência mínima, limite de antecedência máxima e horários passados.
  - A disponibilidade é recalculada a cada agendamento, cancelamento, reagendamento ou bloqueio.
- **Meu agendamento**: consulta por código + e-mail/telefone, com cancelamento e reagendamento conforme as regras configuradas.
- **Perfil público do profissional** (`/barbeiros/[slug]`): foto, nome, apresentação, especialidades, experiência, serviços oferecidos com preço original e promocional (promoções ativas), avaliação média, galeria de trabalhos e botão de agendamento já vinculado ao profissional.
- **Página de confirmação** (`/agendamento/[code]`), **Política de Privacidade** (`/privacidade`) e páginas de erro amigáveis.

### Área exclusiva do cliente (`/minha-conta`)
- **Cadastro e acesso**: cadastro em `/cadastro` (nome completo, telefone, e-mail, senha), login em `/entrar`, recuperação de senha em `/esqueci-senha` (link de uso único com validade de 30 minutos em `/redefinir-senha`) e logout.
- **Painel**: saudação com o nome do cliente, próximo agendamento, histórico, total de pontos, categoria de fidelidade, recompensas disponíveis, avaliações realizadas e atalho para novo agendamento.
- **Meus agendamentos**: futuros, concluídos e cancelados, com reagendamento e cancelamento sujeitos às regras da barbearia (o cliente só enxerga e altera os próprios agendamentos).
- **Minha fidelidade**: saldo atual, total acumulado, total resgatado, pontos próximos do vencimento, extrato (créditos, débitos, estornos e ajustes), catálogo de recompensas com disponibilidade, resgate validado no servidor e lista de resgates (com código, validade e status).
- **Minhas avaliações**: avaliação de atendimentos concluídos (1–5 estrelas para o atendimento e para o profissional, comentário opcional) e denúncia de avaliações para moderação.
- **Meu perfil**: edição de nome, e-mail e telefone, alteração de senha (exige senha atual) e preferências de comunicação (e-mail, WhatsApp, promoções e exibição pública do nome nas avaliações). Dados administrativos e de terceiros nunca são editáveis pelo cliente.

### Programa de fidelidade
- **Acúmulo**: 1 ponto por R$ 1,00 efetivamente pago (configurável pelo administrador), sempre sobre o valor pago com descontos e somente após a confirmação do pagamento. Cancelamentos, ausências e atendimentos não pagos não geram pontos.
- **Estorno**: estorno de pagamento remove exatamente os pontos creditados; o saldo nunca fica negativo.
- **Idempotência**: crédito, estorno, expiração e resgate usam chaves únicas no banco — reprocessar a mesma operação não duplica pontos nem débitos.
- **Expiração**: pontos de crédito vencem após N dias (configurável); o extrato mostra os pontos próximos do vencimento.
- **Recompensas**: desconto em R$, desconto percentual, serviço grátis (corte, barba ou outro) e serviços especiais, com nome, descrição, imagem opcional, custo em pontos, prazo de validade, disponibilidade e regras. O resgate valida saldo, vigência e disponibilidade e devolve um código único; o administrador marca como utilizado ou cancela (devolvendo os pontos).
- **Categorias**: Bronze, Prata e Ouro calculadas pelo total pago confirmado, com patamares e benefícios configuráveis e barra de progresso até a próxima categoria.

### Sistema de avaliações
- Somente o cliente do atendimento, com atendimento **concluído**, avalia — no máximo uma vez por atendimento.
- Nota geral (1–5), nota do profissional (1–5) e comentário opcional persistidos em `appointment_reviews` por função transacional; notas e comentário são **imutáveis** (trigger no banco impede alteração inclusive pelo administrador).
- **Público**: média geral da barbearia, total de avaliações, médias por profissional e comentários verificados na home, com identificação abreviada que respeita a preferência de privacidade do cliente (`Cliente Vértice` quando o nome não deve ser exibido).
- **Moderação**: o administrador consulta todas (filtros por período, profissional, nota e denunciadas), oculta/reexibe comentários com motivo, responde publicamente e trata denúncias com histórico. A moderação altera apenas a visibilidade — nunca as notas — e por isso não altera as médias.

### Área do barbeiro (`/barber`)
- **Acesso próprio**: login individual vinculado ao cadastro do profissional; o administrador cria, ativa/inativa e redefine a senha de acesso. Desativar o profissional revoga sessões e bloqueia login. Recuperação de senha com o mesmo fluxo do cliente.
- **Painel**: saudação, atendimentos do dia, próximos clientes, concluídos, faturamento e comissões acumuladas, avaliação média e resumo semanal/mensal.
- **Minha agenda** (`/barber/agenda`): visão dia/semana/mês, nome do cliente, serviço, horário, duração e observações; concluir atendimento, registrar ausência e cancelar com justificativa. O profissional só enxerga e altera os próprios atendimentos e não exclui registros financeiros.
- **Disponibilidade** (`/barber/disponibilidade`): consulta dos horários de trabalho e solicitações de folga, férias ou bloqueio pontual. Toda alteração que afeta a operação nasce pendente e só vale após aprovação do administrador; o profissional acompanha o status e pode cancelar solicitações pendentes.
- **Meu desempenho** (`/barber/desempenho`): atendimentos, faturamento, comissões (percentual individual ou padrão da barbearia, calculados no backend), ticket médio, avaliação média, evolução mensal, serviços mais realizados, histórico de comissões e avaliações recebidas.
- **Meu perfil** (`/barber/perfil`): dados profissionais, foto, serviços, horários, troca de senha.

#### Gerenciamento personalizado do profissional
Módulo exclusivo da área do profissional para administrar a própria apresentação, serviços, preços, promoções e imagens, com permissões individuais definidas pelo administrador e histórico de tudo o que muda.
- **Meus Serviços** (`/barber/servicos`): o profissional vê os serviços que oferece, cria novos serviços (nome, descrição, preço, duração, categoria, fotografia — mediante permissão administrativa), edita os próprios serviços, altera preço, duração, descrição e foto, ativa/desativa temporariamente um serviço e escolhe quais aparecem no perfil público. Também pode vincular serviços já existentes no catálogo. Toda mudança aparece automaticamente no site público e no agendamento.
- **Preços e Descontos** (`/barber/promocoes`): alteração do preço original; criação de desconto percentual, desconto de valor fixo ou preço promocional; vigência com data/hora de início e fim; ativar/desativar promoção. O sistema calcula o preço final (ex.: Corte tradicional R$ 40,00 com 20% → R$ 32,00) e bloqueia valores negativos, percentuais fora de 1–100, descontos maiores que o preço, datas de fim no passado, fim anterior ao início e promoção incompatível com o preço base vigente. O preço contratado no agendamento é preservado no banco (snapshot em `appointments.price_cents` e `duration_min`) mesmo que o preço mude depois; o profissional não altera pagamentos já registrados nem valores de agendamentos confirmados.
- **Minha Galeria** (`/barber/galeria`): envio de fotos (JPG/PNG/WebP até 5 MB, validação de assinatura binária, limite de 24 fotos por profissional), edição de descrição, categoria, destaque e visibilidade, substituição de imagem, escolha da foto principal do perfil e exclusão das próprias fotos. Fotos de outros profissionais são inacessíveis (404) e bloqueadas por RLS.
- **Meu Perfil Público** (`/barber/perfil`): foto, nome profissional (sujeito ao bloqueio administrativo `name_locked` → 422 `NAME_LOCKED`), biografia, especialidades, experiência, redes sociais autorizadas (Instagram, Facebook, TikTok, site) e pré-visualização do perfil.
- **Disponibilidade** (`/barber/disponibilidade`): consulta da jornada semanal e envio de solicitações de alteração de horários, folgas ou bloqueios pontuais, com justificativa. O servidor recusa solicitações que conflitem com agendamentos existentes (409 `SCHEDULE_CONFLICT` com a lista de conflitos); a aprovação administrativa revalida os conflitos antes de aplicar. O profissional pode cancelar a própria solicitação enquanto pendente.
- **Histórico de Alterações** (`/barber/historico`): registros com valor anterior e novo, preço anterior/novo, desconto anterior/novo (estruturado), mudanças de descrição, foto, perfil, permissões, jornada, data/hora e responsável. Filtro por categoria. O administrador consulta o histórico de qualquer profissional.
- **Controle administrativo de permissões**: o administrador liga/desliga individualmente para cada profissional: Alterar preços, Criar descontos, Editar serviços, Adicionar fotografias, Editar perfil público, Gerenciar galeria e Gerenciar disponibilidade (`PATCH /api/admin/barbers/[id]/permissions`). Toda operação sensível é checada no servidor (403 `PERMISSION_DENIED`) e reforçada por triggers no banco. O profissional nunca acessa configurações gerais, dados financeiros globais, comissões, permissões de outros usuários nem dados de outros profissionais.

### Painel administrativo (`/admin`)
- **Visão geral**: receita do dia e do mês (somente pagamentos registrados), contagem de agendamentos por status, próximos atendimentos, serviços mais realizados, desempenho por profissional e gráficos (Recharts).
- **Agendamentos**: calendário interativo (mês, semana e dia) com react-big-calendar, criação manual, edição, reagendamento, mudança de status (confirmado, em andamento, concluído, cancelado, ausência) e filtros por profissional, serviço, status e busca textual.
- **Clientes**: CRUD, contato (e-mail/telefone), histórico de atendimentos, última visita, total gasto, pontos, categoria de fidelidade, frequência e observações internas.
- **Serviços**: CRUD com preço, duração, foto, ordem, ativar/desativar.
- **Equipe (barbeiros)**: CRUD com foto, descrição, especialidades, Instagram, serviços vinculados, agenda semanal por dia (expediente e intervalo), bloqueios/folgas/férias, criação/ativação/desativação do acesso ao painel do profissional, redefinição de senha, comissão individual, agenda, solicitações de folga, faturamento individual, comissões e avaliações.
- **Fidelidade** (`/admin/fidelidade`): regras do programa (ativo, pontos por real, validade dos pontos), CRUD de recompensas, patamares e benefícios das categorias, saldos e histórico de movimentações por cliente, ajustes de pontos com justificativa (registrados em auditoria) e controle de resgates (marcar como utilizado ou cancelar com devolução).
- **Avaliações** (`/admin/avaliacoes`): lista completa com filtros por período, profissional, nota e denunciadas; médias gerais e por profissional; moderação (ocultar/reexibir com motivo), respostas públicas e histórico de denúncias (resolver/dispensar com anotação).
- **Solicitações de folga** (`/admin/solicitacoes`): aprovação ou recusa (com justificativa) das solicitações dos profissionais; aprovar folga/férias cria o bloqueio na agenda e informa os agendamentos afetados no período. Também concentra as solicitações de mudança de jornada do módulo do profissional, com revalidação de conflitos na aprovação.
- **Permissões e histórico do profissional**: no cadastro de cada profissional o administrador controla as sete permissões individuais do módulo de gerenciamento e consulta o histórico de alterações (preços, descontos, serviços, fotos, perfil, jornada e permissões), com filtro por categoria.
- **Financeiro**: registro de pagamentos (Pix, dinheiro, cartão de crédito, débito, outro), estorno, receita confirmada por período e por forma de pagamento, receita por profissional, lista de valores a receber e histórico de transações.
- **Galeria**, **Depoimentos** (moderação/aprovação e destaque) e **Configurações** (nome, logotipo, endereço, contato, WhatsApp, redes sociais, horários de funcionamento, regras de cancelamento/reagendamento, antecedência, intervalo de horários, confirmação automática, modo demonstração e fuso horário).
- Upload de imagens com validação de assinatura binária (JPG/PNG/WEBP), armazenado no Supabase Storage quando configurado ou em `public/uploads` localmente.

---

## Stack e arquitetura

| Camada | Tecnologia |
| --- | --- |
| Framework | Next.js 16 (App Router, Server Components, Route Handlers), React 19, TypeScript |
| Estilo | Tailwind CSS v4 com tokens próprios (tinta, grafite, cobre, osso, papel) |
| Dados | PostgreSQL (testado com PostgreSQL 17), driver `pg`, RLS forçada e funções `SECURITY DEFINER` |
| Validação | Zod (cliente e servidor), React Hook Form |
| UI | lucide-react, sonner, recharts, react-big-calendar, date-fns + date-fns-tz |
| Autenticação | Sessão própria em banco, cookie HttpOnly, bcryptjs (custo 12) |

```
src/
  app/
    (site)/            páginas públicas e da conta do cliente
    admin/             painel administrativo (protegido por papel admin)
    barber/            área do profissional (protegido por papel barber)
    api/               route handlers REST (auth, bookings, account, admin, barber, payments, uploads)
  components/
    site/              componentes do site público
    admin/             componentes do painel administrativo
    barber/            componentes da área do profissional
    ui/                componentes reutilizáveis (Button, Modal, ConfirmDialog...)
  lib/
    api.ts             envelope de resposta, CSRF, mapeamento de erros, paginação
    auth.ts            sessão, hash de senha, RBAC
    db.ts              pool e withContext (aplica o contexto de RLS na transação)
    availability.ts    cálculo de horários livres
    validation.ts      schemas Zod compartilhados
    ...                auditoria, rate limit, storage, formatação, links
db/migrations/001_initial.sql   schema base: tabelas, RLS, funções e grants
db/migrations/002_expansion.sql fidelidade, avaliações, acesso do barbeiro e recuperação de senha (tabelas, funções, RLS)
db/migrations/003_barber_management.sql gerenciamento personalizado do profissional (ofertas, permissões, galeria, histórico, jornada)
db/migrations/004_barber_service_description_fix.sql correção de descrição vazia em barber_create_service
scripts/               banco local, migração, seed, testes
```

Todas as respostas da API seguem o envelope `{ data }` em sucesso e `{ error: { code, message, details? } }` em falha.

---

## Configuração local

Pré-requisitos: **Node.js 20+** (testado com Node 24) e **PostgreSQL 14+** (testado com 17). Para usar o cluster local via scripts, defina `PG_BIN` apontando para a pasta `bin` do PostgreSQL (padrão: `C:\Users\Administrator\.tools\pgsql\bin`) e `PG_PORT` (padrão: `54329`).

1. Instale as dependências:
   ```bash
   npm install
   ```
2. Crie `.env.local` na raiz:
   ```env
   DATABASE_URL=postgresql://vertice_app:vertice_app_local_2026@localhost:54329/vertice
   DIRECT_DATABASE_URL=postgresql://postgres:vertice_local_dev@localhost:54329/vertice
   APP_SECRET=troque-por-uma-string-aleatoria-longa
   ```
   `DATABASE_URL` usa a role de runtime `vertice_app` (sujeita à RLS). `DIRECT_DATABASE_URL` usa uma role administrativa e só é usada por scripts de migração/seed.
3. Suba o banco local, aplique a migração e popule os dados de demonstração:
   ```bash
   npm run db:start
   npm run db:migrate
   npm run db:seed
   ```
   Para recriar tudo do zero (apaga o schema `public`): `npm run db:reset`.
4. Inicie o servidor de desenvolvimento:
   ```bash
   npm run dev
   ```
   Acesse `http://localhost:3000`.

Build de produção:
```bash
npm run build
npm run start
```

---

## Variáveis de ambiente

| Variável | Obrigatória | Descrição |
| --- | --- | --- |
| `DATABASE_URL` | Sim | Conexão PostgreSQL da aplicação (role de runtime com RLS, ex.: `vertice_app`). |
| `DIRECT_DATABASE_URL` | Scripts | Conexão administrativa usada apenas por `db:migrate`, `db:reset`/`db:seed` e limpeza dos testes. |
| `APP_SECRET` | Sim | Segredo da aplicação (hash de tokens de sessão). Nunca é exposto ao navegador. |
| `DB_POOL_MAX` | Não | Tamanho máximo do pool de conexões (padrão 10). |
| `SUPABASE_URL` | Não | URL do projeto Supabase para armazenar imagens enviadas no Storage. |
| `SUPABASE_SERVICE_ROLE_KEY` | Não | Chave de serviço do Storage; lida somente no servidor. |
| `SUPABASE_STORAGE_BUCKET` | Não | Bucket público de imagens. Sem as três variáveis do Supabase, os uploads vão para `public/uploads`. |
| `RESEND_API_KEY` | Não | Chave da API Resend para envio dos e-mails de redefinição de senha. Sem ela (ou sem `MAIL_FROM`), o link é apenas registrado no log do servidor — nunca devolvido pela API. |
| `MAIL_FROM` | Não | Remetente verificado no Resend (ex.: `Vértice Barbearia <nao-responda@seudominio.com>`). |
| `APP_URL` | Não | URL pública da aplicação usada para montar o link de redefinição de senha (padrão: origem da requisição). |
| `EXPOSE_RESET_LINKS` | Não | Somente desenvolvimento/testes: com `NODE_ENV !== 'production'` e `EXPOSE_RESET_LINKS=true`, a API de recuperação devolve o `resetUrl` para testes automatizados. Ignorado em produção. |
| `PG_BIN`, `PG_PORT` | Não | Caminho do PostgreSQL local e porta usados pelos scripts `db:*`. |
| `TEST_BASE_URL` | Não | URL alvo do teste de integração (padrão `http://localhost:3000`). |

Nenhuma variável sensível é exposta ao frontend: apenas variáveis `NEXT_PUBLIC_*` iriam para o bundle, e o projeto não usa nenhuma.

---

## Banco de dados

Migrações em `db/migrations/`, aplicadas em ordem por `scripts/migrate.mjs` com controle na tabela `schema_migrations`:
- `001_initial.sql` — estrutura base (agendamentos, pagamentos, profissionais, clientes, configurações, RLS e funções de agendamento).
- `002_expansion.sql` — expansão: fidelidade, avaliações, denúncias, solicitações de disponibilidade do profissional e recuperação de senha.
- `003_barber_management.sql` — gerenciamento personalizado do profissional: ofertas por profissional em `barber_services` (preço, duração, descrição, foto, visibilidade e promoção), permissões individuais, galeria do profissional, histórico de alterações, solicitações de mudança de jornada e funções transacionais de criação/exclusão de serviço e snapshot de preço no agendamento.
- `004_barber_service_description_fix.sql` — corrige `barber_create_service` para gravar descrição vazia como `''` (coluna `NOT NULL`).

**Módulo do barbeiro (`003_barber_management.sql`)**
- Novas tabelas com RLS habilitada e forçada: `barber_permissions` (uma linha por profissional, ausência = todas as permissões liberadas), `barber_gallery` (fotos com descrição, categoria, destaque, visibilidade e foto de perfil), `barber_change_history` (somente inserção/leitura — sem UPDATE/DELETE pela role de runtime) e `schedule_change_requests` (mudanças de jornada com fluxo `pending → approved/rejected/cancelled`).
- `barber_services` ganha preço (`price_cents`), duração (`duration_min`), descrição própria (`offer_description`), foto (`image_url`), `visible`, `active` e campos de promoção (`promo_enabled`, `promo_type` `percent|fixed|price`, `promo_value`, `promo_starts_at`, `promo_ends_at`), com constraints que impedem valores negativos, percentual fora de 1–100, desconto fixo/preço promocional maior ou igual ao preço base e datas inconsistentes ou no passado.
- `barbers` recebe `name_locked` e validação de redes sociais (Instagram, Facebook, TikTok, site); `services` recebe `category` e `created_by_barber`.
- Funções de cálculo (puras, `SECURITY INVOKER`): `barber_discount_price`, `barber_promo_active`, `barber_effective_price`, `barber_service_price`; consulta de permissão `barber_can`.
- Funções `SECURITY DEFINER`: `barber_create_service`, `barber_delete_service` (`service_has_appointments` quando há agendamentos vinculados), `create_public_booking` atualizada para exigir oferta ativa/visível e gravar o snapshot de preço e duração contratados.
- Triggers de proteção: `barbers_self_guard` (bloqueia alteração de nome com `name_locked` e campos administrativos pelo profissional), `barber_services_guard` (limita o profissional aos próprios vínculos, valida promoções e impede alterar preço quando há permissão restrita), `appointments_barber_guard` (profissional não altera valores, pagamentos ou dados financeiros de agendamentos), `barber_gallery_guard` (propriedade das fotos e limite de 24 por profissional), `schedule_change_requests_guard` (fluxo de status e propriedade da solicitação).

**Entidades**: `users`, `clients`, `barbers`, `services`, `barber_services`, `business_hours`, `barber_schedules`, `schedule_blocks`, `appointments`, `payments`, `settings`, `reviews`, `gallery_items`, `sessions`, `audit_logs`, `rate_limits` e, na expansão, `password_reset_tokens`, `rewards`, `reward_redemptions`, `loyalty_transactions`, `appointment_reviews`, `review_reports`, `availability_requests`. A expansão também acrescenta colunas às tabelas existentes: preferências de comunicação e privacidade em `users` (`pref_email_reminders`, `pref_whatsapp_reminders`, `pref_promotions`, `pref_public_reviews`); comissão individual em `barbers` (`commission_percent`); e parâmetros de fidelidade, patamares/benefícios das categorias e comissão padrão em `settings`. O módulo do barbeiro acrescenta `barber_permissions`, `barber_gallery`, `barber_change_history` e `schedule_change_requests`, além das colunas de oferta/promoção em `barber_services` descritas acima.

**Expansão (`002_expansion.sql`)**
- Todas as novas tabelas têm RLS habilitada e forçada.
- `loyalty_transactions`: extrato imutável de pontos (`earn`, `redeem`, `reversal`, `expire`, `adjustment`) com chaves de idempotência únicas (ex.: `earn:<payment_id>`, `reversal:<payment_id>`, `expire:<tx_id>`).
- `reward_redemptions`: resgate com fotografia da recompensa (nome, tipo, valor, serviço, regras), código único, validade e status (`active`, `used`, `cancelled`, `expired`); chave de idempotência por cliente.
- `appointment_reviews`: única por atendimento (índice único em `appointment_id`), vinculada a cliente, profissional e serviço; trigger `appointment_reviews_guard` bloqueia qualquer alteração de notas, comentário ou vínculo (`review_immutable`).
- `review_reports`: denúncias de avaliações com status (`open`, `dismissed`, `upheld`), histórico de moderação e contagem de denúncias por avaliação.
- `availability_requests`: solicitações de folga/férias/bloqueio do profissional com fluxo `pending → approved/rejected/cancelled`; aprovação gera registro em `schedule_blocks`.
- `password_reset_tokens`: apenas hash SHA-256 do token, validade de 30 minutos e uso único (`used_at`).

**Funções `SECURITY DEFINER` da expansão** (todas com `search_path` fixo e `EXECUTE` revogado de `public`): `loyalty_expire_points`, `loyalty_earn_for_payment`, `loyalty_reverse_for_payment`, `loyalty_adjust`, `loyalty_redeem_reward`, `loyalty_cancel_redemption`, `loyalty_client_spent`, `auth_password_reset_create`, `auth_password_reset_consume`, `create_appointment_review`, `report_review`, `public_shop_rating`, `public_barber_ratings`, `public_review_comments`.

**Integridade e desempenho**
- Chaves estrangeiras com regras explícitas (`ON DELETE RESTRICT` para agendamentos/pagamentos, `CASCADE` para vínculos e agendas de profissional, `SET NULL` para referências de auditoria/usuário).
- Índices únicos parciais para e-mail e telefone de clientes; código único de agendamento.
- `appointments_no_overlap`: constraint de exclusão (`EXCLUDE USING gist`) impede sobreposição de horários ativos por profissional.
- Trigger `appointments_prepare` calcula `ends_at` e valida o intervalo.
- Índices para consultas por período, profissional, cliente, status e pagamentos.

**Row Level Security**
- RLS habilitada e **forçada** (`FORCE ROW LEVEL SECURITY`) em todas as tabelas.
- O contexto é aplicado por transação em `withContext` (`set_config('app.user_id', ...)` e `set_config('app.user_role', ...)`), sempre a partir da sessão verificada no servidor.
- Visitante lê apenas catálogo público (serviços/profissionais ativos, horários, agenda semanal, galeria ativa, depoimentos aprovados, configurações).
- Cliente lê apenas o próprio usuário, cadastro e agendamentos.
- Profissional lê apenas os próprios agendamentos, clientes atendidos por ele, pagamentos dos próprios atendimentos, agenda e bloqueios.
- Administrador tem acesso completo; `audit_logs` é somente leitura/inserção (sem exclusão).
- `sessions` e `rate_limits` não têm acesso direto pela role de runtime; são acessadas apenas por funções `SECURITY DEFINER` restritas.

**Funções `SECURITY DEFINER`** (com `search_path` fixo e `EXECUTE` revogado de `public`): `auth_find_user`, `auth_register_client`, `auth_session_create/lookup/touch/delete`, `rate_limit_hit`, `get_busy_intervals`, `create_public_booking`, `lookup_booking`, `cancel_public_booking`, `reschedule_public_booking`, `is_within_schedule`.

---

## Credenciais de demonstração

Criadas por `npm run db:seed` (senha única para todas): `Vertice@2026`

| Papel | E-mail | Acesso |
| --- | --- | --- |
| Administrador | `admin@vertice.demo` | `/admin` |
| Profissional | `rafael@vertice.demo` | `/barber` |
| Cliente | `cliente@vertice.demo` | `/minha-conta` |

> Esses dados existem apenas no ambiente de demonstração. Em produção, não rode o seed com dados fictícios como reais, troque a senha do admin, desative `demo_mode` nas configurações e remova os registros `is_demo`.

---

## Segurança

- **Senhas**: bcrypt com custo 12; nunca armazenadas em texto puro nem retornadas pela API.
- **Sessões**: token aleatório de 256 bits, apenas o hash SHA-256 fica no banco (`sessions`), cookie `vertice_session` `HttpOnly`, `SameSite=Lax`, `Secure` em produção, validade de 7 dias, invalidação no logout e sessão rejeitada ao desativar o usuário.
- **RBAC**: papéis `admin`, `barber`, `client` verificados em toda rota (`requireAuth`) e reforçados no banco pela RLS. Rotas `/admin/*`, `/barber/*` e `/minha-conta` protegidas nos layouts/páginas do servidor. Cada profissional só acessa a própria área; o cliente só acessa os próprios dados; o administrador não usa a área do profissional e vice-versa.
- **Acesso do profissional**: login individual vinculado ao cadastro em `barbers`; desativar o profissional (ou o usuário) revoga as sessões ativas e bloqueia login; redefinição de senha pelo administrador invalida a anterior; troca de senha exige a senha atual.
- **Recuperação de senha**: token aleatório de 256 bits, guardado apenas como hash SHA-256 em `password_reset_tokens` (sem acesso direto pela role de runtime), validade de 30 minutos, uso único; a resposta é sempre genérica (não revela se o e-mail existe) e o link nunca é devolvido pela API em produção.
- **Idempotência e integridade financeira**: crédito, estorno, expiração e resgate de pontos passam por funções transacionais no banco com chaves únicas; saldo nunca fica negativo; notas e comentários de avaliações são imutáveis (trigger); recompensa com resgates vinculados não pode ser excluída.
- **Gerenciamento do profissional**: cada operação do módulo exige a permissão individual correspondente (verificada em `requirePermission` na rota e nos triggers `barber_services_guard`, `barbers_self_guard`, `barber_gallery_guard` e `schedule_change_requests_guard` no banco) e usa o contexto RLS do próprio profissional (`app_barber_id()`), de modo que ele só lê e altera os próprios serviços, fotos, perfil, permissões e solicitações. Preço final, descontos e datas de promoção são recalculados e validados no servidor e no banco. O nome profissional só muda se `name_locked` estiver liberado. O profissional não altera pagamentos nem valores de agendamentos (trigger `appointments_barber_guard` grava `price_cents` e `duration_min` como snapshot no momento da contratação); `barber_change_history` é somente inserção/leitura para a role de runtime e registra valor anterior, valor novo e responsável. Uploads de imagem validam assinatura binária, tamanho máximo de 5 MB e, para profissionais, são restritos à pasta `barbeiros` do storage.
- **CSRF**: toda mutação (`POST/PUT/PATCH/DELETE`) exige o cabeçalho `X-Requested-With: vertice-web` e `Origin`/`Referer` do mesmo host.
- **Rate limiting**: persistido em banco por IP/e-mail/usuário (login por IP e por e-mail, cadastro, recuperação e redefinição de senha, agendamento, consulta, cancelamento, reagendamento, disponibilidade, resgate de recompensas, avaliações, denúncias e solicitações de folga).
- **Validação**: todo dado é validado no servidor com Zod antes de qualquer operação; o navegador nunca é fonte de verdade. Preços, durações, status e vínculos são sempre recalculados/validados no servidor e no banco.
- **SQL injection**: consultas parametrizadas em todas as chamadas; nenhuma concatenação de entrada de usuário.
- **XSS**: React escapa conteúdo por padrão; não há `dangerouslySetInnerHTML`; URLs de imagem restritas a caminhos relativos ou `http(s)`.
- **Auditoria**: operações relevantes (login, cadastro, CRUDs, mudanças de status, pagamentos, estornos, configurações) gravam em `audit_logs`.
- **Erros**: mensagens amigáveis sem vazamento de stack; detalhes só no log do servidor.

---

## Regra de faturamento

Um agendamento **nunca** entra na receita confirmada por estar `confirmed` ou `completed`. A receita confirmada considera exclusivamente pagamentos com `status = 'paid'` registrados em `payments`; estornos (`status = 'refunded'`) saem da receita e aparecem em linha própria. Pagamentos só podem ser registrados em atendimentos `completed`, um por agendamento (índice único).

---

## Testes

Com o servidor no ar (`npm run dev` ou `npm run start`) e o banco populado:

```bash
npm run test           # integração ponta a ponta via HTTP — sistema base (87 verificações)
npm run test:rls       # segurança do banco via conexão direta com a role vertice_app (198 verificações)
npm run test:expansion # integração ponta a ponta da expansão via HTTP (287 verificações)
npm run test:barber    # integração ponta a ponta do módulo do profissional via HTTP (214 verificações)
npm run typecheck      # TypeScript
npm run build          # build de produção
```

**`npm run test`** (`scripts/test-integration.mjs`) exercita as APIs reais (cookies, CSRF, RBAC) e ao final remove os registros de QA usando `DIRECT_DATABASE_URL`:
1. autenticação, cadastro, sessão, CSRF, login, permissões por papel;
2. criação de cliente, serviço e barbeiro (com login e agenda) pelo admin;
3. agendamento público: disponibilidade, criação, conflito, horário passado, fora do expediente, multi-profissional, consulta por código, reagendamento e cancelamento;
4. agenda administrativa: criação manual, reagendamento e transições de status;
5. pagamentos, estornos e integridade do faturamento;
6. painel do profissional: transições de status e isolamento;
7. bloqueios de agenda (folga/férias);
8. logout.

**`npm run test:rls`** (`scripts/test-rls.mjs`) conecta direto como `vertice_app` e verifica RLS forçada (27 tabelas), isolamento por visitante/cliente/profissional/admin, tentativas de escrita indevida, escalação de papel, superfície das funções `SECURITY DEFINER` (fidelidade, avaliações, denúncias, solicitações, recuperação de senha), efeitos e idempotência das funções de negócio em transações revertidas e a moderação administrativa sem adulteração de notas. Inclui o isolamento do módulo do profissional: permissões, galeria (leitura pública só de fotos visíveis e de profissional ativo), histórico somente leitura/inserção e solicitações de jornada. Não deixa resíduos no banco.

**`npm run test:expansion`** (`scripts/test-expansion.mjs`) exercita via HTTP todos os fluxos da expansão e remove os dados de QA ao final (restaurando as configurações originais):
1. cadastro, login, logout, CSRF, recuperação/redefinição de senha (token com hash, uso único, expiração), preferências e troca de senha do cliente;
2. agendamentos do cliente: listagem própria, isolamento entre clientes, reagendamento e cancelamento pelas regras da loja;
3. fidelidade: crédito após pagamento, bloqueio de crédito duplicado, estorno e bloqueio de estorno duplicado, resgate idempotente, saldo insuficiente, recompensa inativa/indisponível, uso/cancelamento de resgate com devolução, ajustes administrativos, categorias e progressão, desativação do programa;
4. avaliações: criação, unicidade por atendimento, bloqueio para não concluídos/cancelados/alheios, validações, médias públicas e por profissional, moderação sem alterar médias, respostas, denúncias, imutabilidade no banco e anonimização por preferência;
5. área do barbeiro: login individual, isolamento de agenda e dados entre profissionais, transições de status, folgas/férias/bloqueios com aprovação/recusa e efeito na disponibilidade, perfil, troca de senha, desativação/reativação e redefinição pelo administrador, 12 verificações de RBAC cruzado, comissões e desempenho calculados no backend.

**`npm run test:barber`** (`scripts/test-barber-management.mjs`) exercita via HTTP o módulo de gerenciamento personalizado do profissional e remove os dados de QA ao final (restaurando perfil, permissões, jornada, preços e nome de usuário):
1. RBAC: profissional não acessa rotas administrativas nem dados de outro profissional;
2. Meus Serviços: criação, validações, edição, vínculo a serviço do catálogo, ocultar/desativar/reativar;
3. Preços e Descontos: percentual, fixo, preço promocional, vigência agendada, promoções inválidas e incoerentes com o preço base;
4. Preservação do preço contratado: agendamento grava snapshot de preço e duração; mudança posterior de preço não altera o agendamento nem a consulta por código; serviço com agendamento não pode ser excluído; serviço oculto sai do site e do agendamento;
5. Galeria: envio, edição, substituição, foto principal sincronizada com o perfil, visibilidade na página pública, bloqueio de fotos de outro profissional, limite de 24 fotos e exclusão;
6. Perfil público: edição, validações de links, bloqueio/desbloqueio do nome pelo administrador, página pública com promoção ativa, botão de agendamento e 404 para perfil inexistente;
7. Permissões individuais: payload inválido, todas bloqueadas (403 em todas as operações), liberação de cada permissão isoladamente;
8. Disponibilidade: conflito com agendamento existente (409 com detalhes), cancelamento, recusa com motivo e aprovação administrativa com revalidação de conflitos;
9. Histórico de alterações: preço anterior/novo, desconto estruturado, descrição, nome, fotos, perfil, jornada e responsável, além da consulta administrativa por categoria;
10. Páginas: área do profissional, painel administrativo, site público (`/`, `/servicos`, `/agendar`, `/barbeiros/[slug]`).

---

## Scripts

| Comando | Descrição |
| --- | --- |
| `npm run dev` | Servidor de desenvolvimento na porta 3000. |
| `npm run build` / `npm run start` | Build e execução em produção. |
| `npm run typecheck` | Verificação de tipos TypeScript. |
| `npm run db:start` / `db:stop` / `db:status` | Controla o cluster PostgreSQL local (`.pgdata`, porta 54329). |
| `npm run db:migrate` | Aplica migrações pendentes em `db/migrations`. |
| `npm run db:seed` | Popula dados de demonstração. **Atenção:** trunca as tabelas de conteúdo antes de popular — não use em produção. |
| `npm run db:reset` | Recria o schema `public`, migra e roda o seed. |
| `npm run test` | Teste de integração ponta a ponta (sistema base). |
| `npm run test:rls` | Teste de segurança (RLS e funções) direto no banco. |
| `npm run test:expansion` | Teste de integração ponta a ponta da expansão (cliente, fidelidade, avaliações, barbeiro). |
| `npm run test:barber` | Teste de integração ponta a ponta do módulo de gerenciamento personalizado do profissional. |

---

## Implantação em produção (Supabase / PostgreSQL gerenciado)

1. **Banco**: crie o projeto (Supabase ou outro PostgreSQL gerenciado) e aplique `db/migrations/001_initial.sql`, `002_expansion.sql`, `003_barber_management.sql` e `004_barber_service_description_fix.sql` com uma conexão administrativa (`DIRECT_DATABASE_URL`). No Supabase, as migrações criam as policies para a role `vertice_app`; crie essa role com senha forte e `NOBYPASSRLS` (ou aponte `DATABASE_URL` para um usuário sem privilégios de bypass, ajustando os `GRANT`/policies para o nome da role).
2. **Conexões**: use a URL do pooler (porta 6543 no Supabase) em `DATABASE_URL` e a conexão direta em `DIRECT_DATABASE_URL` apenas para migrações.
3. **Ambiente**: defina `APP_SECRET` longo e aleatório, `DB_POOL_MAX` adequado ao pooler; para recuperação de senha por e-mail, configure `RESEND_API_KEY`, `MAIL_FROM` e `APP_URL` (sem eles o link só é registrado no log do servidor); nunca versione `.env.local`.
4. **Storage**: configure `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` e `SUPABASE_STORAGE_BUCKET` para uploads persistentes (em ambientes serverless o disco local é efêmero).
5. **Dados iniciais**: em produção, não rode `db:seed`. Crie o administrador e as configurações reais pelo painel/script próprio e mantenha `demo_mode = false`.
6. **Build**: `npm run build` e `npm run start` (ou plataforma compatível com Next.js). Sirva sempre em HTTPS (o cookie de sessão passa a usar `Secure` automaticamente).
7. **Verificação**: rode `npm run test:rls` apontando para o banco novo (com dados reais de demonstração apenas em ambiente de homologação) e `npm run test` contra a URL de homologação.

---

## Backup e recuperação

- **Dump lógico** (recomendado antes de cada migração e diariamente):
  ```bash
  pg_dump "$DIRECT_DATABASE_URL" --format=custom --file=backup-vertice-$(date +%Y%m%d).dump
  ```
- **Restauração**:
  ```bash
  pg_restore --clean --if-exists --no-owner --role=postgres --dbname="$DIRECT_DATABASE_URL" backup-vertice-AAAAMMDD.dump
  ```
- **PITR / backups automáticos**: no Supabase, habilite backups diários e Point-in-Time Recovery no plano; em PostgreSQL próprio, habilite `archive_mode`/`archive_command` (WAL) e `pg_basebackup` periódico.
- **Recomendação operacional**: guarde backups fora do servidor (criptografados), teste a restauração periodicamente em um banco separado e mantenha retenção mínima de 7 diários + 4 semanais.
- Após restaurar, rode `npm run db:migrate` para confirmar que o schema está na versão esperada e `npm run test:rls` para validar as políticas.

---

## LGPD e minimização de dados

- Coleta apenas os dados necessários para o atendimento: nome, e-mail, telefone e observações opcionais; clientes sem conta não têm senha.
- Dados financeiros restritos a administrador e ao profissional dono do atendimento.
- Endpoints públicos de disponibilidade e bloqueios expõem somente intervalos (`kind`, `start_at`, `end_at`), nunca dados de clientes.
- Consulta de reserva exige código + contato usado na reserva; respostas mascaram dados de contato.
- Logs de auditoria não armazenam senhas nem tokens; tokens de sessão e de recuperação de senha são guardados apenas como hash.
- Preferências de comunicação (e-mail, WhatsApp, promoções) e privacidade (`pref_public_reviews`) ficam no próprio cadastro do usuário e são respeitadas pelo backend; o cliente pode desativar a exibição do nome abreviado nas avaliações públicas, que passam a exibir "Cliente Vértice".
- Avaliações públicas exibem apenas notas, comentário, serviço, profissional e data — nunca e-mail, telefone ou nome completo; comentários ocultos pela moderação deixam de ser expostos.
- Exclusão de cliente com histórico é bloqueada por integridade (`ON DELETE RESTRICT`); a orientação é anonimizar/desativar em vez de excluir, preservando registros financeiros.
- Política de privacidade publicada em `/privacidade`.
