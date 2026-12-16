// Browser stand-in for node:crypto, aliased in vite.config.ts. The mocked document
// library only needs a stable 64-hex digest to display; this is NOT a security hash.
export function createHash(_algorithm: string) {
  const bytes: number[] = [];
  const api = {
    update(data: Uint8Array) {
      bytes.push(...data);
      return api;
    },
    digest(_encoding: "hex") {
      let h = 0x811c9dc5;
      let out = "";
      for (let round = 0; out.length < 64; round++) {
        for (const b of bytes) h = Math.imul(h ^ b, 0x01000193) >>> 0;
        h = Math.imul(h ^ round, 0x01000193) >>> 0;
        out += h.toString(16).padStart(8, "0");
      }
      return out.slice(0, 64);
    },
  };
  return api;
}
