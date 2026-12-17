export class ApiError extends Error {
  status: number;
  code: string;
  details?: Record<string, unknown>;
  headers?: Record<string, string>;

  constructor(status: number, code: string, message: string, details?: Record<string, unknown>, headers?: Record<string, string>) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
    this.headers = headers;
  }
}

export function badRequest(message: string, details?: Record<string, unknown>) {
  return new ApiError(400, 'BAD_REQUEST', message, details);
}

export function unauthorized(message = 'Faça login para continuar.') {
  return new ApiError(401, 'UNAUTHORIZED', message);
}

export function forbidden(message = 'Você não tem permissão para acessar este recurso.') {
  return new ApiError(403, 'FORBIDDEN', message);
}

export function notFound(message = 'Registro não encontrado.') {
  return new ApiError(404, 'NOT_FOUND', message);
}

export function conflict(code: string, message: string, details?: Record<string, unknown>) {
  return new ApiError(409, code, message, details);
}

export function unprocessable(message: string, details?: Record<string, unknown>) {
  return new ApiError(422, 'VALIDATION_ERROR', message, details);
}
