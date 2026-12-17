/**
 * Envio de e-mail transacional via Resend (API HTTP).
 * Sem RESEND_API_KEY + MAIL_FROM configurados, o link é apenas registrado no log do servidor
 * (nunca devolvido pela API, para não permitir sequestro de conta).
 */
export function mailerConfigured() {
  return Boolean(process.env.RESEND_API_KEY?.trim() && process.env.MAIL_FROM?.trim());
}

export async function sendPasswordResetEmail(input: { to: string; name: string; url: string; businessName: string }) {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const from = process.env.MAIL_FROM?.trim();
  if (!apiKey || !from) {
    // O token dá acesso à conta por 30 minutos: em produção o log nunca recebe o link nem o e-mail.
    if (process.env.NODE_ENV === 'production') {
      console.warn('[mailer] provedor de e-mail não configurado. Link de redefinição gerado e não enviado.');
    } else {
      console.warn(`[mailer] provedor de e-mail não configurado. Link de redefinição para ${input.to}: ${input.url}`);
    }
    return 'not_configured' as const;
  }
  const html = `
    <div style="font-family:Arial,sans-serif;max-width:520px;margin:0 auto;color:#18181b">
      <h2 style="font-size:20px">Redefinição de senha</h2>
      <p>Olá, ${escapeHtml(input.name)}.</p>
      <p>Recebemos um pedido para redefinir a senha da sua conta em ${escapeHtml(input.businessName)}. O link expira em 30 minutos e só pode ser usado uma vez.</p>
      <p style="margin:28px 0">
        <a href="${escapeHtml(input.url)}" style="background:#c47a4a;color:#09090a;padding:12px 22px;border-radius:999px;text-decoration:none;font-weight:bold">Criar nova senha</a>
      </p>
      <p style="font-size:12px;color:#666">Se você não solicitou esta alteração, ignore este e-mail. Sua senha atual continua válida.</p>
    </div>`;
  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from,
        to: [input.to],
        subject: `Redefinição de senha — ${input.businessName}`,
        html,
      }),
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      console.error('[mailer] falha ao enviar e-mail:', response.status, detail.slice(0, 300));
      return 'failed' as const;
    }
    return 'sent' as const;
  } catch (error) {
    console.error('[mailer] erro de rede ao enviar e-mail:', error);
    return 'failed' as const;
  }
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char] ?? char));
}
