const SENSITIVE_KEYS = new Set([
  "apiKey",
  "api_key",
  "secret",
  "apiSecret",
  "passphrase",
  "privateKey",
  "private_key",
  "password",
  "token",
]);

/**
 * Deep-clone an object, replacing sensitive fields with [REDACTED].
 */
export function redactObject<T extends Record<string, unknown>>(obj: T): T {
  const clone = { ...obj } as Record<string, unknown>;
  for (const [key, value] of Object.entries(clone)) {
    if (SENSITIVE_KEYS.has(key)) {
      clone[key] = "[REDACTED]";
    } else if (typeof value === "string" && /^0x[a-fA-F0-9]{64}$/.test(value)) {
      clone[key] = value.slice(0, 10) + "..." + value.slice(-4);
    } else if (typeof value === "object" && value !== null && !Array.isArray(value)) {
      clone[key] = redactObject(value as Record<string, unknown>);
    }
  }
  return clone as T;
}

/**
 * Redact wallet addresses in a string (keep first 6 + last 4 chars).
 */
export function redactAddress(address: string): string {
  if (/^0x[a-fA-F0-9]{40}$/.test(address)) {
    return address.slice(0, 6) + "..." + address.slice(-4);
  }
  return address;
}
