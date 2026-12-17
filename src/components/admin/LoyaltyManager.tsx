'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeftRight, Gift, Loader2, Pencil, Percent, Plus, RefreshCw, Save, Search, Settings2, Ticket, Trash2, Users,
  type LucideIcon,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { ImageUploadField } from '@/components/admin/ImageUploadField';
import {
  AdminPageHeader, EmptyState, Field, FormError, Pagination, SectionCard, TableSkeleton, Toggle, useDebounced,
} from '@/components/admin/AdminUI';
import { REWARD_TYPE_LABEL, TIER_LABEL, TierBadge } from '@/components/account/parts';
import { ApiClientError, apiFetch } from '@/lib/client-api';
import { describeReward } from '@/lib/loyalty';
import { dateStrToShort, formatBRL, formatDateShort, formatDateTime, formatPhone, initials } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { AdminListResponse, AdminService } from '@/types/admin';
import type {
  AdminLoyaltyClient, AdminLoyaltyConfig, LoyaltyTransaction, LoyaltyTxType, Reward, RewardDiscountType,
  RewardRedemption, RedemptionStatus,
} from '@/types/expansion';

type TabKey = 'config' | 'rewards' | 'redemptions' | 'transactions' | 'clients';

const TABS: Array<{ key: TabKey; label: string; icon: LucideIcon }> = [
  { key: 'config', label: 'Configuração', icon: Settings2 },
  { key: 'rewards', label: 'Recompensas', icon: Gift },
  { key: 'redemptions', label: 'Resgates', icon: Ticket },
  { key: 'transactions', label: 'Movimentações', icon: ArrowLeftRight },
  { key: 'clients', label: 'Clientes', icon: Users },
];

type AdjustRequest = { clientId: string; name: string; token: number } | null;
type ClientRef = { clientId: string; name: string };

function centsToInput(cents: number) {
  return (cents / 100).toFixed(2).replace('.', ',');
}

function parseCents(value: string) {
  const normalized = value.replace(/\./g, '').replace(',', '.').trim();
  if (!normalized) return NaN;
  return Math.round(Number(normalized) * 100);
}

function parseDecimal(value: string) {
  const normalized = value.replace(',', '.').trim();
  if (!normalized) return NaN;
  return Number(normalized);
}

function errorMessage(err: unknown, fallback: string) {
  return err instanceof ApiClientError ? err.message : fallback;
}

export function LoyaltyManager({ timezone }: { timezone: string }) {
  const [tab, setTab] = useState<TabKey>('config');
  const [pendingAdjust, setPendingAdjust] = useState<AdjustRequest>(null);
  const [txClientFilter, setTxClientFilter] = useState<ClientRef | null>(null);

  function requestAdjust(client: ClientRef | null) {
    setTab('transactions');
    setPendingAdjust({ clientId: client?.clientId ?? '', name: client?.name ?? '', token: Date.now() });
  }

  return (
    <div>
      <AdminPageHeader
        kicker="Relacionamento"
        title="Fidelidade"
        description="Configure o acúmulo de pontos, as categorias, o catálogo de recompensas, os resgates e os ajustes administrativos."
      />

      <div className="mb-6 flex gap-1.5 overflow-x-auto rounded-2xl border border-ink/[0.07] bg-white/70 p-1.5">
        {TABS.map((item) => {
          const Icon = item.icon;
          const active = tab === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => setTab(item.key)}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-4 text-[12.5px] font-semibold transition-colors',
                active ? 'bg-ink text-paper shadow-sm' : 'text-ink/60 hover:bg-ink/[0.05] hover:text-ink',
              )}
            >
              <Icon className="h-3.5 w-3.5" strokeWidth={1.9} />
              {item.label}
            </button>
          );
        })}
      </div>

      {tab === 'config' ? <ConfigTab /> : null}
      {tab === 'rewards' ? <RewardsTab /> : null}
      {tab === 'redemptions' ? <RedemptionsTab timezone={timezone} /> : null}
      {tab === 'transactions' ? (
        <TransactionsTab
          timezone={timezone}
          clientFilter={txClientFilter}
          onClearClientFilter={() => setTxClientFilter(null)}
          adjustRequest={pendingAdjust}
          onAdjustRequestHandled={() => setPendingAdjust(null)}
        />
      ) : null}
      {tab === 'clients' ? (
        <ClientsTab
          timezone={timezone}
          onAdjust={(client) => requestAdjust(client)}
          onExtrato={(client) => {
            setTxClientFilter(client);
            setTab('transactions');
          }}
        />
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Configuração                                                        */
/* ------------------------------------------------------------------ */

type ConfigForm = {
  loyaltyEnabled: boolean;
  pointsPerReal: string;
  expiryDays: string;
  tierSilverMinCents: string;
  tierGoldMinCents: string;
  tierBronzeBenefits: string;
  tierSilverBenefits: string;
  tierGoldBenefits: string;
  defaultCommissionPercent: string;
};

function configToForm(c: AdminLoyaltyConfig): ConfigForm {
  return {
    loyaltyEnabled: c.loyaltyEnabled,
    pointsPerReal: String(c.pointsPerReal).replace('.', ','),
    expiryDays: String(c.expiryDays),
    tierSilverMinCents: centsToInput(c.tierSilverMinCents),
    tierGoldMinCents: centsToInput(c.tierGoldMinCents),
    tierBronzeBenefits: c.tierBronzeBenefits,
    tierSilverBenefits: c.tierSilverBenefits,
    tierGoldBenefits: c.tierGoldBenefits,
    defaultCommissionPercent: String(c.defaultCommissionPercent).replace('.', ','),
  };
}

function ConfigTab() {
  const [config, setConfig] = useState<AdminLoyaltyConfig | null>(null);
  const [form, setForm] = useState<ConfigForm | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [commissionDraft, setCommissionDraft] = useState<Record<string, string>>({});
  const [savingBarber, setSavingBarber] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ config: AdminLoyaltyConfig }>('/api/admin/loyalty/config');
      setConfig(res.config);
      setForm(configToForm(res.config));
      setCommissionDraft(
        Object.fromEntries(res.config.barbers.map((b) => [b.id, b.commissionPercent === null ? '' : String(b.commissionPercent)])),
      );
    } catch (err) {
      setError(errorMessage(err, 'Não foi possível carregar a configuração.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  function patch(key: keyof ConfigForm, value: string | boolean) {
    setForm((prev) => (prev ? { ...prev, [key]: value } : prev));
  }

  async function handleSave() {
    if (!form || saving) return;
    const errs: Record<string, string> = {};
    const ppr = parseDecimal(form.pointsPerReal);
    if (!Number.isFinite(ppr) || ppr < 0.01 || ppr > 100) errs.pointsPerReal = 'Informe um valor entre 0,01 e 100.';
    const expiry = form.expiryDays.trim() === '' ? NaN : Number(form.expiryDays.trim());
    if (!Number.isInteger(expiry) || expiry < 0 || expiry > 3650) errs.expiryDays = 'Use um número inteiro entre 0 e 3650 (0 = sem expiração).';
    const silver = parseCents(form.tierSilverMinCents);
    const gold = parseCents(form.tierGoldMinCents);
    if (!Number.isFinite(silver) || silver < 0) errs.tierSilverMinCents = 'Informe um valor em reais (ex.: 300,00).';
    if (!Number.isFinite(gold) || gold < 0) errs.tierGoldMinCents = 'Informe um valor em reais (ex.: 800,00).';
    else if (Number.isFinite(silver) && gold < silver) errs.tierGoldMinCents = 'A faixa Ouro deve ser maior ou igual à faixa Prata.';
    const dc = parseDecimal(form.defaultCommissionPercent);
    if (!Number.isFinite(dc) || dc < 0 || dc > 100) errs.defaultCommissionPercent = 'Informe um percentual entre 0 e 100.';
    setFieldErrors(errs);
    if (Object.keys(errs).length) {
      setFormError('Revise os campos destacados.');
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      const res = await apiFetch<{ config: AdminLoyaltyConfig }>('/api/admin/loyalty/config', {
        method: 'PUT',
        body: {
          loyaltyEnabled: form.loyaltyEnabled,
          loyaltyPointsPerReal: ppr,
          loyaltyExpiryDays: expiry,
          tierSilverMinCents: silver,
          tierGoldMinCents: gold,
          tierBronzeBenefits: form.tierBronzeBenefits.trim(),
          tierSilverBenefits: form.tierSilverBenefits.trim(),
          tierGoldBenefits: form.tierGoldBenefits.trim(),
          defaultCommissionPercent: dc,
        },
      });
      setConfig(res.config);
      setForm(configToForm(res.config));
      setCommissionDraft(
        Object.fromEntries(res.config.barbers.map((b) => [b.id, b.commissionPercent === null ? '' : String(b.commissionPercent)])),
      );
      toast.success('Configurações de fidelidade salvas.');
    } catch (err) {
      if (err instanceof ApiClientError) {
        setFieldErrors(err.fieldErrors);
        setFormError(Object.keys(err.fieldErrors).length ? 'Revise os campos destacados.' : err.message);
      } else {
        setFormError('Não foi possível salvar as configurações.');
      }
    } finally {
      setSaving(false);
    }
  }

  async function saveCommission(barberId: string) {
    if (savingBarber) return;
    const raw = (commissionDraft[barberId] ?? '').trim();
    let pct: number | null = null;
    if (raw !== '') {
      pct = parseDecimal(raw);
      if (!Number.isFinite(pct) || pct < 0 || pct > 100) {
        toast.error('Informe uma comissão entre 0 e 100, ou deixe vazio para usar o padrão.');
        return;
      }
    }
    setSavingBarber(barberId);
    try {
      const res = await apiFetch<{ barber: { id: string; name: string; commissionPercent: number | null; effectivePercent: number } }>(
        '/api/admin/commissions',
        { method: 'PUT', body: { barberId, commissionPercent: pct } },
      );
      setConfig((prev) => (prev ? { ...prev, barbers: prev.barbers.map((b) => (b.id === barberId ? res.barber : b)) } : prev));
      setCommissionDraft((prev) => ({ ...prev, [barberId]: res.barber.commissionPercent === null ? '' : String(res.barber.commissionPercent) }));
      toast.success(`Comissão de ${res.barber.name} atualizada para ${res.barber.effectivePercent}%.`);
    } catch (err) {
      toast.error(errorMessage(err, 'Não foi possível salvar a comissão.'));
    } finally {
      setSavingBarber(null);
    }
  }

  if (loading) {
    return <SectionCard><TableSkeleton rows={5} /></SectionCard>;
  }
  if (error || !form) {
    return (
      <SectionCard>
        <EmptyState
          icon={Gift}
          title="Configuração indisponível"
          description={error ?? 'Tente novamente em instantes.'}
          action={<Button type="button" variant="dark" size="sm" onClick={() => void load()}><RefreshCw className="h-3.5 w-3.5" />Tentar novamente</Button>}
        />
      </SectionCard>
    );
  }

  return (
    <div className="space-y-6">
      <SectionCard
        title="Regras do programa"
        description="Defina como os pontos são acumulados e como as categorias são calculadas."
        actions={
          <Button type="button" variant="dark" size="sm" onClick={() => void handleSave()} disabled={saving}>
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
            Salvar configurações
          </Button>
        }
      >
        <div className="space-y-5">
          <div className="flex items-start justify-between gap-4 rounded-xl border border-ink/[0.08] bg-bone/40 px-4 py-3.5">
            <div>
              <p className="text-[13px] font-semibold text-ink">Programa de fidelidade ativo</p>
              <p className="mt-0.5 text-[12px] leading-relaxed text-ink/55">
                Quando desativado, novos acúmulos e resgates são bloqueados. Os saldos e o histórico existentes são preservados.
              </p>
            </div>
            <Toggle checked={form.loyaltyEnabled} onChange={(next) => patch('loyaltyEnabled', next)} label="Programa de fidelidade ativo" />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Field label="Pontos por R$ 1,00 pago" htmlFor="cfg-ppr" error={fieldErrors.pointsPerReal} hint="Ex.: 1 = cada R$ 1,00 efetivamente pago gera 1 ponto.">
              <input id="cfg-ppr" inputMode="decimal" value={form.pointsPerReal} onChange={(e) => patch('pointsPerReal', e.target.value)} className="field-input" />
            </Field>
            <Field label="Validade dos pontos (dias)" htmlFor="cfg-expiry" error={fieldErrors.expiryDays} hint="Use 0 para pontos sem data de expiração.">
              <input id="cfg-expiry" inputMode="numeric" value={form.expiryDays} onChange={(e) => patch('expiryDays', e.target.value)} className="field-input" />
            </Field>
            <Field label="Comissão padrão (%)" htmlFor="cfg-commission" error={fieldErrors.defaultCommissionPercent} hint="Aplicada aos profissionais sem comissão própria.">
              <input id="cfg-commission" inputMode="decimal" value={form.defaultCommissionPercent} onChange={(e) => patch('defaultCommissionPercent', e.target.value)} className="field-input" />
            </Field>
          </div>
          <FormError message={formError} />
        </div>
      </SectionCard>

      <SectionCard
        title="Categorias de fidelidade"
        description="As categorias consideram o total efetivamente pago pelo cliente (pagamentos registrados e não estornados)."
      >
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <div className="rounded-2xl border border-ink/[0.08] bg-white p-4">
            <div className="flex items-center justify-between">
              <p className="text-[13px] font-semibold text-ink">Bronze</p>
              <TierBadge tier="bronze" />
            </div>
            <p className="mt-1 text-[12px] text-ink/50">Categoria inicial — todos os clientes começam aqui.</p>
            <Field label="Benefícios (opcional)" htmlFor="cfg-bronze-benefits" error={fieldErrors.tierBronzeBenefits} className="mt-3">
              <textarea
                id="cfg-bronze-benefits"
                value={form.tierBronzeBenefits}
                onChange={(e) => patch('tierBronzeBenefits', e.target.value)}
                rows={3}
                maxLength={600}
                className="field-input min-h-[84px] resize-y"
                placeholder="Ex.: acesso ao programa de pontos"
              />
            </Field>
          </div>

          <div className="rounded-2xl border border-ink/[0.08] bg-white p-4">
            <div className="flex items-center justify-between">
              <p className="text-[13px] font-semibold text-ink">Prata</p>
              <TierBadge tier="silver" />
            </div>
            <Field label="Gasto confirmado mínimo (R$)" htmlFor="cfg-silver-min" error={fieldErrors.tierSilverMinCents} className="mt-3">
              <input id="cfg-silver-min" inputMode="decimal" value={form.tierSilverMinCents} onChange={(e) => patch('tierSilverMinCents', e.target.value)} className="field-input" />
            </Field>
            <Field label="Benefícios (opcional)" htmlFor="cfg-silver-benefits" error={fieldErrors.tierSilverBenefits} className="mt-3">
              <textarea
                id="cfg-silver-benefits"
                value={form.tierSilverBenefits}
                onChange={(e) => patch('tierSilverBenefits', e.target.value)}
                rows={3}
                maxLength={600}
                className="field-input min-h-[84px] resize-y"
                placeholder="Ex.: prioridade em horários de pico"
              />
            </Field>
          </div>

          <div className="rounded-2xl border border-copper/30 bg-copper/[0.04] p-4">
            <div className="flex items-center justify-between">
              <p className="text-[13px] font-semibold text-ink">Ouro</p>
              <TierBadge tier="gold" />
            </div>
            <Field label="Gasto confirmado mínimo (R$)" htmlFor="cfg-gold-min" error={fieldErrors.tierGoldMinCents} className="mt-3">
              <input id="cfg-gold-min" inputMode="decimal" value={form.tierGoldMinCents} onChange={(e) => patch('tierGoldMinCents', e.target.value)} className="field-input" />
            </Field>
            <Field label="Benefícios (opcional)" htmlFor="cfg-gold-benefits" error={fieldErrors.tierGoldBenefits} className="mt-3">
              <textarea
                id="cfg-gold-benefits"
                value={form.tierGoldBenefits}
                onChange={(e) => patch('tierGoldBenefits', e.target.value)}
                rows={3}
                maxLength={600}
                className="field-input min-h-[84px] resize-y"
                placeholder="Ex.: brinde mensal e atendimento VIP"
              />
            </Field>
          </div>
        </div>
        <p className="mt-4 text-[11.5px] leading-relaxed text-ink/45">
          O cliente atual = {TIER_LABEL.bronze} (até {formatBRL(parseCents(form.tierSilverMinCents) || 0)}), {TIER_LABEL.silver} (a partir de{' '}
          {formatBRL(parseCents(form.tierSilverMinCents) || 0)}) e {TIER_LABEL.gold} (a partir de {formatBRL(parseCents(form.tierGoldMinCents) || 0)}).
        </p>
      </SectionCard>

      <SectionCard
        title="Comissões por profissional"
        description="Cada comissão é salva individualmente. Deixe o campo vazio para usar a comissão padrão."
      >
        {config && config.barbers.length > 0 ? (
          <div className="divide-y divide-ink/[0.06]">
            {config.barbers.map((barber) => (
              <div key={barber.id} className="flex flex-col gap-3 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="truncate text-[13px] font-semibold text-ink">{barber.name}</p>
                  <p className="text-[11.5px] text-ink/50">
                    Comissão efetiva: <span className="font-semibold text-ink/70">{barber.effectivePercent}%</span>
                    {barber.commissionPercent === null ? ' (padrão)' : ' (individual)'}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <div className="relative">
                    <input
                      inputMode="decimal"
                      value={commissionDraft[barber.id] ?? ''}
                      onChange={(e) => setCommissionDraft((prev) => ({ ...prev, [barber.id]: e.target.value }))}
                      placeholder={`Padrão (${config.defaultCommissionPercent}%)`}
                      aria-label={`Comissão de ${barber.name} em %`}
                      className="field-input h-9! w-[160px] pr-8 text-[12.5px]"
                    />
                    <Percent className="pointer-events-none absolute right-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink/35" />
                  </div>
                  <Button type="button" variant="outline-dark" size="sm" onClick={() => void saveCommission(barber.id)} disabled={savingBarber === barber.id}>
                    {savingBarber === barber.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                    Salvar
                  </Button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <EmptyState icon={Users} title="Nenhum profissional cadastrado" description="Cadastre barbeiros para definir comissões individuais." compact />
        )}
      </SectionCard>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Recompensas                                                         */
/* ------------------------------------------------------------------ */

type RewardFormState = {
  name: string;
  description: string;
  imageUrl: string;
  pointsCost: string;
  discountType: RewardDiscountType;
  discountValue: string;
  serviceId: string;
  rules: string;
  validityDays: string;
  availableFrom: string;
  availableUntil: string;
  active: boolean;
  sortOrder: string;
};

const EMPTY_REWARD: RewardFormState = {
  name: '', description: '', imageUrl: '', pointsCost: '', discountType: 'fixed', discountValue: '', serviceId: '',
  rules: '', validityDays: '', availableFrom: '', availableUntil: '', active: true, sortOrder: '0',
};

function rewardToForm(r: Reward): RewardFormState {
  return {
    name: r.name,
    description: r.description,
    imageUrl: r.imageUrl ?? '',
    pointsCost: String(r.pointsCost),
    discountType: r.discountType,
    discountValue:
      r.discountType === 'fixed' ? centsToInput(r.discountValue) : r.discountType === 'percent' ? String(r.discountValue) : '',
    serviceId: r.serviceId ?? '',
    rules: r.rules,
    validityDays: r.validityDays === null ? '' : String(r.validityDays),
    availableFrom: r.availableFrom ?? '',
    availableUntil: r.availableUntil ?? '',
    active: r.active,
    sortOrder: String(r.sortOrder),
  };
}

function rewardPayload(r: Reward, overrides: Partial<{ active: boolean }> = {}) {
  return {
    name: r.name,
    description: r.description,
    imageUrl: r.imageUrl,
    pointsCost: r.pointsCost,
    discountType: r.discountType,
    discountValue: r.discountType === 'free_service' ? 0 : r.discountValue,
    serviceId: r.serviceId,
    rules: r.rules,
    validityDays: r.validityDays,
    availableFrom: r.availableFrom,
    availableUntil: r.availableUntil,
    active: overrides.active ?? r.active,
    sortOrder: r.sortOrder,
  };
}

const REWARD_TYPES: RewardDiscountType[] = ['fixed', 'percent', 'free_service'];

function RewardsTab() {
  const [rewards, setRewards] = useState<Reward[]>([]);
  const [services, setServices] = useState<AdminService[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Reward | null>(null);
  const [form, setForm] = useState<RewardFormState>(EMPTY_REWARD);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [deleting, setDeleting] = useState<Reward | null>(null);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [rw, sv] = await Promise.all([
        apiFetch<{ rewards: Reward[] }>('/api/admin/loyalty/rewards'),
        apiFetch<{ items: AdminService[] }>('/api/admin/services'),
      ]);
      setRewards(rw.rewards);
      setServices(sv.items);
    } catch (err) {
      setError(errorMessage(err, 'Não foi possível carregar as recompensas.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  function patch<K extends keyof RewardFormState>(key: K, value: RewardFormState[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
    setFieldErrors((prev) => {
      if (!prev[key as string]) return prev;
      const next = { ...prev };
      delete next[key as string];
      return next;
    });
  }

  function openCreate() {
    setEditing(null);
    setForm(EMPTY_REWARD);
    setFieldErrors({});
    setFormError(null);
    setModalOpen(true);
  }

  function openEdit(reward: Reward) {
    setEditing(reward);
    setForm(rewardToForm(reward));
    setFieldErrors({});
    setFormError(null);
    setModalOpen(true);
  }

  async function handleSubmit() {
    if (saving) return;
    const errs: Record<string, string> = {};
    const name = form.name.trim();
    if (name.length < 2) errs.name = 'Informe o nome da recompensa.';
    const pointsCost = Math.round(Number(form.pointsCost.trim()));
    if (!Number.isFinite(pointsCost) || pointsCost < 1) errs.pointsCost = 'Informe o custo em pontos (mínimo 1).';
    let discountValue = 0;
    if (form.discountType === 'fixed') {
      const cents = parseCents(form.discountValue);
      if (!Number.isFinite(cents) || cents < 100) errs.discountValue = 'Informe o valor do desconto em reais (mínimo R$ 1,00).';
      else discountValue = cents;
    } else if (form.discountType === 'percent') {
      const pct = Math.round(parseDecimal(form.discountValue));
      if (!Number.isFinite(pct) || pct < 1 || pct > 100) errs.discountValue = 'Informe um percentual entre 1 e 100.';
      else discountValue = pct;
    }
    if (form.discountType === 'free_service' && !form.serviceId) errs.serviceId = 'Selecione o serviço gratuito.';
    let validityDays: number | null = null;
    if (form.validityDays.trim() !== '') {
      validityDays = Number(form.validityDays.trim());
      if (!Number.isInteger(validityDays) || validityDays < 1 || validityDays > 3650) errs.validityDays = 'Validade entre 1 e 3650 dias (ou deixe vazio).';
    }
    if (form.availableFrom && form.availableUntil && form.availableUntil < form.availableFrom) errs.availableUntil = 'A data final deve ser depois da inicial.';
    const sortOrder = Number(form.sortOrder.trim() === '' ? '0' : form.sortOrder.trim());
    if (!Number.isInteger(sortOrder) || sortOrder < 0 || sortOrder > 999) errs.sortOrder = 'Ordem entre 0 e 999.';
    if (Object.keys(errs).length) {
      setFieldErrors(errs);
      setFormError(null);
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      const body = {
        name,
        description: form.description.trim(),
        imageUrl: form.imageUrl.trim() || null,
        pointsCost,
        discountType: form.discountType,
        discountValue,
        serviceId: form.serviceId || null,
        rules: form.rules.trim(),
        validityDays,
        availableFrom: form.availableFrom || null,
        availableUntil: form.availableUntil || null,
        active: form.active,
        sortOrder,
      };
      if (editing) {
        await apiFetch(`/api/admin/loyalty/rewards/${editing.id}`, { method: 'PUT', body });
        toast.success('Recompensa atualizada.');
      } else {
        await apiFetch('/api/admin/loyalty/rewards', { method: 'POST', body });
        toast.success('Recompensa criada.');
      }
      setModalOpen(false);
      await load();
    } catch (err) {
      if (err instanceof ApiClientError) {
        setFieldErrors(err.fieldErrors);
        setFormError(Object.keys(err.fieldErrors).length ? 'Revise os campos destacados.' : err.message);
      } else {
        setFormError('Não foi possível salvar a recompensa.');
      }
    } finally {
      setSaving(false);
    }
  }

  async function toggleActive(reward: Reward) {
    if (busyId) return;
    setBusyId(reward.id);
    try {
      const res = await apiFetch<{ reward: Reward }>(`/api/admin/loyalty/rewards/${reward.id}`, {
        method: 'PUT',
        body: rewardPayload(reward, { active: !reward.active }),
      });
      setRewards((prev) => prev.map((item) => (item.id === reward.id ? res.reward : item)));
      toast.success(res.reward.active ? `"${res.reward.name}" está ativa.` : `"${res.reward.name}" foi desativada.`);
    } catch (err) {
      toast.error(errorMessage(err, 'Não foi possível alterar a recompensa.'));
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete() {
    if (!deleting || deleteLoading) return;
    setDeleteLoading(true);
    setDeleteError(null);
    try {
      await apiFetch(`/api/admin/loyalty/rewards/${deleting.id}`, { method: 'DELETE' });
      toast.success(`Recompensa "${deleting.name}" excluída.`);
      setDeleting(null);
      await load();
    } catch (err) {
      setDeleteError(errorMessage(err, 'Não foi possível excluir a recompensa.'));
    } finally {
      setDeleteLoading(false);
    }
  }

  const serviceOptions = services.filter((s) => s.active || s.id === form.serviceId);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[12.5px] text-ink/55">
          {loading ? 'Carregando…' : `${rewards.length} ${rewards.length === 1 ? 'recompensa cadastrada' : 'recompensas cadastradas'}`}
        </p>
        <div className="flex items-center gap-2">
          <Button type="button" variant="outline-dark" size="sm" onClick={() => void load()} disabled={loading}>
            <RefreshCw className={cn('h-3.5 w-3.5', loading && 'animate-spin')} />
            Atualizar
          </Button>
          <Button type="button" variant="dark" size="sm" onClick={openCreate}>
            <Plus className="h-3.5 w-3.5" />
            Nova recompensa
          </Button>
        </div>
      </div>

      {error ? (
        <SectionCard><FormError message={error} /></SectionCard>
      ) : loading ? (
        <SectionCard><TableSkeleton rows={4} /></SectionCard>
      ) : rewards.length === 0 ? (
        <SectionCard>
          <EmptyState
            icon={Gift}
            title="Nenhuma recompensa cadastrada"
            description="Crie recompensas como descontos, serviços gratuitos ou vantagens exclusivas para os clientes resgatarem com pontos."
            action={<Button type="button" variant="dark" size="sm" onClick={openCreate}><Plus className="h-3.5 w-3.5" />Criar primeira recompensa</Button>}
          />
        </SectionCard>
      ) : (
        <div className="grid grid-cols-1 gap-3">
          {rewards.map((reward) => (
            <article key={reward.id} className={cn('admin-surface p-4', !reward.active && 'opacity-70')}>
              <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
                {reward.imageUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={reward.imageUrl} alt="" className="h-20 w-20 shrink-0 rounded-xl border border-ink/10 object-cover" />
                ) : (
                  <span className="flex h-20 w-20 shrink-0 items-center justify-center rounded-xl border border-ink/10 bg-bone/60 text-ink/35">
                    <Gift className="h-6 w-6" strokeWidth={1.6} />
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <h3 className="text-[14px] font-semibold tracking-[-0.02em] text-ink">{reward.name}</h3>
                    <span className={cn(
                      'rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.1em]',
                      reward.active ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-ink/15 bg-ink/[0.05] text-ink/55',
                    )}>
                      {reward.active ? 'Ativa' : 'Inativa'}
                    </span>
                    {reward.isDemo ? (
                      <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.1em] text-amber-800">Demo</span>
                    ) : null}
                  </div>
                  <p className="mt-1 text-[12.5px] font-medium text-ink/70">{describeReward(reward)}</p>
                  {reward.description ? <p className="mt-1 text-[12.5px] leading-relaxed text-ink/55">{reward.description}</p> : null}
                  <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11.5px] text-ink/50">
                    <span><strong className="font-semibold text-ink/75">{reward.pointsCost.toLocaleString('pt-BR')} pts</strong></span>
                    <span>Tipo: {REWARD_TYPE_LABEL[reward.discountType]}</span>
                    <span>Validade: {reward.validityDays ? `${reward.validityDays} dias após o resgate` : 'sem prazo'}</span>
                    {reward.availableFrom || reward.availableUntil ? (
                      <span>
                        Disponível: {reward.availableFrom ? dateStrToShort(reward.availableFrom) : 'início imediato'} até {reward.availableUntil ? dateStrToShort(reward.availableUntil) : 'sem data final'}
                      </span>
                    ) : null}
                    <span>Ordem: {reward.sortOrder}</span>
                  </div>
                  {reward.rules ? (
                    <p className="mt-2 rounded-lg bg-bone/50 px-3 py-2 text-[11.5px] leading-relaxed text-ink/55">Regras: {reward.rules}</p>
                  ) : null}
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-2 sm:flex-col sm:items-stretch">
                  <Button type="button" variant="outline-dark" size="sm" onClick={() => openEdit(reward)}>
                    <Pencil className="h-3.5 w-3.5" />
                    Editar
                  </Button>
                  <Button type="button" variant="ghost" size="sm" className="border border-ink/10" onClick={() => void toggleActive(reward)} disabled={busyId === reward.id}>
                    {busyId === reward.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                    {reward.active ? 'Desativar' : 'Ativar'}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="text-red-700 hover:bg-red-50 hover:text-red-700"
                    onClick={() => { setDeleteError(null); setDeleting(reward); }}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Excluir
                  </Button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      <Modal
        open={modalOpen}
        onClose={() => { if (!saving) setModalOpen(false); }}
        title={editing ? 'Editar recompensa' : 'Nova recompensa'}
        description="Recompensas são resgatadas pelos clientes com pontos e validadas pelo servidor antes da confirmação."
        size="lg"
        footer={
          <>
            <Button type="button" variant="ghost" onClick={() => setModalOpen(false)} disabled={saving}>Cancelar</Button>
            <Button type="button" variant="dark" onClick={() => void handleSubmit()} disabled={saving}>
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              {editing ? 'Salvar alterações' : 'Criar recompensa'}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Field label="Nome da recompensa" htmlFor="rw-name" error={fieldErrors.name}>
            <input id="rw-name" value={form.name} onChange={(e) => patch('name', e.target.value)} maxLength={90} className="field-input" placeholder="Ex.: R$ 10 de desconto" />
          </Field>

          <Field label="Descrição" htmlFor="rw-desc" error={fieldErrors.description}>
            <textarea id="rw-desc" value={form.description} onChange={(e) => patch('description', e.target.value)} rows={2} maxLength={600} className="field-input min-h-[70px] resize-y" placeholder="Explique o benefício em uma frase." />
          </Field>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Custo em pontos" htmlFor="rw-cost" error={fieldErrors.pointsCost}>
              <input id="rw-cost" inputMode="numeric" value={form.pointsCost} onChange={(e) => patch('pointsCost', e.target.value)} className="field-input" placeholder="Ex.: 200" />
            </Field>
            <Field label="Ordem de exibição" htmlFor="rw-order" error={fieldErrors.sortOrder} hint="Menor número aparece primeiro.">
              <input id="rw-order" inputMode="numeric" value={form.sortOrder} onChange={(e) => patch('sortOrder', e.target.value)} className="field-input" />
            </Field>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Tipo de benefício" htmlFor="rw-type" error={fieldErrors.discountType}>
              <select id="rw-type" value={form.discountType} onChange={(e) => patch('discountType', e.target.value as RewardDiscountType)} className="field-input">
                {REWARD_TYPES.map((type) => <option key={type} value={type}>{REWARD_TYPE_LABEL[type]}</option>)}
              </select>
            </Field>
            {form.discountType === 'fixed' ? (
              <Field label="Valor do desconto (R$)" htmlFor="rw-value" error={fieldErrors.discountValue}>
                <input id="rw-value" inputMode="decimal" value={form.discountValue} onChange={(e) => patch('discountValue', e.target.value)} className="field-input" placeholder="Ex.: 10,00" />
              </Field>
            ) : form.discountType === 'percent' ? (
              <Field label="Percentual de desconto (%)" htmlFor="rw-value" error={fieldErrors.discountValue}>
                <input id="rw-value" inputMode="numeric" value={form.discountValue} onChange={(e) => patch('discountValue', e.target.value)} className="field-input" placeholder="Ex.: 15" />
              </Field>
            ) : (
              <div className="flex items-end pb-2.5 text-[12px] leading-relaxed text-ink/50">
                O cliente resgata o serviço selecionado abaixo sem custo no atendimento.
              </div>
            )}
          </div>

          <Field
            label={form.discountType === 'free_service' ? 'Serviço gratuito' : 'Serviço aplicável (opcional)'}
            htmlFor="rw-service"
            error={fieldErrors.serviceId}
            hint={form.discountType === 'percent' ? 'Se informado, o percentual vale apenas para este serviço.' : undefined}
          >
            <select id="rw-service" value={form.serviceId} onChange={(e) => patch('serviceId', e.target.value)} className="field-input">
              <option value="">{form.discountType === 'free_service' ? 'Selecione o serviço…' : 'Qualquer serviço'}</option>
              {serviceOptions.map((service) => (
                <option key={service.id} value={service.id}>{service.name}{service.active ? '' : ' (inativo)'}</option>
              ))}
            </select>
          </Field>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Field label="Validade após resgate (dias)" htmlFor="rw-validity" error={fieldErrors.validityDays} hint="Vazio = sem prazo.">
              <input id="rw-validity" inputMode="numeric" value={form.validityDays} onChange={(e) => patch('validityDays', e.target.value)} className="field-input" placeholder="Ex.: 30" />
            </Field>
            <Field label="Disponível a partir de" htmlFor="rw-from" error={fieldErrors.availableFrom}>
              <input id="rw-from" type="date" value={form.availableFrom} onChange={(e) => patch('availableFrom', e.target.value)} className="field-input" />
            </Field>
            <Field label="Disponível até" htmlFor="rw-until" error={fieldErrors.availableUntil}>
              <input id="rw-until" type="date" value={form.availableUntil} onChange={(e) => patch('availableUntil', e.target.value)} className="field-input" />
            </Field>
          </div>

          <Field label="Regras de utilização" htmlFor="rw-rules" error={fieldErrors.rules} hint="Aparece para o cliente antes e depois do resgate.">
            <textarea id="rw-rules" value={form.rules} onChange={(e) => patch('rules', e.target.value)} rows={3} maxLength={1000} className="field-input min-h-[80px] resize-y" placeholder="Ex.: válido de segunda a quinta, não cumulativo com outras promoções." />
          </Field>

          <div className="flex items-center justify-between gap-4 rounded-xl border border-ink/[0.08] bg-bone/40 px-4 py-3">
            <div>
              <p className="text-[13px] font-semibold text-ink">Recompensa ativa</p>
              <p className="text-[12px] text-ink/55">Recompensas inativas não aparecem para os clientes.</p>
            </div>
            <Toggle checked={form.active} onChange={(next) => patch('active', next)} label="Recompensa ativa" />
          </div>

          <Field label="Imagem (opcional)" htmlFor="rw-image" error={fieldErrors.imageUrl}>
            <ImageUploadField value={form.imageUrl} onChange={(url) => patch('imageUrl', url)} folder="gallery" aspect="video" hint="JPG, PNG ou WebP até 5 MB." />
          </Field>

          <FormError message={formError} />
        </div>
      </Modal>

      <ConfirmDialog
        open={!!deleting}
        title="Excluir recompensa"
        description={deleting ? `A recompensa "${deleting.name}" será removida permanentemente. Recompensas com resgates registrados não podem ser excluídas — desative-as.` : ''}
        confirmLabel="Excluir recompensa"
        tone="danger"
        loading={deleteLoading}
        error={deleteError}
        onConfirm={() => void handleDelete()}
        onClose={() => { if (!deleteLoading) { setDeleting(null); setDeleteError(null); } }}
      />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Resgates                                                            */
/* ------------------------------------------------------------------ */

const REDEMPTION_FILTERS: Array<{ value: string; label: string }> = [
  { value: '', label: 'Todos' },
  { value: 'active', label: 'Disponíveis' },
  { value: 'used', label: 'Utilizados' },
  { value: 'expired', label: 'Expirados' },
  { value: 'cancelled', label: 'Cancelados' },
];

const REDEMPTION_STATUS_META: Record<RedemptionStatus, { label: string; className: string }> = {
  active: { label: 'Disponível', className: 'border-emerald-200 bg-emerald-50 text-emerald-800' },
  used: { label: 'Utilizado', className: 'border-ink/15 bg-ink/[0.05] text-ink/65' },
  expired: { label: 'Expirado', className: 'border-red-200 bg-red-50 text-red-700' },
  cancelled: { label: 'Cancelado', className: 'border-ink/15 bg-ink/[0.05] text-ink/55' },
};

function RedemptionsTab({ timezone }: { timezone: string }) {
  const [status, setStatus] = useState('');
  const [query, setQuery] = useState('');
  const q = useDebounced(query, 350);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<AdminListResponse<RewardRedemption> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [dialog, setDialog] = useState<{ kind: 'use' | 'cancel'; item: RewardRedemption } | null>(null);
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);

  useEffect(() => {
    setPage(1);
  }, [status, q]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ page: String(page), pageSize: '20' });
      if (status) params.set('status', status);
      if (q.trim()) params.set('q', q.trim());
      const result = await apiFetch<AdminListResponse<RewardRedemption>>(`/api/admin/loyalty/redemptions?${params.toString()}`);
      setData(result);
    } catch (err) {
      setError(errorMessage(err, 'Não foi possível carregar os resgates.'));
    } finally {
      setLoading(false);
    }
  }, [page, status, q]);

  useEffect(() => {
    void load();
  }, [load]);

  function openDialog(kind: 'use' | 'cancel', item: RewardRedemption) {
    setReason('');
    setDialogError(null);
    setDialog({ kind, item });
  }

  async function submitDialog() {
    if (!dialog || saving) return;
    setSaving(true);
    setDialogError(null);
    try {
      const res = await apiFetch<{ redemption: RewardRedemption; refundedPoints: number }>(
        `/api/admin/loyalty/redemptions/${dialog.item.id}`,
        { method: 'PATCH', body: dialog.kind === 'use' ? { action: 'use' } : { action: 'cancel', reason: reason.trim() || undefined } },
      );
      if (dialog.kind === 'use') {
        toast.success(`Resgate ${res.redemption.code} confirmado como utilizado.`);
      } else if (res.refundedPoints > 0) {
        toast.success(`Resgate cancelado. ${res.refundedPoints} ${res.refundedPoints === 1 ? 'ponto devolvido' : 'pontos devolvidos'} ao cliente.`);
      } else {
        toast.success('Resgate cancelado.');
      }
      setDialog(null);
      await load();
    } catch (err) {
      setDialogError(errorMessage(err, 'Não foi possível concluir a ação.'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-5">
      <SectionCard bodyClassName="p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-1.5">
            {REDEMPTION_FILTERS.map((item) => (
              <button
                key={item.value}
                type="button"
                onClick={() => setStatus(item.value)}
                className={cn(
                  'h-8 rounded-full border px-3.5 text-[12px] font-semibold transition-colors',
                  status === item.value ? 'border-ink bg-ink text-paper' : 'border-ink/10 bg-white text-ink/60 hover:border-ink/30 hover:text-ink',
                )}
              >
                {item.label}
              </button>
            ))}
          </div>
          <div className="relative w-full lg:w-[300px]">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink/35" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar por código, cliente ou recompensa…"
              aria-label="Buscar resgates"
              className="field-input h-10! pl-10 text-[13px]"
            />
          </div>
        </div>
      </SectionCard>

      <SectionCard bodyClassName="p-0">
        {error ? (
          <div className="p-5"><FormError message={error} /></div>
        ) : loading && !data ? (
          <TableSkeleton rows={5} />
        ) : !data || data.items.length === 0 ? (
          <EmptyState
            icon={Ticket}
            title="Nenhum resgate encontrado"
            description="Ajuste os filtros ou aguarde novos resgates feitos pelos clientes na área Minha fidelidade."
            compact
          />
        ) : (
          <>
            <ul className={cn('divide-y divide-ink/[0.06]', loading && 'opacity-60')}>
              {data.items.map((item) => {
                const meta = REDEMPTION_STATUS_META[item.status] ?? REDEMPTION_STATUS_META.cancelled;
                return (
                  <li key={item.id} className="flex flex-col gap-3 p-5 lg:flex-row lg:items-start lg:justify-between">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-md bg-ink/[0.06] px-2 py-0.5 font-mono text-[12px] font-bold tracking-wide text-ink">{item.code}</span>
                        <span className={cn('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px] font-semibold', meta.className)}>
                          {meta.label}
                        </span>
                        {item.isDemo ? (
                          <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.1em] text-amber-800">Demo</span>
                        ) : null}
                      </div>
                      <p className="mt-2 text-[13.5px] font-semibold text-ink">
                        {item.rewardName} <span className="font-normal text-ink/45">·</span> {item.clientName ?? 'Cliente'}
                      </p>
                      <p className="mt-0.5 text-[12px] text-ink/55">
                        {describeReward({ discountType: item.discountType, discountValue: item.discountValue, serviceName: item.serviceName ?? null, name: item.rewardName })}
                        {' · '}<strong className="font-semibold text-ink/70">{item.pointsSpent} pts</strong>
                      </p>
                      <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11.5px] text-ink/45">
                        <span>Resgatado em {formatDateTime(item.createdAt, timezone)}</span>
                        <span>Validade: {item.expiresAt ? formatDateShort(item.expiresAt, timezone) : 'sem prazo'}</span>
                        {item.usedAt ? <span>Utilizado em {formatDateTime(item.usedAt, timezone)}</span> : null}
                        {item.cancelledAt ? <span>Cancelado em {formatDateTime(item.cancelledAt, timezone)}</span> : null}
                      </div>
                      {item.rules ? <p className="mt-2 rounded-lg bg-bone/50 px-3 py-2 text-[11.5px] leading-relaxed text-ink/55">Regras: {item.rules}</p> : null}
                    </div>
                    {item.status === 'active' ? (
                      <div className="flex shrink-0 flex-wrap items-center gap-2">
                        <Button type="button" variant="dark" size="sm" onClick={() => openDialog('use', item)}>Confirmar uso</Button>
                        <Button type="button" variant="outline-dark" size="sm" onClick={() => openDialog('cancel', item)}>Cancelar resgate</Button>
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
            <Pagination page={data.pagination.page} totalPages={data.pagination.totalPages} total={data.pagination.total} onChange={setPage} />
          </>
        )}
      </SectionCard>

      <Modal
        open={!!dialog}
        onClose={() => { if (!saving) setDialog(null); }}
        title={dialog?.kind === 'use' ? 'Confirmar uso do resgate' : 'Cancelar resgate'}
        description={dialog?.kind === 'use'
          ? 'Confirme somente depois de aplicar o benefício ao atendimento do cliente. Esta ação não pode ser desfeita.'
          : 'O resgate será cancelado e os pontos voltam ao saldo do cliente.'}
        size="sm"
        footer={
          <>
            <Button type="button" variant="ghost" onClick={() => setDialog(null)} disabled={saving}>Voltar</Button>
            <Button type="button" variant={dialog?.kind === 'use' ? 'dark' : 'danger'} onClick={() => void submitDialog()} disabled={saving}>
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {dialog?.kind === 'use' ? 'Confirmar uso' : 'Cancelar e devolver pontos'}
            </Button>
          </>
        }
      >
        {dialog ? (
          <div className="space-y-4">
            <div className="rounded-xl border border-ink/[0.08] bg-bone/50 px-4 py-3">
              <p className="text-[13px] font-semibold text-ink">{dialog.item.rewardName}</p>
              <p className="mt-0.5 text-[12px] text-ink/55">
                {dialog.item.clientName ?? 'Cliente'} · código <span className="font-mono font-semibold text-ink/75">{dialog.item.code}</span> · {dialog.item.pointsSpent} pts
              </p>
            </div>
            {dialog.kind === 'cancel' ? (
              <Field label="Motivo do cancelamento (opcional)" htmlFor="red-cancel-reason">
                <textarea
                  id="red-cancel-reason"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  rows={3}
                  maxLength={300}
                  className="field-input min-h-[80px] resize-y"
                  placeholder="Ex.: resgate realizado por engano"
                />
              </Field>
            ) : null}
            <FormError message={dialogError} />
          </div>
        ) : null}
      </Modal>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Movimentações                                                       */
/* ------------------------------------------------------------------ */

const TX_META: Record<LoyaltyTxType, { label: string; className: string }> = {
  earn: { label: 'Crédito', className: 'border-emerald-200 bg-emerald-50 text-emerald-800' },
  redeem: { label: 'Resgate', className: 'border-copper/30 bg-copper/10 text-copper-deep' },
  reversal: { label: 'Estorno', className: 'border-sky-200 bg-sky-50 text-sky-800' },
  adjustment: { label: 'Ajuste', className: 'border-violet-200 bg-violet-50 text-violet-800' },
  expire: { label: 'Expiração', className: 'border-red-200 bg-red-50 text-red-700' },
};

const TX_TYPES: LoyaltyTxType[] = ['earn', 'redeem', 'reversal', 'adjustment', 'expire'];

function TransactionsTab({
  timezone, clientFilter, onClearClientFilter, adjustRequest, onAdjustRequestHandled,
}: {
  timezone: string;
  clientFilter: ClientRef | null;
  onClearClientFilter: () => void;
  adjustRequest: AdjustRequest;
  onAdjustRequestHandled: () => void;
}) {
  const [type, setType] = useState('');
  const [query, setQuery] = useState('');
  const q = useDebounced(query, 350);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<AdminListResponse<LoyaltyTransaction> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [adjustOpen, setAdjustOpen] = useState(false);
  const [adjustClient, setAdjustClient] = useState<ClientRef | null>(null);
  const [adjustPoints, setAdjustPoints] = useState('');
  const [adjustReason, setAdjustReason] = useState('');
  const [adjustFieldErrors, setAdjustFieldErrors] = useState<Record<string, string>>({});
  const [adjustError, setAdjustError] = useState<string | null>(null);
  const [adjustSaving, setAdjustSaving] = useState(false);

  const [clientQuery, setClientQuery] = useState('');
  const debouncedClientQuery = useDebounced(clientQuery, 300);
  const [clientResults, setClientResults] = useState<AdminLoyaltyClient[] | null>(null);
  const [clientSearching, setClientSearching] = useState(false);

  useEffect(() => {
    setPage(1);
  }, [type, q, clientFilter?.clientId]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ page: String(page), pageSize: '25' });
      if (type) params.set('type', type);
      if (q.trim()) params.set('q', q.trim());
      if (clientFilter?.clientId) params.set('clientId', clientFilter.clientId);
      const result = await apiFetch<AdminListResponse<LoyaltyTransaction>>(`/api/admin/loyalty/transactions?${params.toString()}`);
      setData(result);
    } catch (err) {
      setError(errorMessage(err, 'Não foi possível carregar as movimentações.'));
    } finally {
      setLoading(false);
    }
  }, [page, type, q, clientFilter?.clientId]);

  useEffect(() => {
    void load();
  }, [load]);

  function resetAdjustFields() {
    setAdjustPoints('');
    setAdjustReason('');
    setAdjustFieldErrors({});
    setAdjustError(null);
    setClientQuery('');
    setClientResults(null);
  }

  function openAdjustBlank() {
    setAdjustClient(null);
    resetAdjustFields();
    setAdjustOpen(true);
  }

  useEffect(() => {
    if (!adjustRequest) return;
    if (adjustRequest.clientId) {
      setAdjustClient({ clientId: adjustRequest.clientId, name: adjustRequest.name });
      resetAdjustFields();
      setAdjustOpen(true);
    } else {
      openAdjustBlank();
    }
    onAdjustRequestHandled();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adjustRequest]);

  useEffect(() => {
    if (!adjustOpen || adjustClient) return;
    let cancelled = false;
    setClientSearching(true);
    const params = new URLSearchParams({ page: '1', pageSize: '8' });
    if (debouncedClientQuery.trim()) params.set('q', debouncedClientQuery.trim());
    apiFetch<AdminListResponse<AdminLoyaltyClient>>(`/api/admin/loyalty/clients?${params.toString()}`)
      .then((res) => { if (!cancelled) setClientResults(res.items); })
      .catch(() => { if (!cancelled) setClientResults([]); })
      .finally(() => { if (!cancelled) setClientSearching(false); });
    return () => { cancelled = true; };
  }, [adjustOpen, adjustClient, debouncedClientQuery]);

  async function submitAdjust() {
    if (adjustSaving) return;
    const errs: Record<string, string> = {};
    if (!adjustClient) {
      setAdjustError('Selecione o cliente que receberá o ajuste.');
      return;
    }
    const minutes = Number(adjustPoints.trim());
    if (adjustPoints.trim() === '' || !Number.isInteger(minutes) || minutes === 0) {
      errs.points = 'Informe um número inteiro diferente de zero (negativo para debitar).';
    }
    if (adjustReason.trim().length < 3) errs.reason = 'Justifique o ajuste (mínimo 3 caracteres).';
    setAdjustFieldErrors(errs);
    if (Object.keys(errs).length) return;
    setAdjustSaving(true);
    setAdjustError(null);
    try {
      const res = await apiFetch<{ adjustment: { txId: string; balance: number; points: number; reason: string } }>(
        '/api/admin/loyalty/adjust',
        { method: 'POST', body: { clientId: adjustClient.clientId, points: minutes, reason: adjustReason.trim() } },
      );
      toast.success(`Ajuste registrado. Novo saldo de ${adjustClient.name}: ${res.adjustment.balance} pontos.`);
      setAdjustOpen(false);
      await load();
    } catch (err) {
      if (err instanceof ApiClientError) {
        setAdjustFieldErrors(err.fieldErrors);
        setAdjustError(err.message);
      } else {
        setAdjustError('Não foi possível registrar o ajuste.');
      }
    } finally {
      setAdjustSaving(false);
    }
  }

  return (
    <div className="space-y-5">
      <SectionCard bodyClassName="p-4">
        <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setType('')}
              className={cn(
                'h-8 rounded-full border px-3.5 text-[12px] font-semibold transition-colors',
                type === '' ? 'border-ink bg-ink text-paper' : 'border-ink/10 bg-white text-ink/60 hover:border-ink/30 hover:text-ink',
              )}
            >
              Todos os tipos
            </button>
            {TX_TYPES.map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => setType(key)}
                className={cn(
                  'h-8 rounded-full border px-3.5 text-[12px] font-semibold transition-colors',
                  type === key ? 'border-ink bg-ink text-paper' : 'border-ink/10 bg-white text-ink/60 hover:border-ink/30 hover:text-ink',
                )}
              >
                {TX_META[key].label}
              </button>
            ))}
          </div>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="relative w-full sm:w-[260px]">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink/35" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Buscar por cliente ou descrição…"
                aria-label="Buscar movimentações"
                className="field-input h-10! pl-10 text-[13px]"
              />
            </div>
            <Button type="button" variant="dark" size="sm" className="h-10!" onClick={openAdjustBlank}>
              <Plus className="h-3.5 w-3.5" />
              Ajustar pontos
            </Button>
          </div>
        </div>
        {clientFilter ? (
          <div className="mt-3 flex items-center justify-between gap-3 rounded-xl border border-copper/30 bg-copper/[0.06] px-3.5 py-2.5">
            <p className="text-[12.5px] font-semibold text-ink">
              Exibindo o extrato de <span className="text-copper-deep">{clientFilter.name}</span>
            </p>
            <button type="button" onClick={onClearClientFilter} className="text-[12px] font-semibold text-ink/55 underline-offset-2 hover:text-ink hover:underline">
              Ver todos os clientes
            </button>
          </div>
        ) : null}
      </SectionCard>

      <SectionCard bodyClassName="p-0">
        {error ? (
          <div className="p-5"><FormError message={error} /></div>
        ) : loading && !data ? (
          <TableSkeleton rows={7} />
        ) : !data || data.items.length === 0 ? (
          <EmptyState
            icon={ArrowLeftRight}
            title="Nenhuma movimentação encontrada"
            description="Créditos por pagamento, resgates, estornos, ajustes e expirações aparecem aqui."
            compact
          />
        ) : (
          <>
            <ul className={cn('divide-y divide-ink/[0.06]', loading && 'opacity-60')}>
              {data.items.map((tx) => {
                const meta = TX_META[tx.type] ?? TX_META.adjustment;
                return (
                  <li key={tx.id} className="flex flex-col gap-2 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex min-w-0 items-start gap-3">
                      <span className={cn('mt-0.5 inline-flex w-[86px] shrink-0 justify-center rounded-full border px-2 py-0.5 text-[10.5px] font-bold uppercase tracking-[0.08em]', meta.className)}>
                        {meta.label}
                      </span>
                      <div className="min-w-0">
                        <p className="text-[13px] font-semibold leading-snug text-ink">{tx.description || meta.label}</p>
                        <p className="mt-0.5 text-[11.5px] text-ink/50">
                          {tx.clientName ?? 'Cliente'} · {formatDateTime(tx.createdAt, timezone)}
                          {tx.expiresAt ? ` · expira em ${formatDateShort(tx.expiresAt, timezone)}` : ''}
                          {tx.isDemo ? ' · demo' : ''}
                        </p>
                      </div>
                    </div>
                    <span className={cn('shrink-0 pl-[98px] text-[14px] font-bold tabular-nums sm:pl-0', tx.points >= 0 ? 'text-emerald-700' : 'text-copper-deep')}>
                      {tx.points > 0 ? `+${tx.points}` : tx.points} pts
                    </span>
                  </li>
                );
              })}
            </ul>
            <Pagination page={data.pagination.page} totalPages={data.pagination.totalPages} total={data.pagination.total} onChange={setPage} />
          </>
        )}
      </SectionCard>

      <Modal
        open={adjustOpen}
        onClose={() => { if (!adjustSaving) setAdjustOpen(false); }}
        title="Ajuste administrativo de pontos"
        description="O ajuste entra no extrato do cliente com a justificativa informada e fica registrado na auditoria do sistema."
        size="md"
        footer={
          <>
            <Button type="button" variant="ghost" onClick={() => setAdjustOpen(false)} disabled={adjustSaving}>Cancelar</Button>
            <Button type="button" variant="dark" onClick={() => void submitAdjust()} disabled={adjustSaving}>
              {adjustSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              Registrar ajuste
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {adjustClient ? (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-ink/[0.08] bg-bone/50 px-4 py-3">
              <div className="min-w-0">
                <p className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-ink/40">Cliente selecionado</p>
                <p className="mt-0.5 truncate text-[13px] font-semibold text-ink">{adjustClient.name}</p>
              </div>
              <button
                type="button"
                onClick={() => { setAdjustClient(null); setAdjustPoints(''); setAdjustReason(''); setAdjustFieldErrors({}); setAdjustError(null); }}
                className="shrink-0 rounded-full border border-ink/15 px-3 py-1.5 text-[11.5px] font-semibold text-ink/65 transition-colors hover:border-ink/40 hover:text-ink"
              >
                Trocar cliente
              </button>
            </div>
          ) : (
            <div>
              <label htmlFor="adj-client-search" className="field-label">Cliente</label>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink/35" />
                <input
                  id="adj-client-search"
                  value={clientQuery}
                  onChange={(e) => setClientQuery(e.target.value)}
                  placeholder="Buscar por nome, e-mail ou telefone…"
                  className="field-input pl-10"
                  autoComplete="off"
                />
              </div>
              <div className="mt-2 max-h-[210px] overflow-y-auto rounded-xl border border-ink/[0.08]">
                {clientSearching && !clientResults ? (
                  <div className="flex items-center justify-center gap-2 px-4 py-6 text-[12.5px] text-ink/50">
                    <Loader2 className="h-4 w-4 animate-spin text-copper" /> Buscando clientes…
                  </div>
                ) : !clientResults || clientResults.length === 0 ? (
                  <p className="px-4 py-6 text-center text-[12.5px] text-ink/50">Nenhum cliente encontrado.</p>
                ) : (
                  <ul className="divide-y divide-ink/[0.06]">
                    {clientResults.map((client) => (
                      <li key={client.clientId}>
                        <button
                          type="button"
                          onClick={() => { setAdjustClient({ clientId: client.clientId, name: client.name }); setAdjustError(null); }}
                          className="flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left transition-colors hover:bg-bone/60"
                        >
                          <span className="min-w-0">
                            <span className="block truncate text-[13px] font-semibold text-ink">{client.name}</span>
                            <span className="block truncate text-[11.5px] text-ink/50">{client.email ?? client.phone ?? 'Sem contato cadastrado'}</span>
                          </span>
                          <span className="shrink-0 text-right">
                            <span className="block text-[12.5px] font-bold text-ink">{client.points} pts</span>
                            <span className="block text-[10.5px] uppercase tracking-[0.08em] text-ink/45">{TIER_LABEL[client.tier]}</span>
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}

          <Field label="Pontos do ajuste" htmlFor="adj-points" error={adjustFieldErrors.points} hint="Valores positivos creditam; negativos debitam. O saldo nunca pode ficar negativo.">
            <input
              id="adj-points"
              inputMode="numeric"
              value={adjustPoints}
              onChange={(e) => setAdjustPoints(e.target.value)}
              placeholder="Ex.: 50 ou -20"
              className="field-input"
              autoComplete="off"
            />
          </Field>

          <Field label="Justificativa" htmlFor="adj-reason" error={adjustFieldErrors.reason} hint="Obrigatória — fica visível no extrato do cliente.">
            <textarea
              id="adj-reason"
              value={adjustReason}
              onChange={(e) => setAdjustReason(e.target.value)}
              rows={3}
              maxLength={300}
              className="field-input min-h-[80px] resize-y"
              placeholder="Ex.: compensação por problema no atendimento do dia 12/03"
            />
          </Field>

          <FormError message={adjustError && !Object.keys(adjustFieldErrors).length ? adjustError : null} />
        </div>
      </Modal>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Clientes                                                            */
/* ------------------------------------------------------------------ */

function ClientsTab({
  timezone, onAdjust, onExtrato,
}: {
  timezone: string;
  onAdjust: (client: ClientRef) => void;
  onExtrato: (client: ClientRef) => void;
}) {
  const [query, setQuery] = useState('');
  const q = useDebounced(query, 350);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<AdminListResponse<AdminLoyaltyClient> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setPage(1);
  }, [q]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ page: String(page), pageSize: '20' });
      if (q.trim()) params.set('q', q.trim());
      const result = await apiFetch<AdminListResponse<AdminLoyaltyClient>>(`/api/admin/loyalty/clients?${params.toString()}`);
      setData(result);
    } catch (err) {
      setError(errorMessage(err, 'Não foi possível carregar os clientes.'));
    } finally {
      setLoading(false);
    }
  }, [page, q]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="space-y-5">
      <SectionCard bodyClassName="p-4">
        <div className="relative w-full sm:max-w-[340px]">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink/35" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar por nome, e-mail ou telefone…"
            aria-label="Buscar clientes na fidelidade"
            className="field-input h-10! pl-10 text-[13px]"
          />
        </div>
      </SectionCard>

      <SectionCard bodyClassName="p-0">
        {error ? (
          <div className="p-5"><FormError message={error} /></div>
        ) : loading && !data ? (
          <TableSkeleton rows={6} />
        ) : !data || data.items.length === 0 ? (
          <EmptyState icon={Users} title="Nenhum cliente encontrado" description="Ajuste a busca para localizar clientes cadastrados." compact />
        ) : (
          <>
            <ul className={cn('divide-y divide-ink/[0.06]', loading && 'opacity-60')}>
              {data.items.map((client) => (
                <li key={client.clientId} className="flex flex-col gap-3 px-5 py-4 lg:flex-row lg:items-center lg:justify-between">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-ink text-[11.5px] font-extrabold text-paper">
                      {initials(client.name)}
                    </span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="truncate text-[13.5px] font-semibold text-ink">{client.name}</p>
                        <TierBadge tier={client.tier} />
                        {client.isDemo ? (
                          <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.1em] text-amber-800">Demo</span>
                        ) : null}
                      </div>
                      <p className="mt-0.5 truncate text-[11.5px] text-ink/50">
                        {[client.email, client.phone ? formatPhone(client.phone) : null].filter(Boolean).join(' · ') || 'Sem contato cadastrado'}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-6 gap-y-2 lg:justify-end">
                    <div>
                      <p className="text-[10.5px] font-bold uppercase tracking-[0.12em] text-ink/40">Saldo</p>
                      <p className="text-[13.5px] font-bold tabular-nums text-ink">{client.points.toLocaleString('pt-BR')} pts</p>
                    </div>
                    <div>
                      <p className="text-[10.5px] font-bold uppercase tracking-[0.12em] text-ink/40">Total pago</p>
                      <p className="text-[13.5px] font-semibold tabular-nums text-ink">{formatBRL(client.totalSpentCents)}</p>
                    </div>
                    <div>
                      <p className="text-[10.5px] font-bold uppercase tracking-[0.12em] text-ink/40">Acumulados</p>
                      <p className="text-[13.5px] font-semibold tabular-nums text-ink">{client.totalEarned.toLocaleString('pt-BR')}</p>
                    </div>
                    <div>
                      <p className="text-[10.5px] font-bold uppercase tracking-[0.12em] text-ink/40">Última visita</p>
                      <p className="text-[13px] text-ink/70">{client.lastVisitAt ? formatDateShort(client.lastVisitAt, timezone) : '—'}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Button type="button" variant="outline-dark" size="sm" onClick={() => onExtrato({ clientId: client.clientId, name: client.name })}>
                        Extrato
                      </Button>
                      <Button type="button" variant="dark" size="sm" onClick={() => onAdjust({ clientId: client.clientId, name: client.name })}>
                        Ajustar
                      </Button>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
            <Pagination page={data.pagination.page} totalPages={data.pagination.totalPages} total={data.pagination.total} onChange={setPage} />
          </>
        )}
      </SectionCard>
    </div>
  );
}
