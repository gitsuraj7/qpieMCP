/**
 * Isomorphic ID and lightweight hash helpers that run identically in
 * Node.js (REST / MCP STDIO / unit tests) and browser (localStorage mode)
 * with zero Node-specific built-in imports.
 */

export function randomHex(byteLength = 4): string {
  const bytes = new Uint8Array(byteLength);
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < byteLength; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function makeId(prefix: string): string {
  return `${prefix}_${randomHex(4)}`;
}

/**
 * Deterministic 64-bit-derived hex fingerprint (isomorphic FNV-1a dual lane)
 * for content-version change markers in both browser and Node runtimes.
 */
export function shortHash(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b1;
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= code + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const part1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const part2 = (h2 >>> 0).toString(16).padStart(8, '0');
  const part3 = ((h1 ^ h2) >>> 0).toString(16).padStart(4, '0').slice(0, 4);
  return `${part1}${part2}${part3}`;
}
