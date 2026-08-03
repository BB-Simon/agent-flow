const BLOCKED_HOSTNAMES = new Set(['localhost', '0.0.0.0', '::1']);

/**
 * Best-effort SSRF guard for outbound requests an LLM (or a custom tool
 * webhook) can trigger from our server: blocks loopback/private/link-local
 * targets by literal hostname/IP. This is a string-level check, not a
 * DNS-rebinding-proof sandbox — adequate for an MVP tool, not a hardened
 * egress proxy.
 */
export function assertPublicHttpUrl(rawUrl: string): URL {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error(`"${rawUrl}" is not a valid URL`);
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('Only http/https URLs are allowed');
  }

  const hostname = url.hostname.toLowerCase();
  if (BLOCKED_HOSTNAMES.has(hostname)) {
    throw new Error(`Requests to "${hostname}" are not allowed`);
  }

  if (isPrivateIpLiteral(hostname)) {
    throw new Error(
      `Requests to private network address "${hostname}" are not allowed`,
    );
  }

  return url;
}

function isPrivateIpLiteral(hostname: string): boolean {
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(hostname);
  if (ipv4) {
    const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
    if (a === 10) return true;
    if (a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    return false;
  }
  // Any IPv6 literal other than the already-blocked ::1 is allowed through;
  // covering the full private/ULA range is out of scope for this MVP guard.
  return false;
}
