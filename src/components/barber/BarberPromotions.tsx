'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle, BadgePercent, CalendarClock, Loader2, Pencil, RefreshCw, Tags, XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import {
  EmptyState, Field, FormError, LoadingBlock, SectionCard, Toggle,
} from '@/components/admin/AdminUI';
import { ApiClientError, apiFetch } from '@/lib/client-api';
import { formatBRL, formatDateTime } from '@/lib/format';
import type {
  BarberPermissions, BarberServiceItem, PromoType,
} from '@/types/barber-management';
import { PermissionBanner, centsToReaisInput, reaisToCents } from './shared';

type ServicesResponse = {
  services: BarberServiceItem[];
  permissions: BarberPermissions;
};

type PromoForm = {
  enabled: boolean;
  type: PromoType;
  value: string;
  startsAt: string;
  endsAt: string;
};

const TYPE_LABEL: Record<PromoType, string> = {
  percent: 'Desconto percentual (%)',
  fixed: 'Desconto em valor fixo (R$)',
  price: 'Preço promocional fixo (R$)',
};

const TYPE_OPTIONS: Array<{ value: PromoType; label: string }> = [
  { value: 'percent', label: 'Percentual (%)' },
  { value: 'fixed', label: 'Valor fixo de desconto (R$)' },
  { value: 'price', label: 'Preço promocional (R$)' },
];

function isoToLocalInput(iso: string | null) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function toIso(value: string): string | null {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function parsePercent(value: string): number | null {
  const normalized = value.trim().replace(',', '.');
  if (!normalized) return null;
  const parsed = Number(normalized);
  if (!Number.isFinite(parsed) || !Number.isInteger(parsed)) return null;
  return parsed;
}

function promoValueLabel(type: PromoType | null, value: number | null): string {
  if (!type || value === null) return '';
  if (type === 'percent') return `${value}% de desconto`;
  if (type === 'fixed') return `${formatBRL(value)} de desconto`;
  return `Preço promocional ${formatBRL(value)}`;
}

type Preview = { valid: boolean; price: number | null; discountPercent: number; message: string };

function computePreview(base: number, form: PromoForm): Preview {
  if (!form.enabled) return { valid: true, price: base, discountPercent: 0, message: '' };
  if (form.type === 'percent') {
    const pct = parsePercent(form.value);
    if (pct === null || pct < 1 || pct > 100) {
      return { valid: false, price: null, discountPercent: 0, message: 'Informe um percentual inteiro entre 1 e 100.' };
    }
    const price = Math.round((base * (100 - pct)) / 100);
    return { valid: true, price: Math.max(0, price), discountPercent: pct, message: '' };
  }
  const cents = reaisToCents(form.value);
  if (cents === null) {
    return { valid: false, price: null, discountPercent: 0, message: 'Informe um valor válido em reais (ex.: 8,00).' };
  }
  if (form.type === 'fixed') {
    if (cents < 1 || cents >= base) {
      return {
        valid: false,
        price: null,
        discountPercent: 0,
        message: base > 0
          ? `O desconto fixo deve ser maior que zero e menor que o preço original (${formatBRL(base)}).`
          : 'Defina um preço base maior que zero antes de criar desconto fixo.',
      };
    }
    const price = base - cents;
    return { valid: true, price, discountPercent: Math.round((cents / base) * 100), message: '' };
  }
  if (cents < 0 || cents >= base) {
    return {
      valid: false,
      price: null,
      discountPercent: 0,
      message: `O preço promocional deve ser menor que o preço original (${formatBRL(base)}).`,
    };
  }
  const pct = base > 0 ? Math.max(1, Math.round(((base - cents) / base) * 100)) : 0;
  return { valid: true, price: cents, discountPercent: pct, message: '' };
}

export function BarberPromotions() {
  const [services, setServices] = useState<BarberServiceItem[]>([]);
  const [permissions, setPermissions] = useState<BarberPermissions | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [target, setTarget] = useState<BarberServiceItem | null>(null);
  const [form, setForm] = useState<PromoForm>({ enabled: true, type: 'percent', value: '', startsAt: '', endsAt: '' });
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [disablingId, setDisablingId] = useState<string | null>(null);

  const load = useCallback(async (silent = false) => {
    if (silent) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<ServicesResponse>('/api/barber/services');
      setServices(res.services);
      setPermissions(res.permissions);
    } catch (err) {
      const message = err instanceof ApiClientError ? err.message : 'Não foi possível carregar seus preços.';
      if (silent) toast.error(message);
      else setError(message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  function openModal(item: BarberServiceItem) {
    const { promo } = item;
    setTarget(item);
    setForm({
      enabled: promo.enabled,
      type: promo.type ?? 'percent',
      value: promo.type === 'percent'
        ? (promo.value !== null ? String(promo.value) : '')
        : (promo.value !== null ? centsToReaisInput(promo.value) : ''),
      startsAt: isoToLocalInput(promo.startsAt),
      endsAt: isoToLocalInput(promo.endsAt),
    });
    setFormError(null);
    setFieldErrors({});
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!target || saving) return;
    setFormError(null);
    const errors: Record<string, string> = {};
    const preview = computePreview(target.priceCents, form);
    let payloadValue: number | null = null;
    if (form.enabled) {
      if (!preview.valid) errors.value = preview.message;
      else if (form.type === 'percent') payloadValue = parsePercent(form.value);
      else payloadValue = reaisToCents(form.value);
      if (form.startsAt && form.endsAt && new Date(form.endsAt) <= new Date(form.startsAt)) {
        errors.endsAt = 'O término deve ser posterior ao início.';
      }
      if (form.endsAt && new Date(form.endsAt).getTime() <= Date.now()) {
        errors.endsAt = 'O término da promoção deve estar no futuro.';
      }
    }
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      return;
    }
    setFieldErrors({});
    setSaving(true);
    try {
      await apiFetch<{ service: BarberServiceItem }>(`/api/barber/services/${target.serviceId}/promotion`, {
        method: 'PUT',
        body: {
          enabled: form.enabled,
          type: form.enabled ? form.type : null,
          value: form.enabled ? payloadValue : null,
          startsAt: form.enabled ? toIso(form.startsAt) : null,
          endsAt: form.enabled ? toIso(form.endsAt) : null,
        },
      });
      toast.success(form.enabled ? 'Promoção salva.' : 'Promoção desativada.');
      setTarget(null);
      await load(true);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setFormError(err.message);
        setFieldErrors(err.fieldErrors);
      } else {
        setFormError('Não foi possível salvar a promoção agora. Tente novamente.');
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleQuickDisable(item: BarberServiceItem) {
    if (disablingId) return;
    setDisablingId(item.serviceId);
    try {
      await apiFetch(`/api/barber/services/${item.serviceId}/promotion`, {
        method: 'PUT',
        body: { enabled: false, type: null, value: null, startsAt: null, endsAt: null },
      });
      toast.success('Promoção desativada.');
      await load(true);
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Não foi possível desativar a promoção.');
    } finally {
      setDisablingId(null);
    }
  }

  if (loading && !permissions) {
    return <div className="admin-surface"><LoadingBlock label="Carregando preços e promoções…" /></div>;
  }
  if (error && !permissions) {
    return (
      <div className="admin-surface flex flex-col items-center gap-3 px-6 py-16 text-center">
        <AlertCircle className="h-6 w-6 text-red-600" />
        <p className="text-[13.5px] font-medium text-ink/70">{error}</p>
        <Button variant="outline-dark" size="sm" onClick={() => void load()}>Tentar novamente</Button>
      </div>
    );
  }
  if (!permissions) return null;

  const canDiscount = permissions.createDiscounts;
  const preview = target ? computePreview(target.priceCents, form) : null;

  return (
    <>
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <p className="kicker text-copper-deep">Preços e promoções</p>
          <h1 className="mt-2 text-[28px] font-semibold leading-[1.05] tracking-[-0.045em] text-ink sm:text-[34px]">Descontos e preços promocionais</h1>
          <p className="mt-2 max-w-xl text-[13.5px] leading-relaxed text-ink/55">
            Crie descontos percentuais, descontos em valor fixo ou preços promocionais com período de validade. O sistema calcula o valor final automaticamente e mantém o preço original visível ao cliente.
          </p>
        </div>
        <Button variant="outline-dark" size="sm" onClick={() => void load(true)} disabled={refreshing} className="shrink-0 self-start sm:self-auto">
          {refreshing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
          Atualizar
        </Button>
      </div>

      <div className="space-y-5">
        {!canDiscount ? (
          <PermissionBanner message="A criação de descontos está bloqueada pelo administrador no seu acesso. Você pode consultar os preços atuais, mas não criar nem alterar promoções." />
        ) : null}

        <div className="rounded-2xl border border-ink/[0.07] bg-white px-4 py-3 text-[12px] leading-relaxed text-ink/55">
          <strong className="font-semibold text-ink/70">Como funciona:</strong> o valor final é calculado pelo servidor no momento da reserva. Agendamentos já confirmados preservam o preço contratado, mesmo que você altere o preço ou a promoção depois. O preço original do serviço é alterado em <span className="font-semibold text-copper-deep">Meus Serviços</span>.
        </div>

        <SectionCard
          title="Preços dos seus serviços"
          description="Preço original, promoção vigente e valor final exibido aos clientes."
          bodyClassName="p-0"
        >
          {services.length === 0 ? (
            <EmptyState compact icon={Tags} title="Nenhum serviço na sua lista" description="Cadastre serviços em Meus Serviços para definir preços e promoções." />
          ) : (
            <ul className="divide-y divide-ink/[0.06]">
              {services.map((item) => {
                const { promo } = item;
                const hasPromoConfig = promo.enabled && Boolean(promo.type) && promo.value !== null;
                const scheduled = hasPromoConfig && !promo.activeNow && promo.startsAt && new Date(promo.startsAt).getTime() > Date.now();
                const expired = hasPromoConfig && !promo.activeNow && promo.endsAt && new Date(promo.endsAt).getTime() <= Date.now();
                const inWindowInactive = hasPromoConfig && !promo.activeNow && !scheduled && !expired;
                return (
                  <li key={item.serviceId} className="px-5 py-4">
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-copper-deep">{item.category}</p>
                          {!item.active || !item.visible ? (
                            <span className="rounded-full bg-ink/[0.06] px-2 py-0.5 text-[10.5px] font-semibold text-ink/50">
                              {!item.active ? 'Serviço desativado' : 'Oculto no perfil público'}
                            </span>
                          ) : null}
                        </div>
                        <h3 className="mt-0.5 text-[15px] font-semibold tracking-[-0.02em] text-ink">{item.name}</h3>

                        <div className="mt-2 flex flex-wrap items-end gap-x-4 gap-y-1.5">
                          <div>
                            <p className="text-[10.5px] font-bold uppercase tracking-[0.12em] text-ink/40">Preço original</p>
                            <p className={`text-[15px] font-bold ${promo.activeNow && item.effectivePriceCents < item.priceCents ? 'text-ink/45 line-through' : 'text-ink'}`}>
                              {formatBRL(item.priceCents)}
                            </p>
                          </div>
                          {promo.activeNow && item.effectivePriceCents < item.priceCents ? (
                            <div>
                              <p className="text-[10.5px] font-bold uppercase tracking-[0.12em] text-copper-deep">Preço promocional ativo</p>
                              <p className="text-[18px] font-bold tracking-[-0.02em] text-ink">{formatBRL(item.effectivePriceCents)}</p>
                            </div>
                          ) : null}
                          {promo.activeNow && item.effectivePriceCents < item.priceCents ? (
                            <span className="mb-0.5 inline-flex items-center gap-1 rounded-full bg-copper/15 px-2.5 py-1 text-[11px] font-bold text-copper-deep">
                              <BadgePercent className="h-3.5 w-3.5" /> {promoDiscountLabel(item)}
                            </span>
                          ) : null}
                        </div>

                        {hasPromoConfig ? (
                          <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-ink/55">
                            <span className="font-semibold text-ink/70">{promoValueLabel(promo.type, promo.value)}</span>
                            {scheduled ? (
                              <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10.5px] font-bold text-amber-800">
                                <CalendarClock className="h-3 w-3" /> Agendada para {formatDateTime(promo.startsAt as string)}
                              </span>
                            ) : null}
                            {expired ? (
                              <span className="rounded-full border border-ink/12 bg-white px-2 py-0.5 text-[10.5px] font-bold text-ink/50">Expirada em {formatDateTime(promo.endsAt as string)}</span>
                            ) : null}
                            {inWindowInactive ? (
                              <span className="rounded-full border border-ink/12 bg-white px-2 py-0.5 text-[10.5px] font-bold text-ink/50">Inativa</span>
                            ) : null}
                            {promo.startsAt || promo.endsAt ? (
                              <span className="text-[11.5px] text-ink/45">
                                {promo.startsAt ? `De ${formatDateTime(promo.startsAt)}` : 'Sem data de início'}
                                {' · '}
                                {promo.endsAt ? `até ${formatDateTime(promo.endsAt)}` : 'sem data de término'}
                              </span>
                            ) : null}
                          </div>
                        ) : (
                          <p className="mt-2 text-[12px] text-ink/40">Nenhuma promoção configurada.</p>
                        )}
                      </div>

                      <div className="flex shrink-0 flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => openModal(item)}
                          disabled={!canDiscount}
                          className="inline-flex h-9 items-center gap-1.5 rounded-full border border-ink/15 bg-white px-3.5 text-[12px] font-semibold text-ink transition-colors hover:border-ink/40 disabled:pointer-events-none disabled:opacity-40"
                        >
                          <Pencil className="h-3.5 w-3.5" /> {hasPromoConfig ? 'Editar promoção' : 'Criar promoção'}
                        </button>
                        {promo.enabled ? (
                          <button
                            type="button"
                            onClick={() => void handleQuickDisable(item)}
                            disabled={!canDiscount || disablingId === item.serviceId}
                            className="inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-[12px] font-semibold text-red-700 transition-colors hover:bg-red-50 disabled:pointer-events-none disabled:opacity-40"
                          >
                            {disablingId === item.serviceId ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <XCircle className="h-3.5 w-3.5" />}
                            Desativar
                          </button>
                        ) : null}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </SectionCard>
      </div>

      <Modal
        open={Boolean(target)}
        onClose={() => { if (!saving) setTarget(null); }}
        title={target ? `Promoção · ${target.name}` : 'Promoção'}
        description="O valor final é calculado automaticamente. O preço original continua visível para o cliente."
        size="lg"
        footer={(
          <>
            <Button variant="outline-dark" size="sm" onClick={() => setTarget(null)} disabled={saving}>Cancelar</Button>
            <Button type="submit" form="barber-promo-form" variant="dark" size="sm" disabled={saving || !canDiscount}>
              {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
              {saving ? 'Salvando…' : 'Salvar promoção'}
            </Button>
          </>
        )}
      >
        {target ? (
          <form id="barber-promo-form" onSubmit={handleSubmit} noValidate className="space-y-4">
            <div className="flex items-center justify-between gap-3 rounded-2xl border border-ink/[0.08] bg-bone/40 px-4 py-3">
              <div>
                <p className="text-[13px] font-semibold text-ink">Ativar promoção</p>
                <p className="mt-0.5 text-[11.5px] leading-relaxed text-ink/50">Quando desligada, o serviço volta ao preço original.</p>
              </div>
              <Toggle
                checked={form.enabled}
                onChange={(next) => setForm((f) => ({ ...f, enabled: next }))}
                label="Ativar promoção"
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Tipo de desconto" htmlFor="promo-type" error={fieldErrors.type}>
                <select
                  id="promo-type"
                  value={form.type}
                  onChange={(e) => setForm((f) => ({ ...f, type: e.target.value as PromoType, value: '' }))}
                  disabled={!form.enabled || !canDiscount}
                  className="field-input disabled:opacity-60"
                >
                  {TYPE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>{opt.label}</option>
                  ))}
                </select>
              </Field>
              <Field
                label={form.type === 'percent' ? 'Percentual de desconto (%)' : form.type === 'fixed' ? 'Valor do desconto (R$)' : 'Preço promocional (R$)'}
                htmlFor="promo-value"
                error={fieldErrors.value}
                hint={form.type === 'percent' ? 'Ex.: 20 para 20% de desconto.' : 'Use vírgula para os centavos. Ex.: 8,00.'}
              >
                <input
                  id="promo-value"
                  type="text"
                  inputMode={form.type === 'percent' ? 'numeric' : 'decimal'}
                  value={form.value}
                  onChange={(e) => setForm((f) => ({ ...f, value: e.target.value }))}
                  disabled={!form.enabled || !canDiscount}
                  placeholder={form.type === 'percent' ? '20' : '0,00'}
                  className="field-input disabled:opacity-60"
                  aria-invalid={Boolean(fieldErrors.value)}
                />
              </Field>
            </div>

            {form.enabled && preview?.valid && preview.price !== null ? (
              <div className="rounded-2xl border border-copper/30 bg-copper/[0.07] px-4 py-3">
                <p className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-copper-deep">Pré-visualização</p>
                <div className="mt-1 flex flex-wrap items-baseline gap-2">
                  <span className="text-[13px] text-ink/45 line-through">{formatBRL(target.priceCents)}</span>
                  <span className="text-[22px] font-bold tracking-[-0.03em] text-ink">{formatBRL(preview.price)}</span>
                  {preview.discountPercent > 0 ? (
                    <span className="rounded-full bg-copper/20 px-2.5 py-0.5 text-[11px] font-bold text-copper-deep">{preview.discountPercent}% OFF</span>
                  ) : null}
                </div>
                <p className="mt-1 text-[11.5px] text-ink/50">O cliente verá o preço original riscado e o valor promocional em destaque.</p>
              </div>
            ) : null}
            {form.enabled && preview && !preview.valid ? (
              <p className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-[12.5px] font-medium text-red-700">{preview.message}</p>
            ) : null}

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Início da promoção (opcional)" htmlFor="promo-start" error={fieldErrors.startsAt} hint="Em branco: começa imediatamente.">
                <input
                  id="promo-start"
                  type="datetime-local"
                  value={form.startsAt}
                  onChange={(e) => setForm((f) => ({ ...f, startsAt: e.target.value }))}
                  disabled={!form.enabled || !canDiscount}
                  className="field-input disabled:opacity-60"
                  aria-invalid={Boolean(fieldErrors.startsAt)}
                />
              </Field>
              <Field label="Término da promoção (opcional)" htmlFor="promo-end" error={fieldErrors.endsAt} hint="Em branco: sem data para encerrar.">
                <input
                  id="promo-end"
                  type="datetime-local"
                  value={form.endsAt}
                  onChange={(e) => setForm((f) => ({ ...f, endsAt: e.target.value }))}
                  disabled={!form.enabled || !canDiscount}
                  className="field-input disabled:opacity-60"
                  aria-invalid={Boolean(fieldErrors.endsAt)}
                />
              </Field>
            </div>

            <FormError message={formError} />
            <p className="text-[11.5px] leading-relaxed text-ink/45">
              {TYPE_LABEL[form.type]} · Descontos inválidos, valores negativos e datas inconsistentes são bloqueados pelo servidor. Agendamentos já confirmados não são alterados.
            </p>
          </form>
        ) : null}
      </Modal>
    </>
  );
}

function promoDiscountLabel(item: BarberServiceItem) {
  if (item.promo.type === 'percent' && item.promo.value !== null) return `${item.promo.value}% OFF`;
  return `${item.discountPercent}% OFF`;
}
