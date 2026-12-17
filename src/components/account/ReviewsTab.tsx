'use client';

import { useState } from 'react';
import { Flag, Loader2, MessageSquareQuote, ShieldAlert, Star } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { ApiClientError, apiFetch } from '@/lib/client-api';
import { formatDateShort, formatTime } from '@/lib/format';
import type { MyReview, ReviewableAppointment } from '@/types/expansion';
import { Stars, StarsInput } from './parts';

type ReviewsPayload = { reviews: MyReview[]; reviewable: ReviewableAppointment[] };

type Props = {
  reviews: MyReview[];
  reviewable: ReviewableAppointment[];
  timezone: string;
  onData: (data: ReviewsPayload) => void;
};

export function ReviewsTab({ reviews, reviewable, timezone, onData }: Props) {
  const [target, setTarget] = useState<ReviewableAppointment | null>(null);
  const [rating, setRating] = useState(0);
  const [barberRating, setBarberRating] = useState(0);
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [reportTarget, setReportTarget] = useState<MyReview | null>(null);
  const [reportReason, setReportReason] = useState('');
  const [reportDetails, setReportDetails] = useState('');
  const [reportLoading, setReportLoading] = useState(false);
  const [reportError, setReportError] = useState<string | null>(null);
  const [reportedIds, setReportedIds] = useState<Record<string, boolean>>({});

  function openReview(appointment: ReviewableAppointment) {
    setTarget(appointment);
    setRating(0);
    setBarberRating(0);
    setComment('');
    setFormError(null);
  }

  async function handleSubmitReview() {
    if (!target || submitting) return;
    if (rating < 1 || rating > 5) {
      setFormError('Escolha de 1 a 5 estrelas para o atendimento.');
      return;
    }
    if (barberRating < 1 || barberRating > 5) {
      setFormError('Avalie também o profissional de 1 a 5 estrelas.');
      return;
    }
    const trimmed = comment.trim();
    if (trimmed.length > 0 && trimmed.length < 3) {
      setFormError('O comentário deve ter ao menos 3 caracteres ou ficar em branco.');
      return;
    }
    setSubmitting(true);
    setFormError(null);
    try {
      const result = await apiFetch<ReviewsPayload>('/api/account/reviews', {
        method: 'POST',
        body: { appointmentId: target.id, rating, barberRating, comment: trimmed || null },
      });
      onData({ reviews: result.reviews, reviewable: result.reviewable });
      toast.success('Avaliação enviada. Valeu pelo retorno!');
      setTarget(null);
    } catch (err) {
      setFormError(err instanceof ApiClientError ? err.message : 'Não foi possível enviar sua avaliação agora. Tente novamente.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleReport() {
    if (!reportTarget || reportLoading) return;
    if (reportReason.trim().length < 3) {
      setReportError('Descreva o motivo da denúncia (mínimo 3 caracteres).');
      return;
    }
    setReportLoading(true);
    setReportError(null);
    try {
      await apiFetch('/api/account/reviews/report', {
        method: 'POST',
        body: { reviewId: reportTarget.id, reason: reportReason.trim(), details: reportDetails.trim() || null },
      });
      setReportedIds((map) => ({ ...map, [reportTarget.id]: true }));
      toast.success('Denúncia enviada para moderação.');
      setReportTarget(null);
      setReportReason('');
      setReportDetails('');
    } catch (err) {
      setReportError(err instanceof ApiClientError ? err.message : 'Não foi possível enviar a denúncia agora. Tente novamente.');
    } finally {
      setReportLoading(false);
    }
  }

  return (
    <div className="space-y-10">
      <section>
        <div className="flex items-end justify-between gap-4">
          <div>
            <span className="kicker text-copper-deep">Sua opinião</span>
            <h2 className="mt-1.5 text-[24px] font-semibold tracking-[-0.035em] text-ink">Avalie seus atendimentos</h2>
          </div>
          <span className="text-[12px] text-ink/40">{reviewable.length} pendente{reviewable.length === 1 ? '' : 's'}</span>
        </div>
        {reviewable.length === 0 ? (
          <p className="mt-5 rounded-2xl border border-dashed border-ink/15 px-6 py-8 text-center text-[13px] text-ink/50">
            Você já avaliou todos os atendimentos concluídos. Valeu pelos comentários!
          </p>
        ) : (
          <div className="mt-5 space-y-3">
            {reviewable.map((appointment) => (
              <article key={appointment.id} className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-2xl border border-ink/10 bg-white/60 px-5 py-4">
                <div className="min-w-0 flex-1">
                  <p className="text-[14px] font-semibold text-ink">{appointment.serviceName}</p>
                  <p className="mt-0.5 text-[12px] text-ink/50">
                    {formatDateShort(appointment.startsAt, timezone)} às {formatTime(appointment.startsAt, timezone)} · {appointment.barberName} · #{appointment.code}
                  </p>
                </div>
                <Button type="button" variant="dark" size="sm" onClick={() => openReview(appointment)}>
                  <Star className="h-3.5 w-3.5" /> Avaliar
                </Button>
              </article>
            ))}
          </div>
        )}
      </section>

      <section>
        <div className="flex items-end justify-between gap-4">
          <div>
            <span className="kicker text-ink/40">Histórico</span>
            <h2 className="mt-1.5 flex items-center gap-2 text-[24px] font-semibold tracking-[-0.035em] text-ink">
              <MessageSquareQuote className="h-5 w-5 text-ink/40" /> Minhas avaliações
            </h2>
          </div>
          <span className="text-[12px] text-ink/40">{reviews.length} avaliaç{reviews.length === 1 ? 'ão' : 'ões'}</span>
        </div>
        {reviews.length === 0 ? (
          <p className="mt-5 rounded-2xl border border-dashed border-ink/15 px-6 py-10 text-center text-[13px] text-ink/50">
            Você ainda não enviou avaliações. Após um atendimento concluído, você poderá avaliar por aqui.
          </p>
        ) : (
          <div className="mt-5 space-y-3.5">
            {reviews.map((review) => (
              <article key={review.id} className="rounded-[24px] border border-ink/10 bg-white/60 p-5 sm:p-6">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-[15px] font-semibold text-ink">{review.serviceName}</p>
                    <p className="mt-0.5 text-[12px] text-ink/50">
                      {formatDateShort(review.appointmentStartsAt, timezone)} · {review.barberName} · #{review.appointmentCode}
                    </p>
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    <Stars value={review.rating} />
                    <span className="text-[11px] text-ink/45">Profissional: {review.barberRating}/5</span>
                  </div>
                </div>

                {review.comment ? (
                  <p className="mt-3.5 rounded-xl bg-bone px-4 py-3 text-[13px] leading-relaxed text-ink/70">{review.comment}</p>
                ) : (
                  <p className="mt-3.5 text-[12px] italic text-ink/35">Avaliação sem comentário.</p>
                )}

                {!review.visible ? (
                  <div className="mt-3.5 flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-[12px] leading-relaxed text-amber-900">
                    <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <p>
                      Seu comentário está oculto da página pública após moderação{review.hiddenReason ? `: ${review.hiddenReason}` : '.'} Suas notas continuam contabilizadas.
                    </p>
                  </div>
                ) : null}

                {review.reply ? (
                  <div className="mt-3.5 rounded-xl border-l-2 border-copper bg-copper/[0.07] px-4 py-3">
                    <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-copper-deep">Resposta da barbearia</p>
                    <p className="mt-1 text-[13px] leading-relaxed text-ink/75">{review.reply}</p>
                    {review.repliedAt ? <p className="mt-1 text-[11px] text-ink/40">{formatDateShort(review.repliedAt, timezone)}</p> : null}
                  </div>
                ) : null}

                {review.visible ? (
                  <div className="mt-4 flex items-center justify-between gap-3 border-t border-ink/8 pt-3.5">
                    <span className="text-[11.5px] text-ink/40">Publicada em {formatDateShort(review.createdAt, timezone)}</span>
                    {reportedIds[review.id] ? (
                      <span className="text-[11.5px] font-medium text-ink/45">Denúncia enviada</span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setReportTarget(review);
                          setReportReason('');
                          setReportDetails('');
                          setReportError(null);
                        }}
                        className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11.5px] font-semibold text-ink/45 transition-colors hover:bg-red-50 hover:text-red-700"
                      >
                        <Flag className="h-3.5 w-3.5" /> Denunciar comentário
                      </button>
                    )}
                  </div>
                ) : null}
              </article>
            ))}
          </div>
        )}
      </section>

      <Modal
        open={Boolean(target)}
        onClose={() => { if (!submitting) setTarget(null); }}
        title="Avaliar atendimento"
        description={target ? `${target.serviceName} com ${target.barberName} em ${formatDateShort(target.startsAt, timezone)}` : ''}
        size="md"
        footer={
          <>
            <Button type="button" variant="ghost" onClick={() => setTarget(null)} disabled={submitting}>Cancelar</Button>
            <Button type="button" onClick={() => void handleSubmitReview()} disabled={submitting}>
              {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Star className="h-4 w-4" />}
              {submitting ? 'Enviando…' : 'Enviar avaliação'}
            </Button>
          </>
        }
      >
        <div className="space-y-5">
          <div>
            <p className="field-label">Que nota você dá para o atendimento?</p>
            <div className="mt-1.5 flex items-center gap-3">
              <StarsInput value={rating} onChange={setRating} label="Avaliação geral do atendimento" size="lg" />
              <span className="text-[12.5px] font-medium text-ink/50">{rating > 0 ? `${rating}/5` : 'Toque nas estrelas'}</span>
            </div>
          </div>
          <div>
            <p className="field-label">Como foi o atendimento do profissional?</p>
            <div className="mt-1.5 flex items-center gap-3">
              <StarsInput value={barberRating} onChange={setBarberRating} label="Avaliação do profissional" size="lg" />
              <span className="text-[12.5px] font-medium text-ink/50">{barberRating > 0 ? `${barberRating}/5` : 'Toque nas estrelas'}</span>
            </div>
          </div>
          <div>
            <label htmlFor="review-comment" className="field-label">Comentário (opcional)</label>
            <textarea
              id="review-comment"
              value={comment}
              onChange={(event) => setComment(event.target.value)}
              className="field-input mt-1.5 min-h-[110px]"
              placeholder="Conte como foi o atendimento, o ambiente, o resultado do corte…"
              maxLength={800}
            />
            <p className="mt-1 text-[11.5px] text-ink/40">{comment.trim().length}/800 caracteres. Comentários passam por moderação e podem ser exibidos na página inicial sem seus dados pessoais.</p>
          </div>
          {formError ? (
            <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-[12.5px] font-medium text-red-700">{formError}</p>
          ) : null}
          <p className="text-[11.5px] leading-relaxed text-ink/40">
            Cada atendimento pode ser avaliado uma única vez e, após o envio, as notas e o comentário não podem ser alterados.
          </p>
        </div>
      </Modal>

      <Modal
        open={Boolean(reportTarget)}
        onClose={() => { if (!reportLoading) setReportTarget(null); }}
        title="Denunciar comentário"
        description="Nossa equipe vai analisar o conteúdo e poderá ocultá-lo da página pública. As notas não são alteradas."
        size="sm"
        footer={
          <>
            <Button type="button" variant="ghost" onClick={() => setReportTarget(null)} disabled={reportLoading}>Cancelar</Button>
            <Button type="button" variant="danger" onClick={() => void handleReport()} disabled={reportLoading}>
              {reportLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Flag className="h-4 w-4" />}
              {reportLoading ? 'Enviando…' : 'Enviar denúncia'}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div>
            <label htmlFor="report-reason" className="field-label">Motivo</label>
            <input
              id="report-reason"
              value={reportReason}
              onChange={(event) => setReportReason(event.target.value)}
              className="field-input mt-1.5"
              placeholder="Ex.: linguagem ofensiva, informação falsa…"
              maxLength={300}
            />
          </div>
          <div>
            <label htmlFor="report-details" className="field-label">Detalhes (opcional)</label>
            <textarea
              id="report-details"
              value={reportDetails}
              onChange={(event) => setReportDetails(event.target.value)}
              className="field-input mt-1.5 min-h-[80px]"
              maxLength={600}
            />
          </div>
          {reportError ? (
            <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-[12.5px] font-medium text-red-700">{reportError}</p>
          ) : null}
        </div>
      </Modal>
    </div>
  );
}
