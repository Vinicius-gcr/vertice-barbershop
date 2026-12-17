'use client';

import { useRef, useState } from 'react';
import { ImagePlus, Loader2, Trash2, UploadCloud } from 'lucide-react';
import { toast } from 'sonner';
import { ApiClientError, apiFetch } from '@/lib/client-api';
import { cn } from '@/lib/utils';

type ImageUploadFieldProps = {
  value: string;
  onChange: (url: string) => void;
  folder: 'services' | 'barbers' | 'gallery' | 'brand';
  aspect?: 'square' | 'video' | 'wide';
  hint?: string;
  disabled?: boolean;
};

const ASPECT_CLASS = {
  square: 'aspect-square max-w-[150px]',
  video: 'aspect-video max-w-[260px]',
  wide: 'aspect-[21/9] max-w-full',
};

const MAX_DIMENSION = 1600;

async function optimizeImage(file: File): Promise<File> {
  if (typeof document === 'undefined' || typeof createImageBitmap !== 'function') return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_DIMENSION / Math.max(bitmap.width, bitmap.height));
    if (scale === 1 && file.size <= 700 * 1024) {
      bitmap.close?.();
      return file;
    }
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      bitmap.close?.();
      return file;
    }
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(bitmap, 0, 0, width, height);
    bitmap.close?.();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], `${file.name.replace(/\.[^.]+$/, '') || 'imagem'}.jpg`, { type: 'image/jpeg' });
  } catch {
    return file;
  }
}

export function ImageUploadField({ value, onChange, folder, aspect = 'video', hint, disabled = false }: ImageUploadFieldProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleFile(file: File | undefined) {
    if (!file || disabled) return;
    setError(null);
    if (file.size > 5 * 1024 * 1024) {
      setError('A imagem deve ter no máximo 5 MB.');
      return;
    }
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setError('Formato inválido. Envie uma imagem JPG, PNG ou WebP.');
      return;
    }
    setUploading(true);
    try {
      const optimized = await optimizeImage(file);
      const form = new FormData();
      form.append('file', optimized);
      form.append('folder', folder);
      const result = await apiFetch<{ url: string }>('/api/uploads', { method: 'POST', body: form });
      onChange(result.url);
      toast.success('Imagem enviada.');
    } catch (err) {
      const message = err instanceof ApiClientError ? err.message : 'Não foi possível enviar a imagem.';
      setError(message);
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  }

  return (
    <div>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
        <div className={cn('relative w-full shrink-0 overflow-hidden rounded-xl border border-dashed border-ink/15 bg-bone/50', ASPECT_CLASS[aspect])}>
          {value ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={value} alt="Pré-visualização da imagem" className="h-full w-full object-cover" />
          ) : (
            <div className="flex h-full min-h-[96px] w-full flex-col items-center justify-center gap-1.5 px-3 text-center text-ink/35">
              <ImagePlus className="h-5 w-5" strokeWidth={1.7} />
              <span className="text-[11.5px] font-medium">Sem imagem</span>
            </div>
          )}
          {uploading ? (
            <div className="absolute inset-0 flex items-center justify-center bg-white/75">
              <Loader2 className="h-5 w-5 animate-spin text-copper" />
            </div>
          ) : null}
        </div>

        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              disabled={uploading || disabled}
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-ink/15 bg-white px-4 text-[12.5px] font-semibold text-ink transition-colors hover:border-ink/40 disabled:opacity-50"
            >
              {uploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <UploadCloud className="h-3.5 w-3.5" />}
              {value ? 'Trocar imagem' : 'Enviar imagem'}
            </button>
            {value && !disabled ? (
              <button
                type="button"
                onClick={() => onChange('')}
                disabled={uploading}
                className="inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-[12.5px] font-semibold text-red-700 transition-colors hover:bg-red-50 disabled:opacity-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Remover
              </button>
            ) : null}
            <input
              ref={inputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              disabled={disabled}
              onChange={(event) => void handleFile(event.target.files?.[0])}
            />
          </div>
          <input
            type="url"
            value={value}
            disabled={disabled}
            onChange={(event) => onChange(event.target.value)}
            placeholder="ou cole uma URL de imagem (https://...)"
            className="field-input h-9! text-[12.5px] disabled:opacity-60"
            aria-label="URL da imagem"
          />
          {error ? <p className="text-[12px] font-medium text-red-700">{error}</p> : null}
          <p className="text-[11.5px] leading-relaxed text-ink/45">
            {hint ?? 'JPG, PNG ou WebP até 5 MB. A imagem é armazenada no servidor e otimizada para exibição.'}
          </p>
        </div>
      </div>
    </div>
  );
}
