/**
 * Thrown when an authentication or authorization business rule is violated.
 * Mirrors com.uvic.siip.exception.AuthException.
 */
export class AuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AuthError';
  }
}
