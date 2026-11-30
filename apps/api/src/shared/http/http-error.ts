/**
 * A route-level guard's refusal — a missing role, session, or bearer token.
 * Expected domain failures are Result values instead and never take this path.
 */
export class HttpError extends Error {
  readonly statusCode: number

  constructor(statusCode: number, message: string) {
    super(message)
    this.name = 'HttpError'
    this.statusCode = statusCode
  }
}

export function httpError(statusCode: number, message: string): never {
  throw new HttpError(statusCode, message)
}
