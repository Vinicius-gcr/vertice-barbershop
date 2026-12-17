'use client';

import { useState } from 'react';
import {
  ArrowDownRight, ArrowUpRight, BadgeCheck, CalendarClock, Gift, History, Loader2, Sparkles, Ticket, TriangleAlert,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Modal } from '@/components/ui/Modal';
import { ApiClientError, apiFetch } from '@/lib/client-api';
import { describeReward } from '@/lib/loyalty';
import { formatBRL, formatDateShort, formatDateTime, dateStrToShort } from '@/lib/format';
import type { ClientLoyaltyData, LoyaltyTransaction, RewardRedemption, RewardWithAvailability } from '@/types/expansion';
import { REWARD_TYPE_LABEL, TIER_LABEL, TIER_STYLE, TierBadge } from './parts';

const TX_LABEL: Record<string, string> = {
  earn: 'Crédito',
  redeem: 'Resgate',
  reversal: 'Estorno',
  adjustment: 'Ajuste',
  expire: 'Expiração',
};

const REDEMPTION_STATUS: Record<string, { label: string; className: string }> = {
  active: { label: 'Disponível', className: 'border-emerald-200 bg-emerald-50 text-emerald-800' },
  used: { label: 'Utilizado', className: 'border-ink/15 bg-ink/[0.05] text-ink/65' },
  expired: { label: 'Expirado', className: 'border-red-200 bg-red-50 text-red-700' },
  cancelled: { label: 'Cancelado', className: 'border-ink/15 bg-ink/[0.05] text-ink/55' },
};

function txTone(tx: LoyaltyTransaction) {
  if (tx.type === 'expire') return 'bg-red-50 text-red-700';
  if (tx.type === 'adjustment') return 'bg-violet-50 text-violet-700';
  if (tx.type === 'reversal') return 'bg-sky-50 text-sky-700';
  if (tx.points >= 0) return 'bg-emerald-50 text-emerald-700';
  return 'bg-copper/15 text-copper-deep';
}

type RedeemResult = { code: string; rewardName: string; pointsSpent: number; expiresAt: string | null };

export function LoyaltyTab({ loyalty, timezone, onRefresh }: { loyalty: ClientLoyaltyData; timezone: string; onRefresh: () => Promise<void> | void }) {
  const [target, setTarget] = useState<{ reward: RewardWithAvailability; key: string } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<RedeemResult | null>(null);

  function openRedeem(reward: RewardWithAvailability) {
    setError(null);
    const key = typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? `redeem:${crypto.randomUUID()}`
      : `redeem:${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
    setTarget({ reward, key });
  }

  async function handleRedeem() {
    if (!target || loading) return;
    setLoading(true);
    setError(null);
    try {
      const response = await apiFetch<{ redemption: RedeemResult }>('/api/account/loyalty/redeem', {
        method: 'POST',
        body: { rewardId: target.reward.id, idempotencyKey: target.key },
      });
      setResult(response.redemption);
      setTarget(null);
      toast.success(`Recompensa resgatada! Código ${response.redemption.code}`);
      await onRefresh();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Não foi possível concluir o resgate agora. Tente novamente.');
    } finally {
      setLoading(false);
    }
  }

  const resultStatus = result ? loyalty.redemptions.find((r) => r.code === result.code) : null;

  return (
    <div className="space-y-10">
      {!loyalty.enabled ? (
        <div className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3.5 text-[13px] leading-relaxed text-amber-900">
          <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
          <p>O programa de fidelidade está temporariamente desativado pela barbearia. Seus pontos e resgates continuam guardados.</p>
        </div>
      ) : null}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-[22px] border border-ink/10 bg-ink p-5 text-paper">
          <p className="flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-[0.14em] text-copper-soft"><Sparkles className="h-3.5 w-3.5" /> Saldo atual</p>
          <p className="mt-2 text-[32px] font-semibold leading-none tracking-[-0.04em] tabular-nums">{loyalty.balance.toLocaleString('pt-BR')}</p>
          <p className="mt-1.5 text-[11.5px] text-white/50">pontos disponíveis</p>
        </div>
        <div className="rounded-[22px] border border-ink/10 bg-white/60 p-5">
          <p className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-ink/40">Total acumulado</p>
          <p className="mt-2 text-[28px] font-semibold leading-none tracking-[-0.04em] text-ink tabular-nums">{loyalty.totalEarned.toLocaleString('pt-BR')}</p>
          <p className="mt-1.5 text-[11.5px] text-ink/45">pontos creditados</p>
        </div>
        <div className="rounded-[22px] border border-ink/10 bg-white/60 p-5">
          <p className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-ink/40">Total resgatado</p>
          <p className="mt-2 text-[28px] font-semibold leading-none tracking-[-0.04em] text-ink tabular-nums">{loyalty.totalRedeemed.toLocaleString('pt-BR')}</p>
          <p className="mt-1.5 text-[11.5px] text-ink/45">pontos utilizados</p>
        </div>
        <div className="rounded-[22px] border border-ink/10 bg-white/60 p-5">
          <p className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-ink/40">Total gasto confirmado</p>
          <p className="mt-2 text-[24px] font-semibold leading-none tracking-[-0.04em] text-ink tabular-nums">{formatBRL(loyalty.netSpentCents)}</p>
          <p className="mt-1.5 text-[11.5px] text-ink/45">base para sua categoria</p>
        </div>
      </div>

      {loyalty.expiringSoon ? (
        <div className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3.5 text-[13px] leading-relaxed text-amber-900">
          <CalendarClock className="mt-0.5 h-4 w-4 shrink-0" />
          <p>
            <strong className="font-semibold">{loyalty.expiringSoon.points} pontos</strong> expiram em{' '}
            <strong className="font-semibold">{formatDateShort(loyalty.expiringSoon.expiresAt, timezone)}</strong>. Use antes de expirar.
          </p>
        </div>
      ) : null}

      {/* Categoria */}
      <section className="rounded-[26px] border border-ink/10 bg-white/60 p-6 sm:p-7">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <span className="kicker text-copper-deep">Sua categoria</span>
            <div className="mt-2 flex items-center gap-3">
              <h2 className="text-[28px] font-semibold leading-none tracking-[-0.04em] text-ink">{TIER_LABEL[loyalty.tier]}</h2>
              <TierBadge tier={loyalty.tier} />
            </div>
            <p className="mt-2 text-[13px] text-ink/55">
              Calculada pelo total gasto confirmado: <strong className="font-semibold text-ink/75">{formatBRL(loyalty.netSpentCents)}</strong>
            </p>
          </div>
          {loyalty.nextTier ? (
            <div className="min-w-[200px] rounded-2xl bg-bone px-4 py-3 text-right">
              <p className="text-[10.5px] font-bold uppercase tracking-[0.12em] text-ink/40">Próxima categoria</p>
              <p className="mt-0.5 text-[15px] font-semibold text-ink">{loyalty.nextTier.label}</p>
              <p className="text-[12px] text-ink/55">Faltam {formatBRL(loyalty.nextTier.remainingCents)}</p>
            </div>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-copper/15 px-3.5 py-1.5 text-[12px] font-semibold text-copper-deep">
              <BadgeCheck className="h-4 w-4" /> Você está na categoria máxima
            </span>
          )}
        </div>

        {loyalty.nextTier ? (
          <div className="mt-5">
            <div className="h-2.5 overflow-hidden rounded-full bg-ink/[0.07]">
              <div className={`h-full rounded-full transition-all ${TIER_STYLE[loyalty.tier].bar}`} style={{ width: `${loyalty.nextTier.progressPercent}%` }} />
            </div>
            <div className="mt-1.5 flex justify-between text-[11.5px] font-medium text-ink/45">
              <span>{TIER_LABEL[loyalty.tier]}</span>
              <span>{loyalty.nextTier.progressPercent}% rumo a {loyalty.nextTier.label}</span>
              <span>{loyalty.nextTier.label}</span>
            </div>
          </div>
        ) : null}

        <div className="mt-6 grid gap-3 sm:grid-cols-3">
          {loyalty.tiers.map((tier) => (
            <div
              key={tier.key}
              className={`rounded-2xl border p-4 ${tier.reached ? 'border-ink/12 bg-white/70' : 'border-dashed border-ink/12 bg-transparent opacity-70'}`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2 text-[13px] font-semibold text-ink">
                  <span className={`h-2 w-2 rounded-full ${TIER_STYLE[tier.key].bar}`} /> {tier.label}
                </span>
                {tier.reached ? <BadgeCheck className="h-4 w-4 text-copper-deep" /> : null}
              </div>
              <p className="mt-1 text-[11.5px] text-ink/45">
                {tier.minCents === 0 ? 'Categoria inicial' : `A partir de ${formatBRL(tier.minCents)} gastos`}
              </p>
              {tier.benefits ? (
                <p className="mt-2 whitespace-pre-line text-[12px] leading-relaxed text-ink/65">{tier.benefits}</p>
              ) : (
                <p className="mt-2 text-[12px] italic text-ink/35">Vantagens em breve.</p>
              )}
            </div>
          ))}
        </div>
        <p className="mt-4 text-[11.5px] leading-relaxed text-ink/40">
          Você acumula {loyalty.pointsPerReal.toLocaleString('pt-BR')} ponto{loyalty.pointsPerReal === 1 ? '' : 's'} por cada R$ 1,00 efetivamente pago.
          {loyalty.expiryDays > 0 ? ` Os pontos creditados expiram em ${loyalty.expiryDays} dias.` : ' Os pontos não expiram.'}
        </p>
      </section>

      {/* Recompensas */}
      <section>
        <div className="flex items-end justify-between gap-4">
          <div>
            <span className="kicker text-copper-deep">Resgatar pontos</span>
            <h2 className="mt-1.5 text-[24px] font-semibold tracking-[-0.035em] text-ink">Recompensas disponíveis</h2>
          </div>
          <span className="text-[12px] text-ink/40">{loyalty.rewards.length} recompensa{loyalty.rewards.length === 1 ? '' : 's'}</span>
        </div>
        {loyalty.rewards.length === 0 ? (
          <p className="mt-5 rounded-2xl border border-dashed border-ink/15 px-6 py-10 text-center text-[13px] text-ink/50">
            Nenhuma recompensa cadastrada no momento. Continue acumulando pontos!
          </p>
        ) : (
          <div className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {loyalty.rewards.map((reward) => (
              <article key={reward.id} className="flex flex-col rounded-[24px] border border-ink/10 bg-white/60 p-5">
                <div className="flex items-start justify-between gap-3">
                  <span className="flex h-10 w-10 items-center justify-center rounded-full bg-copper/15 text-copper-deep">
                    <Gift className="h-[18px] w-[18px]" />
                  </span>
                  <span className="rounded-full bg-ink px-3 py-1 text-[11.5px] font-bold tabular-nums text-paper">
                    {reward.pointsCost.toLocaleString('pt-BR')} pts
                  </span>
                </div>
                <h3 className="mt-3.5 text-[16px] font-semibold leading-snug tracking-[-0.02em] text-ink">{reward.name}</h3>
                <p className="mt-1 text-[12.5px] font-medium text-copper-deep">{describeReward(reward)}</p>
                {reward.description ? <p className="mt-2 text-[12.5px] leading-relaxed text-ink/55">{reward.description}</p> : null}
                <ul className="mt-3 space-y-1 text-[11.5px] text-ink/45">
                  <li>Tipo: {REWARD_TYPE_LABEL[reward.discountType]}</li>
                  {reward.validityDays ? <li>Validade após o resgate: {reward.validityDays} dias</li> : <li>Sem prazo de validade após o resgate</li>}
                  {reward.availableUntil ? <li>Disponível até {dateStrToShort(reward.availableUntil)}</li> : null}
                </ul>
                {reward.rules ? (
                  <p className="mt-2.5 rounded-xl bg-bone px-3 py-2 text-[11.5px] leading-relaxed text-ink/55">
                    <span className="font-semibold text-ink/70">Regras:</span> {reward.rules}
                  </p>
                ) : null}
                <div className="mt-auto pt-4">
                  <Button
                    type="button"
                    variant={reward.canRedeem ? 'dark' : 'outline-dark'}
                    size="sm"
                    disabled={!reward.canRedeem}
                    onClick={() => openRedeem(reward)}
                    className="w-full"
                  >
                    <Ticket className="h-3.5 w-3.5" />
                    {reward.canRedeem ? 'Resgatar recompensa' : reward.unavailableReason ?? 'Indisponível'}
                  </Button>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      {/* Meus resgates */}
      {loyalty.redemptions.length > 0 ? (
        <section>
          <div className="flex items-end justify-between gap-4">
            <div>
              <span className="kicker text-ink/40">Histórico</span>
              <h2 className="mt-1.5 text-[24px] font-semibold tracking-[-0.035em] text-ink">Recompensas resgatadas</h2>
            </div>
          </div>
          <div className="mt-5 space-y-3">
            {loyalty.redemptions.map((redemption: RewardRedemption) => {
              const st = REDEMPTION_STATUS[redemption.status] ?? REDEMPTION_STATUS.cancelled;
              return (
                <article key={redemption.id} className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-2xl border border-ink/10 bg-white/60 px-5 py-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[14px] font-semibold text-ink">{redemption.rewardName}</span>
                      <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[10.5px] font-bold ${st.className}`}>{st.label}</span>
                    </div>
                    <p className="mt-1 text-[12px] text-ink/50">
                      Resgatado em {formatDateShort(redemption.createdAt, timezone)} · {redemption.pointsSpent.toLocaleString('pt-BR')} pontos
                      {redemption.expiresAt ? ` · Válido até ${formatDateShort(redemption.expiresAt, timezone)}` : ''}
                      {redemption.usedAt ? ` · Utilizado em ${formatDateShort(redemption.usedAt, timezone)}` : ''}
                    </p>
                    {redemption.rules ? <p className="mt-1 text-[11.5px] text-ink/40">Regras: {redemption.rules}</p> : null}
                  </div>
                  <div className="rounded-xl bg-ink px-4 py-2 text-center">
                    <p className="text-[9.5px] font-bold uppercase tracking-[0.16em] text-copper-soft">Código</p>
                    <p className="font-mono text-[15px] font-bold tracking-[0.12em] text-paper">{redemption.code}</p>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      ) : null}

      {/* Extrato */}
      <section>
        <div className="flex items-end justify-between gap-4">
          <div>
            <span className="kicker text-ink/40">Movimentações</span>
            <h2 className="mt-1.5 flex items-center gap-2 text-[24px] font-semibold tracking-[-0.035em] text-ink">
              <History className="h-5 w-5 text-ink/40" /> Extrato de pontos
            </h2>
          </div>
          <span className="text-[12px] text-ink/40">{loyalty.transactions.length} lançamento{loyalty.transactions.length === 1 ? '' : 's'}</span>
        </div>
        {loyalty.transactions.length === 0 ? (
          <p className="mt-5 rounded-2xl border border-dashed border-ink/15 px-6 py-10 text-center text-[13px] text-ink/50">
            Seus créditos, resgates, estornos e ajustes aparecerão aqui.
          </p>
        ) : (
          <ul className="mt-5 divide-y divide-ink/[0.06] overflow-hidden rounded-[24px] border border-ink/10 bg-white/60">
            {loyalty.transactions.map((tx) => (
              <li key={tx.id} className="flex items-center gap-3.5 px-4 py-3.5 sm:px-5">
                <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${txTone(tx)}`}>
                  {tx.points >= 0 ? <ArrowUpRight className="h-4 w-4" /> : <ArrowDownRight className="h-4 w-4" />}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-semibold text-ink">{tx.description || TX_LABEL[tx.type]}</p>
                  <p className="text-[11.5px] text-ink/45">
                    {TX_LABEL[tx.type]} · {formatDateTime(tx.createdAt, timezone)}
                    {tx.type === 'earn' && tx.expiresAt ? ` · expira em ${formatDateShort(tx.expiresAt, timezone)}` : ''}
                  </p>
                </div>
                <span className={`shrink-0 text-[14px] font-bold tabular-nums ${tx.points >= 0 ? 'text-emerald-700' : 'text-ink/70'}`}>
                  {tx.points > 0 ? '+' : ''}{tx.points.toLocaleString('pt-BR')} pts
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <ConfirmDialog
        open={Boolean(target)}
        tone="default"
        title="Resgatar recompensa?"
        description={target ? (
          <>
            Você usará <strong className="font-semibold text-ink">{target.reward.pointsCost.toLocaleString('pt-BR')} pontos</strong> para resgatar{' '}
            <strong className="font-semibold text-ink">{target.reward.name}</strong>. Seu saldo após o resgate será de{' '}
            <strong className="font-semibold text-ink">{(loyalty.balance - target.reward.pointsCost).toLocaleString('pt-BR')} pontos</strong>.
            {target.reward.validityDays ? ` O cupom vale por ${target.reward.validityDays} dias após o resgate.` : ''}
          </>
        ) : ''}
        confirmLabel={loading ? 'Resgatando…' : 'Confirmar resgate'}
        cancelLabel="Agora não"
        loading={loading}
        error={error}
        onConfirm={() => void handleRedeem()}
        onClose={() => {
          if (!loading) {
            setTarget(null);
            setError(null);
          }
        }}
      />

      <Modal
        open={Boolean(result)}
        onClose={() => setResult(null)}
        title="Recompensa resgatada!"
        description="Apresente o código abaixo ao profissional na hora do atendimento."
        size="sm"
        footer={<Button type="button" variant="dark" onClick={() => setResult(null)}>Fechar</Button>}
      >
        {result ? (
          <div className="text-center">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-copper/15 text-copper-deep">
              <Gift className="h-6 w-6" />
            </div>
            <p className="mt-3 text-[16px] font-semibold text-ink">{result.rewardName}</p>
            <p className="mt-1 text-[12.5px] text-ink/50">{result.pointsSpent.toLocaleString('pt-BR')} pontos utilizados</p>
            <div className="mx-auto mt-4 inline-block rounded-2xl bg-ink px-6 py-3">
              <p className="text-[9.5px] font-bold uppercase tracking-[0.18em] text-copper-soft">Código do resgate</p>
              <p className="mt-0.5 font-mono text-[26px] font-bold tracking-[0.16em] text-paper">{result.code}</p>
            </div>
            {result.expiresAt ? (
              <p className="mt-3 text-[12px] text-ink/50">Válido até {formatDateShort(result.expiresAt, timezone)}</p>
            ) : null}
            {resultStatus?.rules ? (
              <p className="mt-3 rounded-xl bg-bone px-4 py-2.5 text-left text-[12px] leading-relaxed text-ink/55">
                <span className="font-semibold text-ink/70">Regras:</span> {resultStatus.rules}
              </p>
            ) : null}
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
