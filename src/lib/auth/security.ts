import crypto from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';

const UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const LOWER = 'abcdefghijkmnopqrstuvwxyz';
const DIGITS = '23456789';
const SYMBOLS = '!@#$%^&*_-+=';
const ALL_CHARS = UPPER + LOWER + DIGITS + SYMBOLS;

/**
 * Generates a cryptographically random 12-character temporary password
 * guaranteed to contain uppercase, lowercase, digits, and symbols.
 */
export function generateTemporaryPassword(length = 12): string {
  if (length < 12) {
    throw new Error('Temporary password length must be at least 12 characters.');
  }

  const chars: string[] = [
    UPPER[crypto.randomInt(UPPER.length)],
    LOWER[crypto.randomInt(LOWER.length)],
    DIGITS[crypto.randomInt(DIGITS.length)],
    SYMBOLS[crypto.randomInt(SYMBOLS.length)],
  ];

  for (let i = chars.length; i < length; i++) {
    chars.push(ALL_CHARS[crypto.randomInt(ALL_CHARS.length)]);
  }

  // Fisher-Yates shuffle using crypto.randomInt
  for (let i = chars.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    const tmp = chars[i];
    chars[i] = chars[j];
    chars[j] = tmp;
  }

  return chars.join('');
}

export function driverIdToAuthEmail(driverId: string): string {
  const domain = process.env.DRIVER_AUTH_EMAIL_DOMAIN || 'driver.vigil.local';
  const normalized = driverId.trim().toLowerCase();
  return `${normalized}@${domain}`;
}

export function slugifyCompanyName(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  const suffix = crypto.randomBytes(3).toString('hex');
  return `${base || 'fleet'}-${suffix}`;
}

export function getClientIp(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }
  return request.headers.get('x-real-ip') || 'unknown';
}

/**
 * CSRF / Origin protection for state-changing requests.
 * Checks Origin (or Referer fallback) against Host / NEXT_PUBLIC_APP_URL.
 */
export function verifySameOrigin(request: Request): boolean {
  const method = request.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return true;
  }

  const origin = request.headers.get('origin');
  const referer = request.headers.get('referer');
  const host = request.headers.get('x-forwarded-host') || request.headers.get('host');

  const allowedHosts = new Set<string>();
  if (host) allowedHosts.add(host.toLowerCase());

  if (process.env.NEXT_PUBLIC_APP_URL) {
    try {
      allowedHosts.add(new URL(process.env.NEXT_PUBLIC_APP_URL).host.toLowerCase());
    } catch {
      // Ignore malformed env URL
    }
  }

  if (origin) {
    try {
      const originHost = new URL(origin).host.toLowerCase();
      return allowedHosts.has(originHost);
    } catch {
      return false;
    }
  }

  if (referer) {
    try {
      const refererHost = new URL(referer).host.toLowerCase();
      return allowedHosts.has(refererHost);
    } catch {
      return false;
    }
  }

  // Non-browser API tests or missing Origin/Referer in same-origin calls
  return false;
}

const MAX_LOGIN_ATTEMPTS = 5;
const LOCKOUT_WINDOW_MINUTES = 15;

function hashRateLimitKey(identifier: string, ip: string): string {
  const pepper = process.env.RATE_LIMIT_PEPPER || 'vigil-rate-limit-default';
  return crypto
    .createHash('sha256')
    .update(`${pepper}:${identifier.trim().toLowerCase()}:${ip}`)
    .digest('hex');
}

export async function checkLoginRateLimit(
  admin: SupabaseClient,
  identifier: string,
  ip: string
): Promise<{ allowed: boolean; retryAfterSeconds: number }> {
  const key = hashRateLimitKey(identifier, ip);
  const { data } = await admin
    .from('login_attempts')
    .select('attempt_count, locked_until, last_attempt_at')
    .eq('identifier_key', key)
    .maybeSingle();

  if (!data || !data.locked_until) {
    return { allowed: true, retryAfterSeconds: 0 };
  }

  const lockedUntilMs = new Date(data.locked_until).getTime();
  const nowMs = Date.now();
  if (lockedUntilMs > nowMs) {
    return {
      allowed: false,
      retryAfterSeconds: Math.ceil((lockedUntilMs - nowMs) / 1000),
    };
  }

  return { allowed: true, retryAfterSeconds: 0 };
}

export async function recordFailedLogin(
  admin: SupabaseClient,
  identifier: string,
  ip: string
): Promise<{ locked: boolean; attemptsRemaining: number; retryAfterSeconds: number }> {
  const key = hashRateLimitKey(identifier, ip);
  const now = new Date();

  const { data: existing } = await admin
    .from('login_attempts')
    .select('attempt_count, first_attempt_at, locked_until')
    .eq('identifier_key', key)
    .maybeSingle();

  let nextCount = 1;
  let firstAttemptAt = now.toISOString();

  if (existing) {
    const expiredLock =
      existing.locked_until && new Date(existing.locked_until).getTime() <= now.getTime();
    const windowExpired =
      now.getTime() - new Date(existing.first_attempt_at).getTime() >
      LOCKOUT_WINDOW_MINUTES * 60 * 1000;

    if (!expiredLock && !windowExpired) {
      nextCount = existing.attempt_count + 1;
      firstAttemptAt = existing.first_attempt_at;
    }
  }

  const shouldLock = nextCount >= MAX_LOGIN_ATTEMPTS;
  const lockedUntil = shouldLock
    ? new Date(now.getTime() + LOCKOUT_WINDOW_MINUTES * 60 * 1000).toISOString()
    : null;

  await admin.from('login_attempts').upsert(
    {
      identifier_key: key,
      attempt_count: nextCount,
      first_attempt_at: firstAttemptAt,
      last_attempt_at: now.toISOString(),
      locked_until: lockedUntil,
    },
    { onConflict: 'identifier_key' }
  );

  return {
    locked: shouldLock,
    attemptsRemaining: Math.max(0, MAX_LOGIN_ATTEMPTS - nextCount),
    retryAfterSeconds: shouldLock ? LOCKOUT_WINDOW_MINUTES * 60 : 0,
  };
}

export async function clearLoginRateLimit(
  admin: SupabaseClient,
  identifier: string,
  ip: string
): Promise<void> {
  const key = hashRateLimitKey(identifier, ip);
  await admin.from('login_attempts').delete().eq('identifier_key', key);
}

export async function writeAuditLog(
  admin: SupabaseClient,
  params: {
    companyId: string;
    actorId: string | null;
    action: string;
    targetId?: string | null;
    details?: Record<string, unknown>;
    ipAddress?: string | null;
  }
): Promise<void> {
  const { error } = await admin.from('audit_log').insert({
    company_id: params.companyId,
    actor_id: params.actorId,
    action: params.action,
    target_id: params.targetId ?? null,
    details: params.details ?? {},
    ip_address: params.ipAddress ?? null,
  });

  if (error) {
    console.error('Failed to write audit_log:', error.message);
  }
}
