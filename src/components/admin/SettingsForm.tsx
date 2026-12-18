'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  BadgeCheck, Building2, Clock, Info, MapPin, Palette, Save, Share2, ShieldCheck, SlidersHorizontal, X,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/Button';
import {
  AdminPageHeader, Field, FormError, LoadingBlock, SectionCard, Toggle,
} from '@/components/admin/AdminUI';
import { ImageUploadField } from '@/components/admin/ImageUploadField';
import { ApiClientError, apiFetch } from '@/lib/client-api';
import { WEEKDAYS, formatPhoneInput } from '@/lib/format';
import type { BusinessHour, Settings } from '@/types';
import type { AdminSettingsBundle } from '@/types/admin';

type DayForm = {
  weekday: number;
  closed: boolean;
  openTime: string;
  closeTime: string;
  breakStart: string;
  breakEnd: string;
};

const DEFAULT_OPEN: DayForm = { weekday: 0, closed: true, openTime: '09:00', closeTime: '19:00', breakStart: '', breakEnd: '' };

const TIMEZONES = [
  'America/Sao_Paulo', 'America/Manaus', 'America/Belem', 'America/Fortaleza', 'America/Recife',
  'America/Bahia', 'America/Cuiaba', 'America/Campo_Grande', 'America/Porto_Velho', 'America/Rio_Branco',
  'America/Maceio', 'America/Araguaina', 'America/Santarem', 'America/Boa_Vista', 'America/Noronha',
];

function toDayForm(day: BusinessHour, weekday: number): DayForm {
  return {
    weekday,
    closed: day.closed,
    openTime: day.openTime ?? '09:00',
    closeTime: day.closeTime ?? '19:00',
    breakStart: day.breakStart ?? '',
    breakEnd: day.breakEnd ?? '',
  };
}

function normalizeDays(days: BusinessHour[]): DayForm[] {
  return Array.from({ length: 7 }, (_, weekday) => {
    const found = days.find((day) => day.weekday === weekday);
    return found ? toDayForm(found, weekday) : { ...DEFAULT_OPEN, weekday };
  });
}

export function SettingsForm() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [days, setDays] = useState<DayForm[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const applyBundle = useCallback((bundle: AdminSettingsBundle) => {
    setSettings(bundle.settings);
    setDays(normalizeDays(bundle.businessHours));
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const bundle = await apiFetch<AdminSettingsBundle>('/api/admin/settings');
      applyBundle(bundle);
      setFieldErrors({});
      setFormError(null);
    } catch (err) {
      setLoadError(err instanceof ApiClientError ? err.message : 'Não foi possível carregar as configurações.');
    } finally {
      setLoading(false);
    }
  }, [applyBundle]);

  useEffect(() => {
    void load();
  }, [load]);

  function set<K extends keyof Settings>(key: K, value: Settings[K]) {
    setSettings((prev) => (prev ? { ...prev, [key]: value } : prev));
  }

  function updateDay(weekday: number, patch: Partial<DayForm>) {
    setDays((prev) => prev.map((day) => (day.weekday === weekday ? { ...day, ...patch } : day)));
  }

  async function handleSave() {
    if (!settings) return;
    setSaving(true);
    setFormError(null);
    setFieldErrors({});
    try {
      const body = {
        businessName: settings.businessName,
        tagline: settings.tagline,
        logoUrl: settings.logoUrl || null,
        description: settings.description,
        coverUrl: settings.coverUrl || null,
        colorPrimary: settings.colorPrimary,
        colorSecondary: settings.colorSecondary,
        colorDeep: settings.colorDeep,
        publicPageEnabled: settings.publicPageEnabled,
        showAbout: settings.showAbout,
        showServices: settings.showServices,
        showGallery: settings.showGallery,
        showTeam: settings.showTeam,
        showReviews: settings.showReviews,
        showContact: settings.showContact,
        addressStreet: settings.addressStreet,
        addressNumber: settings.addressNumber,
        addressComplement: settings.addressComplement,
        addressNeighborhood: settings.addressNeighborhood,
        addressCity: settings.addressCity,
        addressState: settings.addressState,
        addressPostalCode: settings.addressPostalCode,
        phone: settings.phone,
        whatsapp: settings.whatsapp,
        email: settings.email,
        instagram: settings.instagram,
        facebook: settings.facebook,
        tiktok: settings.tiktok,
        timezone: settings.timezone,
        cancellationHours: settings.cancellationHours,
        rescheduleHours: settings.rescheduleHours,
        minLeadMinutes: settings.minLeadMinutes,
        slotIntervalMin: settings.slotIntervalMin,
        maxAdvanceDays: settings.maxAdvanceDays,
        autoConfirm: settings.autoConfirm,
        demoMode: settings.demoMode,
        businessHours: days.map((day) => ({
          weekday: day.weekday,
          closed: day.closed,
          openTime: day.closed ? null : day.openTime,
          closeTime: day.closed ? null : day.closeTime,
          breakStart: day.closed || !day.breakStart ? null : day.breakStart,
          breakEnd: day.closed || !day.breakEnd ? null : day.breakEnd,
        })),
      };
      const bundle = await apiFetch<AdminSettingsBundle>('/api/admin/settings', { method: 'PUT', body });
      applyBundle(bundle);
      toast.success('Configurações salvas. As mudanças já valem no site e no agendamento.');
    } catch (err) {
      if (err instanceof ApiClientError) {
        setFieldErrors(err.fieldErrors);
        const general = Object.entries(err.fieldErrors)
          .filter(([key]) => key !== 'businessHours' && !key.startsWith('businessHours.'))
          .map(([, message]) => message);
        setFormError(general.length ? null : err.fieldErrors.businessHours || err.message);
      } else {
        setFormError('Não foi possível salvar as configurações.');
      }
    } finally {
      setSaving(false);
    }
  }

  if (loading && !settings) {
    return (
      <div>
        <AdminPageHeader kicker="Sistema" title="Configurações" description="Identidade, endereço, horários e regras de agendamento da barbearia." />
        <div className="admin-surface"><LoadingBlock label="Carregando configurações…" /></div>
      </div>
    );
  }

  if (loadError || !settings) {
    return (
      <div>
        <AdminPageHeader kicker="Sistema" title="Configurações" />
        <div className="admin-surface flex flex-col items-center gap-3 px-6 py-12 text-center">
          <p className="text-[13.5px] font-medium text-ink/65">{loadError ?? 'Configurações indisponíveis.'}</p>
          <Button variant="outline-dark" size="sm" onClick={() => void load()}>Tentar novamente</Button>
        </div>
      </div>
    );
  }

  const err = (key: string) => fieldErrors[key];
  const hoursErrors = Object.entries(fieldErrors).filter(([key]) => key === 'businessHours' || key.startsWith('businessHours.'));

  return (
    <div className="pb-24">
      <AdminPageHeader
        kicker="Sistema"
        title="Configurações"
        description="Tudo aqui vale imediatamente para o site público e para as regras de agendamento. Alterações ficam registradas na auditoria."
        actions={
          <Button size="sm" onClick={() => void handleSave()} disabled={saving}>
            <Save className="h-3.5 w-3.5" />
            {saving ? 'Salvando…' : 'Salvar alterações'}
          </Button>
        }
      />

      <div className="space-y-5">
        <SectionCard title={<span className="inline-flex items-center gap-2"><Building2 className="h-4 w-4 text-copper-deep" />Identidade da marca</span>} description="Nome, assinatura e logotipo exibidos no site, no painel e nas comunicações.">
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="space-y-4">
              <Field label="Nome da barbearia" htmlFor="set-name" error={err('businessName')}>
                <input id="set-name" value={settings.businessName} onChange={(event) => set('businessName', event.target.value)} className="field-input" maxLength={80} />
              </Field>
              <Field label="Assinatura / tagline" htmlFor="set-tagline" error={err('tagline')} hint="Frase curta exibida abaixo do logotipo e no rodapé.">
                <input id="set-tagline" value={settings.tagline} onChange={(event) => set('tagline', event.target.value)} className="field-input" maxLength={140} />
              </Field>
            </div>
            <Field label="Logotipo" error={err('logoUrl')} hint="Prefira PNG com fundo transparente. Sem logotipo, usamos a marca tipográfica Vértice.">
              <ImageUploadField value={settings.logoUrl ?? ''} onChange={(url) => set('logoUrl', url || null)} folder="brand" aspect="video" hint="PNG, JPG ou WebP até 5 MB. Ideal: fundo transparente ou escuro." />
            </Field>
          </div>
        </SectionCard>

        <SectionCard title={<span className="inline-flex items-center gap-2"><MapPin className="h-4 w-4 text-copper-deep" />Endereço</span>} description="Usado na página pública, no rodapé e na página de agendamento.">
          <div className="grid gap-4 sm:grid-cols-6">
            <Field label="Rua / logradouro" htmlFor="set-street" className="sm:col-span-4" error={err('addressStreet')}>
              <input id="set-street" value={settings.addressStreet} onChange={(event) => set('addressStreet', event.target.value)} className="field-input" maxLength={160} />
            </Field>
            <Field label="Número" htmlFor="set-number" className="sm:col-span-2" error={err('addressNumber')}>
              <input id="set-number" value={settings.addressNumber} onChange={(event) => set('addressNumber', event.target.value)} className="field-input" maxLength={20} />
            </Field>
            <Field label="Complemento" htmlFor="set-complement" className="sm:col-span-3" error={err('addressComplement')}>
              <input id="set-complement" value={settings.addressComplement} onChange={(event) => set('addressComplement', event.target.value)} className="field-input" maxLength={80} placeholder="Ex.: Loja 2" />
            </Field>
            <Field label="Bairro" htmlFor="set-neighborhood" className="sm:col-span-3" error={err('addressNeighborhood')}>
              <input id="set-neighborhood" value={settings.addressNeighborhood} onChange={(event) => set('addressNeighborhood', event.target.value)} className="field-input" maxLength={80} />
            </Field>
            <Field label="Cidade" htmlFor="set-city" className="sm:col-span-3" error={err('addressCity')}>
              <input id="set-city" value={settings.addressCity} onChange={(event) => set('addressCity', event.target.value)} className="field-input" maxLength={80} />
            </Field>
            <Field label="UF" htmlFor="set-state" className="sm:col-span-1" error={err('addressState')}>
              <input id="set-state" value={settings.addressState} onChange={(event) => set('addressState', event.target.value.toUpperCase())} className="field-input" maxLength={2} />
            </Field>
            <Field label="CEP" htmlFor="set-cep" className="sm:col-span-2" error={err('addressPostalCode')}>
              <input id="set-cep" value={settings.addressPostalCode} onChange={(event) => set('addressPostalCode', event.target.value)} className="field-input" maxLength={12} inputMode="numeric" />
            </Field>
          </div>
        </SectionCard>

        <SectionCard title={<span className="inline-flex items-center gap-2"><Share2 className="h-4 w-4 text-copper-deep" />Contato e redes sociais</span>} description="Telefone, WhatsApp (usado pelo botão flutuante) e links das redes.">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Telefone" htmlFor="set-phone" error={err('phone')}>
              <input id="set-phone" value={formatPhoneInput(settings.phone)} onChange={(event) => set('phone', formatPhoneInput(event.target.value))} className="field-input" inputMode="tel" placeholder="(11) 3000-0000" />
            </Field>
            <Field label="WhatsApp" htmlFor="set-whatsapp" error={err('whatsapp')} hint="Somente números com DDD. Ex.: 11999999999">
              <input id="set-whatsapp" value={formatPhoneInput(settings.whatsapp)} onChange={(event) => set('whatsapp', formatPhoneInput(event.target.value))} className="field-input" inputMode="tel" placeholder="(11) 99999-9999" />
            </Field>
            <Field label="E-mail" htmlFor="set-email" error={err('email')}>
              <input id="set-email" type="email" value={settings.email} onChange={(event) => set('email', event.target.value)} className="field-input" placeholder="contato@barbearia.com.br" />
            </Field>
            <Field label="Instagram" htmlFor="set-instagram" error={err('instagram')} hint="Link completo ou @perfil.">
              <input id="set-instagram" value={settings.instagram} onChange={(event) => set('instagram', event.target.value)} className="field-input" placeholder="https://instagram.com/suabarbearia" />
            </Field>
            <Field label="Facebook" htmlFor="set-facebook" error={err('facebook')}>
              <input id="set-facebook" value={settings.facebook} onChange={(event) => set('facebook', event.target.value)} className="field-input" placeholder="https://facebook.com/suabarbearia" />
            </Field>
            <Field label="TikTok" htmlFor="set-tiktok" error={err('tiktok')}>
              <input id="set-tiktok" value={settings.tiktok} onChange={(event) => set('tiktok', event.target.value)} className="field-input" placeholder="https://tiktok.com/@suabarbearia" />
            </Field>
          </div>
        </SectionCard>

        <SectionCard
          title={<span className="inline-flex items-center gap-2"><Palette className="h-4 w-4 text-copper-deep" />Aparência e página do estabelecimento</span>}
          description="Dados próprios deste estabelecimento, salvos no banco. As cores já valem no site atual; descrição, capa e seções serão usadas pela página pública individual na próxima etapa."
        >
          <div className="grid gap-4 lg:grid-cols-2">
            <Field label="Descrição do estabelecimento" htmlFor="set-description" error={err('description')} hint="Texto de apresentação (até 2000 caracteres). Ainda não é exibido no site atual.">
              <textarea
                id="set-description"
                value={settings.description}
                onChange={(event) => set('description', event.target.value)}
                className="field-input min-h-[132px]"
                maxLength={2000}
              />
            </Field>
            <Field label="Imagem de capa" error={err('coverUrl')} hint="Fotografia de destaque para o topo da futura página individual. Sem capa, a página usará a imagem padrão.">
              <ImageUploadField value={settings.coverUrl ?? ''} onChange={(url) => set('coverUrl', url || null)} folder="brand" aspect="video" hint="JPG, PNG ou WebP até 5 MB. Horizontal, proporção 16:9." />
            </Field>
          </div>

          <div className="mt-4 grid gap-4 sm:grid-cols-3">
            {([
              ['colorPrimary', 'Cor principal', 'set-color-primary'],
              ['colorSecondary', 'Cor secundária', 'set-color-secondary'],
              ['colorDeep', 'Cor de destaque escura', 'set-color-deep'],
            ] as const).map(([key, label, id]) => (
              <Field key={key} label={label} htmlFor={id} error={err(key)}>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={/^#[0-9a-fA-F]{6}$/.test(settings[key]) ? settings[key] : '#c47a4a'}
                    onChange={(event) => set(key, event.target.value)}
                    className="h-10 w-12 shrink-0 cursor-pointer rounded-lg border border-ink/10 bg-white p-1"
                    aria-label={`${label} (seletor)`}
                  />
                  <input
                    id={id}
                    value={settings[key]}
                    onChange={(event) => set(key, event.target.value.trim().toLowerCase())}
                    className="field-input font-mono"
                    maxLength={7}
                    placeholder="#c47a4a"
                    spellCheck={false}
                  />
                </div>
              </Field>
            ))}
          </div>

          <div className="mt-4 flex items-start gap-3 rounded-xl border border-ink/[0.08] bg-bone/40 px-4 py-3">
            <Toggle checked={settings.publicPageEnabled} onChange={(next) => set('publicPageEnabled', next)} label="Página pública individual" />
            <div>
              <p className="text-[13px] font-semibold text-ink">Página pública individual do estabelecimento</p>
              <p className="text-[11.5px] leading-relaxed text-ink/50">
                A preferência fica salva no banco, mas a página individual ainda não é publicada nesta etapa. O endereço próprio (<code className="font-mono text-ink/70">/{settings.slug}</code>) só passa a existir quando a rota pública for ativada.
              </p>
            </div>
          </div>

          <div className="mt-4">
            <p className="field-label">Seções exibidas na página individual</p>
            <p className="mt-1 text-[11.5px] leading-relaxed text-ink/50">
              Escolha o que a página individual vai mostrar quando for publicada. A seleção não altera o site atual.
            </p>
            <div className="mt-2.5 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
              {([
                ['showAbout', 'Sobre o estabelecimento'],
                ['showServices', 'Serviços e preços'],
                ['showGallery', 'Galeria de fotos'],
                ['showTeam', 'Equipe'],
                ['showReviews', 'Avaliações'],
                ['showContact', 'Contato e localização'],
              ] as const).map(([key, label]) => (
                <div key={key} className="flex items-center gap-2.5 rounded-xl border border-ink/[0.08] bg-white px-3 py-2.5">
                  <Toggle checked={settings[key]} onChange={(next) => set(key, next)} label={label} />
                  <span className="text-[12.5px] font-medium text-ink/75">{label}</span>
                </div>
              ))}
            </div>
          </div>
        </SectionCard>

        <SectionCard
          title={<span className="inline-flex items-center gap-2"><Clock className="h-4 w-4 text-copper-deep" />Horário de funcionamento</span>}
          description="Define quando a barbearia abre. O intervalo (almoço) é descontado dos horários disponíveis para agendamento."
        >
          {hoursErrors.length > 0 ? (
            <div className="mb-4">
              <FormError message={hoursErrors.map(([, message]) => message).join(' ')} />
            </div>
          ) : null}
          <div className="space-y-2.5">
            {days.map((day) => (
              <div key={day.weekday} className={`rounded-xl border px-4 py-3 transition-colors ${day.closed ? 'border-ink/[0.06] bg-bone/30' : 'border-ink/[0.08] bg-white'}`}>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
                  <div className="flex w-[150px] shrink-0 items-center gap-3">
                    <Toggle
                      checked={!day.closed}
                      onChange={(open) => updateDay(day.weekday, { closed: !open })}
                      label={`${WEEKDAYS[day.weekday]} ${day.closed ? 'aberto' : 'fechado'}`}
                    />
                    <span className={`text-[13px] font-semibold ${day.closed ? 'text-ink/45' : 'text-ink'}`}>{WEEKDAYS[day.weekday]}</span>
                  </div>
                  {day.closed ? (
                    <span className="text-[12.5px] font-medium text-ink/40">Fechado</span>
                  ) : (
                    <div className="flex flex-1 flex-wrap items-center gap-x-5 gap-y-3">
                      <label className="flex items-center gap-2 text-[12px] font-medium text-ink/55">
                        Abertura
                        <input type="time" value={day.openTime} onChange={(event) => updateDay(day.weekday, { openTime: event.target.value })} className="field-input h-9! w-[118px]! px-2.5!" aria-label={`Abertura ${WEEKDAYS[day.weekday]}`} />
                      </label>
                      <label className="flex items-center gap-2 text-[12px] font-medium text-ink/55">
                        Fechamento
                        <input type="time" value={day.closeTime} onChange={(event) => updateDay(day.weekday, { closeTime: event.target.value })} className="field-input h-9! w-[118px]! px-2.5!" aria-label={`Fechamento ${WEEKDAYS[day.weekday]}`} />
                      </label>
                      <label className="flex items-center gap-2 text-[12px] font-medium text-ink/55">
                        Intervalo
                        <input type="time" value={day.breakStart} onChange={(event) => updateDay(day.weekday, { breakStart: event.target.value })} className="field-input h-9! w-[110px]! px-2.5!" aria-label={`Início do intervalo ${WEEKDAYS[day.weekday]}`} />
                        <span className="text-ink/35">até</span>
                        <input type="time" value={day.breakEnd} onChange={(event) => updateDay(day.weekday, { breakEnd: event.target.value })} className="field-input h-9! w-[110px]! px-2.5!" aria-label={`Fim do intervalo ${WEEKDAYS[day.weekday]}`} />
                      </label>
                      {(day.breakStart || day.breakEnd) ? (
                        <button
                          type="button"
                          onClick={() => updateDay(day.weekday, { breakStart: '', breakEnd: '' })}
                          className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-ink/45 hover:text-red-700"
                        >
                          <X className="h-3 w-3" />Sem intervalo
                        </button>
                      ) : null}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </SectionCard>

        <SectionCard
          title={<span className="inline-flex items-center gap-2"><SlidersHorizontal className="h-4 w-4 text-copper-deep" />Regras de agendamento</span>}
          description="Controlam o funcionamento do agendamento online, remarcações e cancelamentos."
        >
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            <Field label="Cancelamento pelo cliente (horas antes)" htmlFor="set-cancel" error={err('cancellationHours')} hint="Clientes só podem cancelar online com esta antecedência mínima.">
              <input id="set-cancel" type="number" min={0} max={168} value={settings.cancellationHours} onChange={(event) => set('cancellationHours', Number.parseInt(event.target.value, 10) || 0)} className="field-input" />
            </Field>
            <Field label="Remarcação pelo cliente (horas antes)" htmlFor="set-resch" error={err('rescheduleHours')} hint="Antecedência mínima para o cliente trocar o horário online.">
              <input id="set-resch" type="number" min={0} max={168} value={settings.rescheduleHours} onChange={(event) => set('rescheduleHours', Number.parseInt(event.target.value, 10) || 0)} className="field-input" />
            </Field>
            <Field label="Antecedência mínima (minutos)" htmlFor="set-lead" error={err('minLeadMinutes')} hint="Quanto tempo antes do horário ainda é possível agendar.">
              <input id="set-lead" type="number" min={0} max={1440} step={5} value={settings.minLeadMinutes} onChange={(event) => set('minLeadMinutes', Number.parseInt(event.target.value, 10) || 0)} className="field-input" />
            </Field>
            <Field label="Intervalo entre horários" htmlFor="set-slot" error={err('slotIntervalMin')} hint="Granularidade dos horários ofertados.">
              <select id="set-slot" value={settings.slotIntervalMin} onChange={(event) => set('slotIntervalMin', Number.parseInt(event.target.value, 10))} className="field-input">
                {[10, 15, 20, 30, 45, 60].map((minutes) => (
                  <option key={minutes} value={minutes}>{minutes} minutos</option>
                ))}
              </select>
            </Field>
            <Field label="Agendar com até (dias)" htmlFor="set-advance" error={err('maxAdvanceDays')} hint="Limite de quantos dias à frente a agenda fica aberta.">
              <input id="set-advance" type="number" min={1} max={365} value={settings.maxAdvanceDays} onChange={(event) => set('maxAdvanceDays', Number.parseInt(event.target.value, 10) || 1)} className="field-input" />
            </Field>
            <Field label="Fuso horário (IANA)" htmlFor="set-tz" error={err('timezone')} hint="Usado para todos os horários, relatórios e janelas de pagamento.">
              <input id="set-tz" list="tz-list" value={settings.timezone} onChange={(event) => set('timezone', event.target.value)} className="field-input" />
              <datalist id="tz-list">
                {TIMEZONES.map((tz) => <option key={tz} value={tz} />)}
              </datalist>
            </Field>
          </div>
          <div className="mt-4 flex items-start gap-3 rounded-xl border border-ink/[0.08] bg-bone/40 px-4 py-3">
            <Toggle checked={settings.autoConfirm} onChange={(next) => set('autoConfirm', next)} label="Confirmação automática" />
            <div>
              <p className="text-[13px] font-semibold text-ink">Confirmação automática de agendamentos online</p>
              <p className="text-[11.5px] leading-relaxed text-ink/50">
                Ativado: novos agendamentos já entram como <strong className="font-semibold text-ink/70">confirmados</strong>. Desativado: entram como agendados e aguardam confirmação do profissional ou do painel.
              </p>
            </div>
          </div>
        </SectionCard>

        <SectionCard title={<span className="inline-flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-copper-deep" />Modo demonstração</span>} description="Dados de exemplo identificados como demo, úteis para apresentar o sistema antes de operar com dados reais.">
          <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3.5">
            <Toggle checked={settings.demoMode} onChange={(next) => set('demoMode', next)} label="Modo demonstração" />
            <div>
              <p className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-amber-950">
                <BadgeCheck className="h-3.5 w-3.5" />
                {settings.demoMode ? 'Modo demonstração ativo' : 'Modo demonstração desativado'}
              </p>
              <p className="mt-0.5 text-[12px] leading-relaxed text-amber-950/70">
                {settings.demoMode
                  ? 'Um aviso de demonstração aparece no painel e no site, deixando claro que existem dados de exemplo. Desative quando a barbearia for operar com dados reais.'
                  : 'O site e o painel são exibidos como ambiente de produção. Certifique-se de remover dados de demonstração antes de divulgar.'}
              </p>
            </div>
          </div>
          <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-ink/[0.07] px-4 py-3 text-[12px] leading-relaxed text-ink/55">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-ink/35" />
            <p>
              <strong className="font-semibold text-ink/70">Faturamento:</strong> apenas pagamentos registrados manualmente (com status “pago”) entram no faturamento confirmado. Agendamentos concluídos sem pagamento aparecem como “a receber”.
            </p>
          </div>
        </SectionCard>

        {formError ? <FormError message={formError} /> : null}
      </div>

      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-ink/10 bg-paper/90 px-4 py-3 backdrop-blur-md lg:left-[268px]">
        <div className="mx-auto flex max-w-[1420px] items-center justify-between gap-3 lg:px-10">
          <p className="hidden text-[12.5px] text-ink/50 sm:block">Alterações não salvas são perdidas ao sair da página.</p>
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" onClick={() => void load()} disabled={saving}>Descartar</Button>
            <Button size="sm" onClick={() => void handleSave()} disabled={saving}>
              <Save className="h-3.5 w-3.5" />
              {saving ? 'Salvando…' : 'Salvar alterações'}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
