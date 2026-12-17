import { route, created } from '@/lib/api';
import { requireAuth } from '@/lib/auth';
import { withContext } from '@/lib/db';
import { enforceRateLimit } from '@/lib/rate-limit';
import { ApiError, badRequest, unprocessable } from '@/lib/errors';
import { detectImage, storeImage } from '@/lib/storage';
import { requireBarberSelf } from '@/lib/barber-data';

const MAX_BYTES = 5 * 1024 * 1024;

export const POST = route(async (req) => {
  const auth = await requireAuth(['admin', 'barber']);
  await enforceRateLimit(`upload:user:${auth.user.id}`, 60, 3600);

  if (auth.role === 'barber') {
    await withContext(auth, async (client) => {
      const barber = await requireBarberSelf(client, auth);
      const p = barber.permissions;
      if (!p.addPhotos && !p.editPublicProfile && !p.manageGallery) {
        throw new ApiError(
          403,
          'PERMISSION_DENIED',
          'Você não tem permissão para enviar fotografias. Solicite ao administrador a liberação de "Adicionar fotografias".',
        );
      }
    });
  }

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    throw badRequest('Envie a imagem como formulário multipart.');
  }
  const file = form.get('file');
  if (!(file instanceof File)) throw badRequest('Selecione uma imagem para enviar.');
  if (file.size === 0) throw badRequest('O arquivo enviado está vazio.');
  if (file.size > MAX_BYTES) throw unprocessable('A imagem deve ter no máximo 5 MB.');

  const buffer = Buffer.from(await file.arrayBuffer());
  const kind = detectImage(buffer);
  if (!kind) throw unprocessable('Formato não suportado. Envie uma imagem JPG, PNG ou WebP.');

  const folderParam = form.get('folder');
  const requestedFolder = typeof folderParam === 'string' ? folderParam : 'geral';
  // Barbeiros só podem enviar imagens para a pasta de perfis profissionais.
  const folder = auth.role === 'barber' ? 'barbeiros' : requestedFolder;
  const stored = await storeImage(buffer, kind, folder);

  return created({
    url: stored.url,
    provider: stored.provider,
    mime: kind.mime,
    size: buffer.length,
  });
});
