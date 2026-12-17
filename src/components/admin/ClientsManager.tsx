'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  CalendarClock, Mail, Pencil, Phone, Plus, Search, Trash2, UserRound, Users, Wallet,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import {
  AdminPageHeader, EmptyState, Field, FormError, Pagination, PaymentPill, SectionCard, StatusBadge, TableSkeleton, useDebounced,
} from '@/components/admin/AdminUI';
import { TIER_LABEL, TierBadge } from '@/components/account/parts';
import { ApiClientError, apiFetch } from '@/lib/client-api';
import {
  formatBRL, formatDateShort, formatDateTime, formatPhone, formatPhoneInput, initials,
} from '@/lib/format';
import type { AdminClient, AdminClientDetail, AdminListResponse } from '@/types/admin';

type ClientFormState = { name: string; email: string; phone: string; notes: string };
const EMPTY_FORM: ClientFormState = { name: '', email: '', phone: '', notes: '' };

export function ClientsManager({ timezone }: { timezone: string }) {
  const [query, setQuery] = useState('');
  const debouncedQuery = useDebounced(query, 350);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<AdminListResponse<AdminClient> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<AdminClient | null>(null);
  const [form, setForm] = useState<ClientFormState>(EMPTY_FORM);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [detailOpen, setDetailOpen] = useState(false);
  const [detail, setDetail] = useState<AdminClientDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  const [deleting, setDeleting] = useState<AdminClient | null>(null);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ page: String(page), pageSize: '20' });
      if (debouncedQuery.trim()) params.set('q', debouncedQuery.trim());
      const result = await apiFetch<AdminListResponse<AdminClient>>(`/api/admin/clients?${params.toString()}`);
      setData(result);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Não foi possível carregar os clientes.');
    } finally {
      setLoading(false);
    }
  }, [page, debouncedQuery]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    setPage(1);
  }, [debouncedQuery]);

  function openCreate() {
    setEditing(null);
    setForm(EMPTY_FORM);
    setFieldErrors({});
    setFormError(null);
    setFormOpen(true);
  }

  function openEdit(client: AdminClient) {
    setEditing(client);
    setForm({ name: client.name, email: client.email ?? '', phone: client.phone ? formatPhoneInput(client.phone) : '', notes: client.notes ?? '' });
    setFieldErrors({});
    setFormError(null);
    setFormOpen(true);
  }

  async function handleSave() {
    setSaving(true);
    setFormError(null);
    setFieldErrors({});
    try {
      const body = {
        name: form.name.trim(),
        email: form.email.trim() || undefined,
        phone: form.phone.trim() || undefined,
        notes: form.notes.trim() || null,
      };
      if (editing) {
        await apiFetch(`/api/admin/clients/${editing.id}`, { method: 'PATCH', body });
        toast.success('Cliente atualizado.');
      } else {
        await apiFetch('/api/admin/clients', { method: 'POST', body });
        toast.success('Cliente cadastrado.');
      }
      setFormOpen(false);
      await load();
      if (detailOpen && editing) void openDetail(editing.id);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setFieldErrors(err.fieldErrors);
        setFormError(Object.keys(err.fieldErrors).length ? null : err.message);
      } else {
        setFormError('Não foi possível salvar o cliente.');
      }
    } finally {
      setSaving(false);
    }
  }

  async function openDetail(id: string) {
    setDetailOpen(true);
    setDetailLoading(true);
    setDetailError(null);
    setDetail(null);
    try {
      const result = await apiFetch<{ client: AdminClientDetail }>(`/api/admin/clients/${id}`);
      setDetail(result.client);
    } catch (err) {
      setDetailError(err instanceof ApiClientError ? err.message : 'Não foi possível carregar o histórico.');
    } finally {
      setDetailLoading(false);
    }
  }

  async function handleDelete() {
    if (!deleting) return;
    setDeleteLoading(true);
    setDeleteError(null);
    try {
      await apiFetch(`/api/admin/clients/${deleting.id}`, { method: 'DELETE' });
      toast.success('Cliente excluído.');
      setDeleting(null);
      if (detailOpen) setDetailOpen(false);
      if (data && data.items.length === 1 && page > 1) setPage(page - 1);
      else await load();
    } catch (err) {
      setDeleteError(err instanceof ApiClientError ? err.message : 'Não foi possível excluir o cliente.');
    } finally {
      setDeleteLoading(false);
    }
  }

  const items = data?.items ?? [];

  return (
    <div>
      <AdminPageHeader
        kicker="Relacionamento"
        title="Clientes"
        description="Cadastre, edite e acompanhe o histórico de cada cliente: visitas, gastos e agendamentos futuros."
        actions={
          <Button size="sm" onClick={openCreate}>
            <Plus className="h-3.5 w-3.5" />
            Novo cliente
          </Button>
        }
      />

      <SectionCard bodyClassName="p-0">
        <div className="flex flex-col gap-3 border-b border-ink/[0.07] px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative w-full sm:max-w-sm">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink/35" />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Buscar por nome, e-mail ou telefone…"
              className="field-input h-10! pl-10!"
              aria-label="Buscar clientes"
            />
          </div>
          <p className="text-[12px] font-medium text-ink/45">
            {data ? `${data.pagination.total} ${data.pagination.total === 1 ? 'cliente' : 'clientes'}` : '…'}
          </p>
        </div>

        {error ? (
          <div className="flex flex-col items-center gap-3 px-6 py-12 text-center">
            <p className="text-[13.5px] font-medium text-ink/65">{error}</p>
            <Button variant="outline-dark" size="sm" onClick={() => void load()}>Tentar novamente</Button>
          </div>
        ) : loading && !data ? (
          <TableSkeleton rows={7} />
        ) : items.length === 0 ? (
          <EmptyState
            icon={Users}
            title={debouncedQuery ? 'Nenhum cliente encontrado' : 'Sua base de clientes começa aqui'}
            description={debouncedQuery ? 'Tente outro termo de busca ou cadastre um novo cliente.' : 'Cadastre clientes para registrar o histórico de atendimentos e facilitar o agendamento manual.'}
            action={debouncedQuery ? undefined : <Button size="sm" onClick={openCreate}><Plus className="h-3.5 w-3.5" />Cadastrar cliente</Button>}
          />
        ) : (
          <>
            {/* Desktop */}
            <div className="hidden overflow-x-auto lg:block">
              <table className="w-full text-left text-[13px]">
                <thead>
                  <tr className="border-b border-ink/[0.07] text-[10.5px] font-bold uppercase tracking-[0.14em] text-ink/40">
                    <th className="px-5 py-3 font-bold">Cliente</th>
                    <th className="px-4 py-3 font-bold">Contato</th>
                    <th className="px-4 py-3 font-bold">Agendamentos</th>
                    <th className="px-4 py-3 font-bold">Última visita</th>
                    <th className="px-4 py-3 text-right font-bold">Total gasto</th>
                    <th className="px-4 py-3 text-right font-bold">Fidelidade</th>
                    <th className="px-5 py-3 text-right font-bold">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ink/[0.06]">
                  {items.map((client) => (
                    <tr key={client.id} className={`transition-colors hover:bg-bone/40 ${loading ? 'opacity-60' : ''}`}>
                      <td className="px-5 py-3.5">
                        <button type="button" onClick={() => void openDetail(client.id)} className="flex items-center gap-3 text-left">
                          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-graphite text-[11.5px] font-bold text-paper">
                            {initials(client.name)}
                          </span>
                          <span className="min-w-0">
                            <span className="block truncate font-semibold text-ink">{client.name}</span>
                            <span className="block truncate text-[11.5px] text-ink/45">
                              {client.notes ? client.notes.slice(0, 46) + (client.notes.length > 46 ? '…' : '') : client.isDemo ? 'Cliente de demonstração' : 'Sem observações'}
                            </span>
                          </span>
                        </button>
                      </td>
                      <td className="px-4 py-3.5">
                        {client.email ? (
                          <span className="flex items-center gap-1.5 text-ink/70"><Mail className="h-3.5 w-3.5 text-ink/35" />{client.email}</span>
                        ) : null}
                        {client.phone ? (
                          <span className="mt-1 flex items-center gap-1.5 text-ink/70"><Phone className="h-3.5 w-3.5 text-ink/35" />{formatPhone(client.phone)}</span>
                        ) : null}
                        {!client.email && !client.phone ? <span className="text-ink/35">—</span> : null}
                      </td>
                      <td className="px-4 py-3.5">
                        <span className="font-semibold text-ink">{client.appointmentsCount}</span>
                        {client.upcomingCount > 0 ? (
                          <span className="ml-2 rounded-full bg-amber-50 px-2 py-0.5 text-[10.5px] font-semibold text-amber-800">{client.upcomingCount} futuro(s)</span>
                        ) : null}
                      </td>
                      <td className="px-4 py-3.5 text-ink/60">
                        {client.lastVisitAt ? formatDateShort(client.lastVisitAt, timezone) : '—'}
                      </td>
                      <td className="px-4 py-3.5 text-right font-semibold text-ink">{formatBRL(client.totalSpentCents)}</td>
                      <td className="px-4 py-3.5">
                        <div className="flex flex-col items-end gap-1">
                          <TierBadge tier={client.tier} />
                          <span className="text-[11.5px] font-semibold tabular-nums text-ink/60">{client.points.toLocaleString('pt-BR')} pts</span>
                        </div>
                      </td>
                      <td className="px-5 py-3.5">
                        <div className="flex items-center justify-end gap-1">
                          <button type="button" onClick={() => openEdit(client)} className="flex h-8 w-8 items-center justify-center rounded-lg text-ink/45 transition-colors hover:bg-bone hover:text-ink" aria-label={`Editar ${client.name}`}>
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button type="button" onClick={() => { setDeleteError(null); setDeleting(client); }} className="flex h-8 w-8 items-center justify-center rounded-lg text-ink/45 transition-colors hover:bg-red-50 hover:text-red-700" aria-label={`Excluir ${client.name}`}>
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile */}
            <ul className="divide-y divide-ink/[0.06] lg:hidden">
              {items.map((client) => (
                <li key={client.id} className="px-4 py-4">
                  <div className="flex items-start gap-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-graphite text-[11.5px] font-bold text-paper">
                      {initials(client.name)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <button type="button" onClick={() => void openDetail(client.id)} className="block max-w-full truncate text-left text-[13.5px] font-semibold text-ink">
                        {client.name}
                      </button>
                      <p className="truncate text-[12px] text-ink/50">{client.email || formatPhone(client.phone)}</p>
                      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11.5px] text-ink/50">
                        <span>{client.appointmentsCount} agendamento(s)</span>
                        <span>{formatBRL(client.totalSpentCents)}</span>
                        <span>{client.points.toLocaleString('pt-BR')} pts · {TIER_LABEL[client.tier]}</span>
                        <span>{client.lastVisitAt ? `Última visita ${formatDateShort(client.lastVisitAt, timezone)}` : 'Sem visitas'}</span>
                      </div>
                    </div>
                    <div className="flex shrink-0 flex-col gap-1">
                      <button type="button" onClick={() => openEdit(client)} className="flex h-8 w-8 items-center justify-center rounded-lg text-ink/45 hover:bg-bone hover:text-ink" aria-label={`Editar ${client.name}`}>
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button type="button" onClick={() => { setDeleteError(null); setDeleting(client); }} className="flex h-8 w-8 items-center justify-center rounded-lg text-ink/45 hover:bg-red-50 hover:text-red-700" aria-label={`Excluir ${client.name}`}>
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </li>
              ))}
            </ul>

            <Pagination
              page={data?.pagination.page ?? 1}
              totalPages={data?.pagination.totalPages ?? 1}
              total={data?.pagination.total ?? 0}
              onChange={setPage}
            />
          </>
        )}
      </SectionCard>

      {/* Form modal */}
      <Modal
        open={formOpen}
        onClose={() => { if (!saving) setFormOpen(false); }}
        title={editing ? 'Editar cliente' : 'Novo cliente'}
        description={editing ? 'Atualize os dados de contato e as observações internas.' : 'Preencha os dados do cliente. Informe ao menos e-mail ou telefone.'}
        size="md"
        footer={
          <>
            <Button type="button" variant="ghost" onClick={() => setFormOpen(false)} disabled={saving}>Cancelar</Button>
            <Button type="button" onClick={() => void handleSave()} disabled={saving}>
              {saving ? 'Salvando…' : editing ? 'Salvar alterações' : 'Cadastrar cliente'}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Field label="Nome completo" htmlFor="client-name" error={fieldErrors.name}>
            <input
              id="client-name"
              value={form.name}
              onChange={(event) => setForm({ ...form, name: event.target.value })}
              className="field-input"
              placeholder="Ex.: João Pereira"
              maxLength={120}
              autoComplete="off"
              aria-invalid={Boolean(fieldErrors.name)}
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="E-mail" htmlFor="client-email" error={fieldErrors.email}>
              <input
                id="client-email"
                type="email"
                value={form.email}
                onChange={(event) => setForm({ ...form, email: event.target.value })}
                className="field-input"
                placeholder="cliente@email.com"
                maxLength={160}
                autoComplete="off"
                aria-invalid={Boolean(fieldErrors.email)}
              />
            </Field>
            <Field label="Telefone / WhatsApp" htmlFor="client-phone" error={fieldErrors.phone}>
              <input
                id="client-phone"
                value={form.phone}
                onChange={(event) => setForm({ ...form, phone: formatPhoneInput(event.target.value) })}
                className="field-input"
                placeholder="(11) 99999-9999"
                inputMode="tel"
                autoComplete="off"
                aria-invalid={Boolean(fieldErrors.phone)}
              />
            </Field>
          </div>
          <Field label="Observações internas" htmlFor="client-notes" error={fieldErrors.notes} hint="Visível apenas no painel administrativo. Prefira registrar apenas o necessário (LGPD).">
            <textarea
              id="client-notes"
              value={form.notes}
              onChange={(event) => setForm({ ...form, notes: event.target.value })}
              className="field-input min-h-[96px]"
              placeholder="Ex.: prefere máquina 2 nas laterais, alérgico a produtos com álcool…"
              maxLength={2000}
            />
          </Field>
          <FormError message={formError} />
        </div>
      </Modal>

      {/* Detail modal */}
      <Modal
        open={detailOpen}
        onClose={() => setDetailOpen(false)}
        title={detail?.name ?? 'Histórico do cliente'}
        description={detail ? [detail.email, detail.phone ? formatPhone(detail.phone) : null].filter(Boolean).join(' · ') || 'Sem contato cadastrado' : 'Carregando dados do cliente…'}
        size="lg"
        footer={
          detail ? (
            <>
              <Button type="button" variant="ghost" onClick={() => setDetailOpen(false)}>Fechar</Button>
              <Button type="button" variant="outline-dark" onClick={() => openEdit(detail)}>
                <Pencil className="h-3.5 w-3.5" />
                Editar
              </Button>
            </>
          ) : undefined
        }
      >
        {detailLoading ? (
          <TableSkeleton rows={5} className="p-0" />
        ) : detailError ? (
          <p className="py-8 text-center text-[13px] font-medium text-ink/60">{detailError}</p>
        ) : detail ? (
          <div className="space-y-5">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-xl border border-ink/[0.08] bg-bone/40 px-3.5 py-3">
                <p className="flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-[0.12em] text-ink/40"><CalendarClock className="h-3.5 w-3.5" />Agendamentos</p>
                <p className="mt-1.5 text-[18px] font-semibold text-ink">{detail.appointmentsCount}</p>
              </div>
              <div className="rounded-xl border border-ink/[0.08] bg-bone/40 px-3.5 py-3">
                <p className="text-[10.5px] font-bold uppercase tracking-[0.12em] text-ink/40">Próximos</p>
                <p className="mt-1.5 text-[18px] font-semibold text-ink">{detail.upcomingCount}</p>
              </div>
              <div className="rounded-xl border border-ink/[0.08] bg-bone/40 px-3.5 py-3">
                <p className="flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-[0.12em] text-ink/40"><Wallet className="h-3.5 w-3.5" />Total gasto</p>
                <p className="mt-1.5 text-[18px] font-semibold text-ink">{formatBRL(detail.totalSpentCents)}</p>
              </div>
              <div className="rounded-xl border border-ink/[0.08] bg-bone/40 px-3.5 py-3">
                <p className="text-[10.5px] font-bold uppercase tracking-[0.12em] text-ink/40">Última visita</p>
                <p className="mt-1.5 text-[16px] font-semibold text-ink">{detail.lastVisitAt ? formatDateShort(detail.lastVisitAt, timezone) : '—'}</p>
              </div>
            </div>

            {detail.notes ? (
              <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3">
                <p className="text-[10.5px] font-bold uppercase tracking-[0.12em] text-amber-800/80">Observações internas</p>
                <p className="mt-1 whitespace-pre-line text-[13px] leading-relaxed text-amber-950/85">{detail.notes}</p>
              </div>
            ) : null}

            <div>
              <h3 className="mb-2 text-[13px] font-semibold text-ink">Histórico de atendimentos</h3>
              {detail.history.length === 0 ? (
                <div className="rounded-xl border border-dashed border-ink/12 px-4 py-8 text-center">
                  <UserRound className="mx-auto h-5 w-5 text-ink/30" />
                  <p className="mt-2 text-[13px] text-ink/50">Este cliente ainda não possui agendamentos.</p>
                </div>
              ) : (
                <ul className="max-h-[320px] divide-y divide-ink/[0.06] overflow-y-auto rounded-xl border border-ink/[0.08]">
                  {detail.history.map((item) => (
                    <li key={item.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-3">
                      <div className="w-[118px] shrink-0">
                        <p className="text-[12.5px] font-semibold text-ink">{formatDateShort(item.startsAt, timezone)}</p>
                        <p className="text-[11px] text-ink/45">{formatDateTime(item.startsAt, timezone).split(' ').pop()}</p>
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[12.5px] font-semibold text-ink">{item.serviceName}</p>
                        <p className="truncate text-[11.5px] text-ink/50">{item.barberName} · {formatBRL(item.priceCents)}</p>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <PaymentPill status={item.paymentStatus} />
                        <StatusBadge status={item.status} />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        ) : null}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleting)}
        title="Excluir cliente"
        description={
          <>
            Tem certeza que deseja excluir <strong className="font-semibold text-ink">{deleting?.name}</strong>? Clientes com agendamentos vinculados não podem ser excluídos para preservar o histórico. Se o cliente tiver acesso à conta, o login também será removido.
          </>
        }
        confirmLabel="Excluir cliente"
        loading={deleteLoading}
        error={deleteError}
        onConfirm={() => void handleDelete()}
        onClose={() => { if (!deleteLoading) { setDeleting(null); setDeleteError(null); } }}
      />
    </div>
  );
}
