/** UTF-8-safe base64 for the GitHub contents API (§2.2). `btoa` alone only takes Latin-1 and throws on "→" or emoji. */

const CHUNK = 0x8000;

export function encodeBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (let i = 0; i < bytes.length; i += CHUNK) binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  return btoa(binary);
}

/** GitHub wraps base64 at 60 columns, so whitespace is stripped first. Throws on bytes that aren't valid UTF-8. */
export function decodeBase64(b64: string): string {
  const binary = atob(b64.replace(/\s+/g, ''));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}
