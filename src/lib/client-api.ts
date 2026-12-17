export class ApiClientError extends Error {
  code: string;
  status: number;
  fieldErrors: Record<string, string>;
  details: Record<string, unknown>;

  constructor(message: string, code: string, status: number, details?: Record<string, unknown>) {
    super(message);
    this.name = 'ApiClientError';
    this.code = code;
    this.status = status;
    this.details = details ?? {};
    this.fieldErrors = (this.details.fieldErrors as Record<string, string>) ?? {};
  }
}

type FetchOptions = Omit<RequestInit, 'body'> & { body?: unknown };

export async function apiFetch<T>(url: string, options: FetchOptions = {}): Promise<T> {
  const { body, headers, ...rest } = options;
  const isForm = typeof FormData !== 'undefined' && body instanceof FormData;
  let response: Response;
  try {
    response = await fetch(url, {
      ...rest,
      credentials: 'same-origin',
      cache: 'no-store',
      headers: {
        'X-Requested-With': 'vertice-web',
        ...(body !== undefined && !isForm ? { 'Content-Type': 'application/json' } : {}),
        ...(headers ?? {}),
      },
      body: body === undefined ? undefined : isForm ? (body as FormData) : JSON.stringify(body),
    });
  } catch {
    throw new ApiClientError('Não foi possível conectar ao servidor. Verifique sua internet e tente novamente.', 'NETWORK_ERROR', 0);
  }

  let payload: { data?: T; error?: { code?: string; message?: string; details?: Record<string, unknown> } } = {};
  try {
    payload = await response.json();
  } catch {
    payload = {};
  }

  if (!response.ok) {
    const error = payload.error;
    throw new ApiClientError(
      error?.message || 'Não foi possível concluir a operação. Tente novamente.',
      error?.code || 'REQUEST_FAILED',
      response.status,
      error?.details,
    );
  }
  return payload.data as T;
}
