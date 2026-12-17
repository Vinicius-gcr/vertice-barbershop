'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  Eye, EyeOff, Flag, Loader2, MessageSquareReply, RefreshCw, Search, ShieldAlert, Star,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import {
  AdminPageHeader, EmptyState, FormError, Pagination, SectionCard, TableSkeleton, useDebounced,
} from '@/components/admin/AdminUI';
import { Stars } from '@/components/account/parts';
import { ApiClientError, apiFetch } from '@/lib/client-api';
import { formatDateLong } from '@/lib/format';
import type { AdminAppointmentReview } from '@/types/expansion';
import type { AdminListResponse } from '@/types/admin';

type Summary = { total: number; avgRating: number; avgBarberRating: number; hidden: number; reportedOpen: number; openReports: number };
type ListResponse = AdminListResponse<AdminAppointmentReview> & { summary: Summary };
type BarberOption = { id: string; name: string };

type DialogState =
  | { kind: 'hide'; review: AdminAppointmentReview }
  | { kind: 'reply'; review: AdminAppointmentReview }
  | { kind: 'report'; review: AdminAppointmentReview; reportId: string; status: 'dismissed' | 'upheld' };

const REPORT_STATUS_LABEL: Record<string, string> = {
  open: 'Aberta',
  dismissed: 'Improcedente',
  upheld: 'Procedente',
};

const REPORT_STATUS_STYLE: Record<string, string> = {
  open: 'border-amber-200 bg-amber-50 text-amber-800',
  dismissed: 'border-ink/15 bg-ink/[0.05] text-ink/55',
  upheld: 'border-red-200 bg-red-50 text-red-700',
};

export function AppointmentReviewsManager({ timezone }: { timezone: string }) {
  const [data, setData] = useState<ListResponse | null>(null);
  const [barbers, setBarbers] = useState<BarberOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [q, setQ] = useState('');
  const debouncedQ = useDebounced(q, 400);
  const [barberId, setBarberId] = useState('');
  const [rating, setRating] = useState('');
  const [visibility, setVisibility] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [reportedOnly, setReportedOnly] = useState(false);
  const [page, setPage] = useState(1);

  const [dialog, setDialog] = useState<DialogState | null>(null);
  const [reason, setReason] = useState('');
  const [replyText, setReplyText] = useState('');
  const [reportNote, setReportNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<{ items: BarberOption[] }>('/api/admin/barbers')
      .then((res) => setBarbers(res.items.map((b) => ({ id: b.id, name: b.name }))))
      .catch(() => setBarbers([]));
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (debouncedQ.trim()) params.set('q', debouncedQ.trim());
      if (barberId) params.set('barberId', barberId);
      if (rating) params.set('rating', rating);
      if (visibility) params.set('visibility', visibility);
      if (from) params.set('from', from);
      if (to) params.set('to', to);
      if (reportedOnly) params.set('reported', '1');
      params.set('page', String(page));
      const res = await apiFetch<ListResponse>(`/api/admin/appointment-reviews?${params.toString()}`);
      setData(res);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Não foi possível carregar as avaliações.');
    } finally {
      setLoading(false);
    }
  }, [barberId, debouncedQ, from, page, rating, reportedOnly, to, visibility]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    setPage(1);
  }, [debouncedQ, barberId, rating, visibility, from, to, reportedOnly]);

  function openDialog(next: DialogState) {
    setDialog(next);
    setDialogError(null);
    setReason('');
    setReplyText(next.kind === 'reply' ? next.review.reply ?? '' : '');
    setReportNote('');
  }

  async function submitAction(reviewId: string, body: Record<string, unknown>, successMessage: string) {
    setSaving(true);
    setDialogError(null);
    try {
      await apiFetch(`/api/admin/appointment-reviews/${reviewId}`, { method: 'PATCH', body });
      toast.success(successMessage);
      setDialog(null);
      await load();
    } catch (err) {
      setDialogError(err instanceof ApiClientError ? err.message : 'Não foi possível concluir a ação agora.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDialogConfirm() {
    if (!dialog || saving) return;
    if (dialog.kind === 'hide') {
      if (reason.trim().length < 3) { setDialogError('Informe o motivo da ocultação (mínimo 3 caracteres).'); return; }
      await submitAction(dialog.review.id, { action: 'hide', reason: reason.trim() }, 'Comentário ocultado do site. A nota original foi preservada.');
    } else if (dialog.kind === 'reply') {
      if (replyText.trim().length < 3) { setDialogError('Escreva uma resposta com pelo menos 3 caracteres.'); return; }
      await submitAction(dialog.review.id, { action: 'reply', reply: replyText.trim() }, 'Resposta publicada.');
    } else {
      await submitAction(
        dialog.review.id,
        { action: 'resolve_report', reportId: dialog.reportId, status: dialog.status, note: reportNote.trim() },
        dialog.status === 'upheld' ? 'Denúncia marcada como procedente.' : 'Denúncia marcada como improcedente.',
      );
    }
  }

  async function quickUnhide(review: AdminAppointmentReview) {
    setBusyId(review.id);
    try {
      await apiFetch(`/api/admin/appointment-reviews/${review.id}`, { method: 'PATCH', body: { action: 'unhide' } });
      toast.success('Comentário reexibido no site.');
      await load();
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Não foi possível reexibir o comentário.');
    } finally {
      setBusyId(null);
    }
  }

  const summary = data?.summary;
  const hasFilters = Boolean(debouncedQ.trim() || barberId || rating || visibility || from || to || reportedOnly);

  return (
    <>
      <AdminPageHeader
        kicker="Relacionamento"
        title="Avaliações"
        description="Acompanhe as avaliações dos atendimentos concluídos, modere comentários, responda aos clientes e trate denúncias. A moderação nunca altera as notas dadas pelos clientes."
        actions={(
          <Button variant="outline-dark" size="sm" onClick={() => void load()} disabled={loading}>
            {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
            Atualizar
          </Button>
        )}
      />

      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <div className="rounded-[14px] border border-ink/[0.07] bg-white p-5">
          <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-ink/45">Avaliações</p>
          <p className="mt-2.5 text-[28px] font-semibold leading-none tracking-[-0.04em] text-ink">{summary ? summary.total : '—'}</p>
          <p className="mt-2 text-[12px] text-ink/50">no filtro atual</p>
        </div>
        <div className="rounded-[14px] border border-ink/[0.07] bg-white p-5">
          <div className="flex items-start justify-between gap-3">
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-ink/45">Média geral</p>
            <Star className="h-4 w-4 fill-copper text-copper" />
          </div>
          <p className="mt-2.5 text-[28px] font-semibold leading-none tracking-[-0.04em] text-ink">{summary ? summary.avgRating.toFixed(2) : '—'}</p>
          <div className="mt-2">{summary && summary.total > 0 ? <Stars value={Math.round(summary.avgRating)} /> : <span className="text-[12px] text-ink/50">Sem avaliações</span>}</div>
        </div>
        <div className="rounded-[14px] border border-ink/[0.07] bg-white p-5">
          <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-ink/45">Média do profissional</p>
          <p className="mt-2.5 text-[28px] font-semibold leading-none tracking-[-0.04em] text-ink">{summary ? summary.avgBarberRating.toFixed(2) : '—'}</p>
          <p className="mt-2 text-[12px] text-ink/50">nota específica do atendimento</p>
        </div>
        <div className="rounded-[14px] border border-ink/[0.07] bg-white p-5">
          <div className="flex items-start justify-between gap-3">
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-ink/45">Ocultas</p>
            <EyeOff className="h-4 w-4 text-ink/40" />
          </div>
          <p className="mt-2.5 text-[28px] font-semibold leading-none tracking-[-0.04em] text-ink">{summary ? summary.hidden : '—'}</p>
          <p className="mt-2 text-[12px] text-ink/50">fora do site público</p>
        </div>
        <div className="rounded-[14px] border border-ink/[0.07] bg-graphite p-5 text-paper">
          <div className="flex items-start justify-between gap-3">
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-paper/55">Denúncias abertas</p>
            <Flag className="h-4 w-4 text-copper-soft" />
          </div>
          <p className="mt-2.5 text-[28px] font-semibold leading-none tracking-[-0.04em] text-paper">{summary ? summary.openReports : '—'}</p>
          <p className="mt-2 text-[12px] text-paper/50">em {summary?.reportedOpen ?? 0} avaliação(ões)</p>
        </div>
      </div>

      <SectionCard bodyClassName="p-0">
        <div className="grid gap-3 border-b border-ink/[0.07] p-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
          <div className="relative sm:col-span-2 lg:col-span-1 xl:col-span-2">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink/35" />
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Buscar cliente, código ou comentário…"
              className="field-input h-10! pl-10! text-[12.5px]"
              aria-label="Buscar avaliações"
            />
          </div>
          <select value={barberId} onChange={(e) => setBarberId(e.target.value)} className="field-input h-10! text-[12.5px]" aria-label="Filtrar por profissional">
            <option value="">Todos os profissionais</option>
            {barbers.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
          <select value={rating} onChange={(e) => setRating(e.target.value)} className="field-input h-10! text-[12.5px]" aria-label="Filtrar por nota">
            <option value="">Todas as notas</option>
            {[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n} estrela{n === 1 ? '' : 's'}</option>)}
          </select>
          <select value={visibility} onChange={(e) => setVisibility(e.target.value)} className="field-input h-10! text-[12.5px]" aria-label="Filtrar por visibilidade">
            <option value="">Visíveis e ocultas</option>
            <option value="visible">Somente visíveis</option>
            <option value="hidden">Somente ocultas</option>
          </select>
          <div className="flex items-center gap-2">
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="field-input h-10! min-w-0 text-[12px]" aria-label="Data inicial" />
            <span className="text-ink/30">–</span>
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="field-input h-10! min-w-0 text-[12px]" aria-label="Data final" />
          </div>
          <label className="flex cursor-pointer items-center gap-2 text-[12.5px] font-semibold text-ink/65 xl:col-span-1">
            <input type="checkbox" checked={reportedOnly} onChange={(e) => setReportedOnly(e.target.checked)} className="h-4 w-4 accent-[#111214]" />
            Só com denúncia aberta
          </label>
        </div>

        {loading && !data ? (
          <TableSkeleton rows={6} />
        ) : error ? (
          <EmptyState icon={ShieldAlert} title="Não foi possível carregar" description={error} action={<Button variant="outline-dark" size="sm" onClick={() => void load()}>Tentar novamente</Button>} />
        ) : !data || data.items.length === 0 ? (
          <EmptyState
            icon={Star}
            title="Nenhuma avaliação encontrada"
            description={hasFilters ? 'Ajuste os filtros para encontrar avaliações.' : 'As avaliações dos clientes aparecerão aqui após atendimentos concluídos.'}
          />
        ) : (
          <>
            <ul className="divide-y divide-ink/[0.06]">
              {data.items.map((review) => (
                <li key={review.id} className={`px-5 py-5 sm:px-6 ${!review.visible ? 'bg-bone/50' : ''}`}>
                  <div className="flex flex-col gap-4 lg:flex-row lg:justify-between">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                        <span className="text-[14px] font-semibold tracking-[-0.015em] text-ink">{review.clientName}</span>
                        {review.clientEmail ? <span className="text-[12px] text-ink/45">{review.clientEmail}</span> : null}
                        <span className="rounded-full bg-ink/[0.05] px-2.5 py-0.5 font-mono text-[10.5px] font-semibold text-ink/50">#{review.appointmentCode}</span>
                        {!review.visible ? (
                          <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[10.5px] font-bold text-amber-800"><EyeOff className="h-3 w-3" /> Oculta</span>
                        ) : null}
                        {review.openReports > 0 ? (
                          <span className="inline-flex items-center gap-1 rounded-full border border-red-200 bg-red-50 px-2.5 py-0.5 text-[10.5px] font-bold text-red-700"><Flag className="h-3 w-3" /> {review.openReports} denúncia(s) aberta(s)</span>
                        ) : null}
                        {review.isDemo ? <span className="rounded-full border border-ink/10 px-2 py-0.5 text-[9.5px] font-bold uppercase tracking-[0.14em] text-ink/35">Demo</span> : null}
                      </div>
                      <p className="mt-1 text-[12.5px] text-ink/55">
                        {review.serviceName} · com <strong className="font-semibold text-ink/75">{review.barberName}</strong> · avaliado em {formatDateLong(review.createdAt, timezone)}
                      </p>
                      <div className="mt-2.5 flex flex-wrap items-center gap-x-5 gap-y-1.5">
                        <span className="inline-flex items-center gap-2 text-[12.5px] text-ink/60"><Stars value={review.rating} /> <span className="font-semibold text-ink/75">Experiência {review.rating}/5</span></span>
                        <span className="inline-flex items-center gap-2 text-[12.5px] text-ink/60"><Stars value={review.barberRating} /> <span className="font-semibold text-ink/75">Profissional {review.barberRating}/5</span></span>
                      </div>
                      {review.comment ? (
                        <p className="mt-2.5 max-w-3xl rounded-2xl border border-ink/[0.07] bg-white px-4 py-3 text-[13.5px] leading-relaxed text-ink/75">“{review.comment}”</p>
                      ) : (
                        <p className="mt-2 text-[12.5px] italic text-ink/40">Sem comentário.</p>
                      )}
                      {!review.visible && review.hiddenReason ? (
                        <p className="mt-2 text-[12px] text-amber-800"><strong className="font-semibold">Motivo da ocultação:</strong> {review.hiddenReason}</p>
                      ) : null}
                      {review.reply ? (
                        <div className="mt-3 max-w-3xl border-l-2 border-copper pl-3.5">
                          <p className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-copper-deep">Resposta da barbearia{review.repliedAt ? ` · ${formatDateLong(review.repliedAt, timezone)}` : ''}</p>
                          <p className="mt-1 text-[13px] leading-relaxed text-ink/70">{review.reply}</p>
                        </div>
                      ) : null}

                      {review.reports.length > 0 ? (
                        <div className="mt-4 space-y-2">
                          <p className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-ink/40">Histórico de denúncias</p>
                          {review.reports.map((report) => (
                            <div key={report.id} className="rounded-2xl border border-ink/[0.08] bg-white px-4 py-3">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[10.5px] font-bold ${REPORT_STATUS_STYLE[report.status]}`}>{REPORT_STATUS_LABEL[report.status]}</span>
                                <span className="text-[12.5px] font-semibold text-ink/75">{report.reason}</span>
                                <span className="text-[11.5px] text-ink/40">por {report.reporterName ?? 'Cliente'} · {formatDateLong(report.createdAt, timezone)}</span>
                              </div>
                              {report.details ? <p className="mt-1.5 text-[12.5px] leading-relaxed text-ink/60">{report.details}</p> : null}
                              {report.resolutionNote ? <p className="mt-1.5 text-[12px] text-ink/55"><strong className="font-semibold text-ink/70">Parecer:</strong> {report.resolutionNote}</p> : null}
                              {report.status === 'open' ? (
                                <div className="mt-2.5 flex flex-wrap gap-2">
                                  <button
                                    type="button"
                                    onClick={() => openDialog({ kind: 'report', review, reportId: report.id, status: 'upheld' })}
                                    className="inline-flex h-8 items-center gap-1.5 rounded-full border border-red-200 bg-red-50 px-3 text-[11.5px] font-semibold text-red-700 transition-colors hover:bg-red-100"
                                  >
                                    <Flag className="h-3 w-3" /> Procedente
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => openDialog({ kind: 'report', review, reportId: report.id, status: 'dismissed' })}
                                    className="inline-flex h-8 items-center gap-1.5 rounded-full border border-ink/15 px-3 text-[11.5px] font-semibold text-ink/60 transition-colors hover:border-ink/35 hover:text-ink"
                                  >
                                    Improcedente
                                  </button>
                                </div>
                              ) : (
                                <p className="mt-1.5 text-[11.5px] text-ink/40">Resolvida{report.resolvedAt ? ` em ${formatDateLong(report.resolvedAt, timezone)}` : ''}.</p>
                              )}
                            </div>
                          ))}
                        </div>
                      ) : null}
                    </div>

                    <div className="flex shrink-0 flex-wrap items-start gap-2 lg:w-[190px] lg:flex-col">
                      <button
                        type="button"
                        onClick={() => openDialog({ kind: 'reply', review })}
                        className="inline-flex h-9 items-center gap-1.5 rounded-full bg-ink px-4 text-[12px] font-semibold text-paper transition-colors hover:bg-carbon"
                      >
                        <MessageSquareReply className="h-3.5 w-3.5" /> {review.reply ? 'Editar resposta' : 'Responder'}
                      </button>
                      {review.visible ? (
                        <button
                          type="button"
                          onClick={() => openDialog({ kind: 'hide', review })}
                          className="inline-flex h-9 items-center gap-1.5 rounded-full border border-ink/15 px-4 text-[12px] font-semibold text-ink/65 transition-colors hover:border-amber-300 hover:bg-amber-50 hover:text-amber-800"
                        >
                          <EyeOff className="h-3.5 w-3.5" /> Ocultar comentário
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={busyId === review.id}
                          onClick={() => void quickUnhide(review)}
                          className="inline-flex h-9 items-center gap-1.5 rounded-full border border-ink/15 px-4 text-[12px] font-semibold text-ink/65 transition-colors hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-800 disabled:opacity-50"
                        >
                          {busyId === review.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Eye className="h-3.5 w-3.5" />} Reexibir
                        </button>
                      )}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
            <Pagination page={data.pagination.page} totalPages={data.pagination.totalPages} total={data.pagination.total} onChange={setPage} />
          </>
        )}
      </SectionCard>

      <Modal
        open={Boolean(dialog)}
        onClose={() => { if (!saving) setDialog(null); }}
        title={dialog?.kind === 'hide' ? 'Ocultar comentário' : dialog?.kind === 'reply' ? (dialog.review.reply ? 'Editar resposta' : 'Responder avaliação') : dialog?.status === 'upheld' ? 'Denúncia procedente' : 'Denúncia improcedente'}
        description={dialog ? `${dialog.review.clientName} · ${dialog.review.serviceName} · ${formatDateLong(dialog.review.createdAt, timezone)}` : undefined}
        size="md"
        footer={(
          <>
            <Button variant="ghost" onClick={() => setDialog(null)} disabled={saving}>Voltar</Button>
            <Button variant={dialog?.kind === 'hide' || (dialog?.kind === 'report' && dialog.status === 'upheld') ? 'danger' : 'dark'} onClick={() => void handleDialogConfirm()} disabled={saving}>
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {dialog?.kind === 'hide' ? 'Ocultar do site' : dialog?.kind === 'reply' ? 'Publicar resposta' : 'Confirmar parecer'}
            </Button>
          </>
        )}
      >
        {dialog ? (
          <div className="space-y-4">
            {dialog.kind === 'hide' ? (
              <>
                <p className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-[12.5px] leading-relaxed text-amber-900">
                  O comentário deixará de aparecer no site e na área do cliente, mas continuará visível aqui e no histórico. As notas continuam intactas e contam para as médias.
                </p>
                <div>
                  <label htmlFor="hide-reason" className="field-label">Motivo da ocultação</label>
                  <textarea
                    id="hide-reason"
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    maxLength={300}
                    rows={3}
                    placeholder="Ex.: comentário com dados pessoais ou linguagem ofensiva"
                    className="field-input resize-none"
                  />
                </div>
              </>
            ) : null}
            {dialog.kind === 'reply' ? (
              <>
                <div className="rounded-xl border border-ink/[0.08] bg-bone/50 px-4 py-3 text-[12.5px] leading-relaxed text-ink/65">
                  <div className="flex items-center gap-2"><Stars value={dialog.review.rating} /> <span className="font-semibold text-ink/70">{dialog.review.clientName}</span></div>
                  {dialog.review.comment ? <p className="mt-1.5">“{dialog.review.comment}”</p> : <p className="mt-1.5 italic text-ink/40">Sem comentário.</p>}
                </div>
                <div>
                  <label htmlFor="reply-text" className="field-label">Sua resposta pública</label>
                  <textarea
                    id="reply-text"
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    maxLength={1000}
                    rows={4}
                    placeholder="Agradeça o retorno ou explique como a barbearia está tratando o ponto citado."
                    className="field-input resize-none"
                  />
                  <p className="mt-1 text-right text-[11px] text-ink/40">{replyText.length}/1000</p>
                </div>
              </>
            ) : null}
            {dialog.kind === 'report' ? (
              <>
                <p className="rounded-xl border border-ink/[0.08] bg-bone/50 px-3.5 py-2.5 text-[12.5px] leading-relaxed text-ink/65">
                  {dialog.status === 'upheld'
                    ? 'A denúncia será marcada como procedente. Lembre-se de ocultar o comentário separadamente, se for o caso.'
                    : 'A denúncia será marcada como improcedente e a avaliação permanece como está.'}
                </p>
                <div>
                  <label htmlFor="report-note" className="field-label">Parecer (opcional)</label>
                  <textarea
                    id="report-note"
                    value={reportNote}
                    onChange={(e) => setReportNote(e.target.value)}
                    maxLength={300}
                    rows={3}
                    placeholder="Registre o que foi verificado para manter o histórico da moderação."
                    className="field-input resize-none"
                  />
                </div>
              </>
            ) : null}
            <FormError message={dialogError} />
          </div>
        ) : null}
      </Modal>
    </>
  );
}
