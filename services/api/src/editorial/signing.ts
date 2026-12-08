function base64url(bytes: Uint8Array) {
  return btoa(Array.from(bytes, b => String.fromCharCode(b)).join("")).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}
export async function signEditorialEvidence(domain: "studio-series-v1." | "studio-social-reservation-v1.", claim: object, secret: string) {
  const encoded = base64url(new TextEncoder().encode(JSON.stringify(claim)));
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(domain + encoded)));
  return encoded + "." + Array.from(signature, b => b.toString(16).padStart(2, "0")).join("");
}
