/**
 * Validate Pakistani mobile numbers in format 03XXXXXXXXX (11 digits).
 */
export function normalizePakistaniPhone(input: string): string {
  return input.replace(/[^0-9]/g, '');
}

export function isValidPakistaniPhone(input: string): boolean {
  const normalized = normalizePakistaniPhone(input);
  return /^03[0-9]{9}$/.test(normalized);
}

/**
 * Prevent unsafe URL schemes (e.g., javascript: or data:) in dynamic image/link attributes.
 */
export function sanitizeImageUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function generateIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `ord-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;
}
