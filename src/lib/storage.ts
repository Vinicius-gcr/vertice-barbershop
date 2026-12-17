import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { ApiError } from './errors';

export type ImageKind = { ext: 'jpg' | 'png' | 'webp'; mime: 'image/jpeg' | 'image/png' | 'image/webp' };

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

export function detectImage(buffer: Buffer): ImageKind | null {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { ext: 'jpg', mime: 'image/jpeg' };
  }
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(PNG_SIG)) {
    return { ext: 'png', mime: 'image/png' };
  }
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { ext: 'webp', mime: 'image/webp' };
  }
  return null;
}

function supabaseConfig() {
  const url = process.env.SUPABASE_URL?.trim().replace(/\/+$/, '');
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  const bucket = process.env.SUPABASE_STORAGE_BUCKET?.trim();
  if (url && key && bucket) return { url, key, bucket };
  return null;
}

/**
 * Salva uma imagem no Supabase Storage (quando configurado) ou em public/uploads (fallback local).
 * A chave de serviço do Supabase só é lida no servidor.
 */
export async function storeImage(buffer: Buffer, kind: ImageKind, folder: string) {
  const safeFolder = folder.toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 24) || 'geral';
  const filename = `${randomUUID()}.${kind.ext}`;
  const relativePath = `${safeFolder}/${filename}`;
  const sb = supabaseConfig();

  if (sb) {
    const objectPath = `${safeFolder}/${new Date().getFullYear()}/${filename}`;
    const response = await fetch(`${sb.url}/storage/v1/object/${sb.bucket}/${objectPath}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${sb.key}`,
        apikey: sb.key,
        'Content-Type': kind.mime,
        'x-upsert': 'false',
        'cache-control': 'public, max-age=31536000, immutable',
      },
      body: new Uint8Array(buffer),
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      console.error('[storage] Supabase upload falhou:', response.status, detail.slice(0, 300));
      throw new ApiError(502, 'STORAGE_ERROR', 'Não foi possível enviar a imagem para o armazenamento configurado.');
    }
    return {
      url: `${sb.url}/storage/v1/object/public/${sb.bucket}/${objectPath}`,
      provider: 'supabase' as const,
      path: objectPath,
    };
  }

  const dir = path.join(process.cwd(), 'public', 'uploads', safeFolder);
  try {
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, filename), buffer);
  } catch (error) {
    const code = (error as { code?: string }).code;
    // Hosts serverless com /var/task somente leitura devolvem EROFS ou ENOENT mesmo com mkdir recursivo.
    if (code === 'EROFS' || code === 'EACCES' || code === 'EPERM' || code === 'ENOENT') {
      throw new ApiError(
        501,
        'STORAGE_UNAVAILABLE',
        'Este ambiente não tem disco gravável. Configure SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY e SUPABASE_STORAGE_BUCKET para liberar o upload de imagens.',
      );
    }
    throw error;
  }
  return { url: `/uploads/${relativePath}`, provider: 'local' as const, path: relativePath };
}
