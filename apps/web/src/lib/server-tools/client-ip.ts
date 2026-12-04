/**
 * Who a server job is counted against. Google's front end appends the address it saw to
 * `X-Forwarded-For`, so the entry to trust is counted from the right: a caller can only add entries in
 * front of it. `trustedHops` is the number of our own proxies behind that front end (0 on a plain
 * Cloud Run URL, 1 behind an Application Load Balancer, which appends its own address too).
 *
 * An IPv6 visitor is counted by its /64, the block one home or phone is given. No usable address
 * counts as one shared visitor, "unknown", so a stripped header never lifts the limit.
 */
const V4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

function v4(text: string): string | null {
  const m = V4.exec(text);
  if (!m) return null;
  const parts = m.slice(1).map(Number);
  return parts.every((n) => n <= 255) ? parts.join(".") : null;
}

/** The eight groups of an IPv6 address, or null. */
function v6Groups(text: string): number[] | null {
  let s = text;
  const zone = s.indexOf("%");
  if (zone >= 0) s = s.slice(0, zone);
  // A trailing dotted quad (::ffff:1.2.3.4) is two groups.
  const lastColon = s.lastIndexOf(":");
  if (lastColon >= 0 && s.includes(".", lastColon)) {
    const quad = v4(s.slice(lastColon + 1));
    if (!quad) return null;
    const [a, b, c, d] = quad.split(".").map(Number);
    s = `${s.slice(0, lastColon + 1)}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const halves = s.split("::");
  if (halves.length > 2) return null;
  const parse = (part: string) => (part === "" ? [] : part.split(":"));
  const head = parse(halves[0]);
  const tail = halves.length === 2 ? parse(halves[1]) : [];
  const missing = 8 - head.length - tail.length;
  if (halves.length === 2 ? missing < 1 : missing !== 0) return null;
  const groups = [...head, ...Array<string>(halves.length === 2 ? missing : 0).fill("0"), ...tail];
  if (!groups.every((g) => /^[0-9a-f]{1,4}$/i.test(g))) return null;
  return groups.map((g) => parseInt(g, 16));
}

/** One visitor's counting key from one address, or null when it is not an address. */
export function ipKey(address: string): string | null {
  const text = address.trim().replace(/^\[(.*)\]$/, "$1");
  const four = v4(text);
  if (four) return four;
  const g = v6Groups(text);
  if (!g) return null;
  // ::ffff:a.b.c.d is an IPv4 visitor.
  if (g.slice(0, 5).every((n) => n === 0) && g[5] === 0xffff) return `${g[6] >> 8}.${g[6] & 255}.${g[7] >> 8}.${g[7] & 255}`;
  return `${g.slice(0, 4).map((n) => n.toString(16)).join(":")}::/64`;
}

export function clientKey(forwardedFor: string | null, trustedHops = 0): string {
  const entries = (forwardedFor ?? "").split(",").map((e) => e.trim()).filter(Boolean);
  const entry = entries[entries.length - 1 - trustedHops];
  return (entry && ipKey(entry)) || "unknown";
}
