export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code = 'error',
  ) {
    super(message);
    this.name = 'HttpError';
  }
}

export function badRequest(message: string, code = 'bad_request'): HttpError {
  return new HttpError(400, message, code);
}

export function notFound(message = '资源不存在'): HttpError {
  return new HttpError(404, message, 'not_found');
}

export function conflict(message: string, code = 'conflict'): HttpError {
  return new HttpError(409, message, code);
}

export function unauthorized(message = 'unauthorized'): HttpError {
  return new HttpError(401, message, 'unauthorized');
}

export function tooMany(message: string): HttpError {
  return new HttpError(429, message, 'too_many_requests');
}

export function unprocessable(message: string): HttpError {
  return new HttpError(422, message, 'validation_failed');
}
