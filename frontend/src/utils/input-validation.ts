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
