export const ACCESS_TOKEN_COOKIE = 'access_token';
export const REFRESH_TOKEN_COOKIE = 'refresh_token';

export const EMAIL_VERIFICATION_TOKEN_TTL_MS = 24 * 60 * 60 * 1000; // 24h
export const PASSWORD_RESET_TOKEN_TTL_MS = 60 * 60 * 1000; // 1h

export const BCRYPT_SALT_ROUNDS = 12;

export interface JwtPayload {
  sub: string;
  email: string;
  role: string;
  teamId: string | null;
  emailVerified: boolean;
}
