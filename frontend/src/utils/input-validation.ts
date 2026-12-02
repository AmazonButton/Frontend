/** Read-only checks: never sanitize or change the value sent to the API. */
export function isWholeNumber(value: unknown, minimum = 0): boolean {
  if (typeof value !== 'string' && typeof value !== 'number') return false;
  if (typeof value === 'string' && !/^\d+$/.test(value.trim())) return false;
  return Number.isSafeInteger(Number(value)) && Number(value) >= minimum;
}

export function isVietnamPhone(value: string): boolean {
  return /^(?:0|\+84|84)\d{9,10}$/.test(value.trim().replace(/[\s().-]/g, ''));
}

export function isWebUrl(value: string): boolean {
  try {
    const url = new URL(value.trim());
    return ['http:', 'https:'].includes(url.protocol) && !!url.hostname && !url.username && !url.password;
  } catch { return false; }
}

/** Format numeric string as Vietnamese thousand-separated display (e.g. 30.000). */
export function formatVndInput(value: string | number | null | undefined): string {
  const digits = String(value ?? '').replace(/\D/g, '');
  return digits ? Number(digits).toLocaleString('vi-VN') : '';
}

/** Strip non-digits so underlying state stays raw numeric string for API payloads. */
export function parseVndInput(value: string): string {
  return value.replace(/\D/g, '');
}
