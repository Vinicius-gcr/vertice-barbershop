import { MessageCircle } from 'lucide-react';
import { whatsappHref } from '@/lib/links';

export function WhatsAppButton({ phone }: { phone: string }) {
  const href = whatsappHref(phone, 'Oi! Vim pelo site e queria tirar uma dúvida.');
  if (!href) return null;
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Falar com a barbearia pelo WhatsApp"
      className="group fixed bottom-5 right-5 z-40 flex h-12 items-center gap-0 rounded-full border border-copper/40 bg-ink/95 pl-3.5 pr-3.5 text-paper shadow-[0_18px_45px_-15px_rgba(0,0,0,0.65)] backdrop-blur transition-all duration-300 hover:border-copper-soft hover:bg-carbon sm:bottom-7 sm:right-7 sm:pl-4"
    >
      <MessageCircle className="h-[19px] w-[19px] text-copper-soft" strokeWidth={1.8} />
      <span className="max-w-0 overflow-hidden whitespace-nowrap text-[12.5px] font-semibold opacity-0 transition-all duration-500 group-hover:ml-2.5 group-hover:max-w-[150px] group-hover:opacity-100 group-focus-visible:ml-2.5 group-focus-visible:max-w-[150px] group-focus-visible:opacity-100">
        Falar no WhatsApp
      </span>
    </a>
  );
}
