import { describe, expect, it } from "vitest";
import { clientKey, ipKey } from "./client-ip";

describe("clientKey (Q3 AC-1708)", () => {
  it("takes the address Google appended, the last one", () => {
    expect(clientKey("203.0.113.7")).toBe("203.0.113.7");
    expect(clientKey("10.0.0.1, 203.0.113.7")).toBe("203.0.113.7");
  });

  it("a visitor's own X-Forwarded-For cannot change who they are counted as", () => {
    expect(clientKey("1.1.1.1, 8.8.8.8, 203.0.113.7")).toBe("203.0.113.7");
  });

  it("behind our own load balancer, skips its address", () => {
    expect(clientKey("9.9.9.9, 203.0.113.7, 34.1.2.3", 1)).toBe("203.0.113.7");
  });

  it("no usable address is one shared visitor, never unlimited", () => {
    expect(clientKey(null)).toBe("unknown");
    expect(clientKey("")).toBe("unknown");
    expect(clientKey("not-an-ip")).toBe("unknown");
    expect(clientKey("203.0.113.7", 1)).toBe("unknown");
    expect(clientKey("999.1.1.1")).toBe("unknown");
  });
});

describe("ipKey", () => {
  it("counts an IPv6 visitor by their /64", () => {
    expect(ipKey("2001:db8:12:3400:aaaa:bbbb:cccc:dddd")).toBe("2001:db8:12:3400::/64");
    expect(ipKey("2001:db8:12:3400::1")).toBe("2001:db8:12:3400::/64");
    expect(ipKey("2001:DB8:12:3400:1::")).toBe("2001:db8:12:3400::/64");
    expect(ipKey("[2001:db8::1]")).toBe("2001:db8:0:0::/64");
    expect(ipKey("fe80::1%eth0")).toBe("fe80:0:0:0::/64");
  });

  it("an IPv4 address written as IPv6 is the IPv4 visitor", () => {
    expect(ipKey("::ffff:203.0.113.7")).toBe("203.0.113.7");
    expect(ipKey("::ffff:cb00:7107")).toBe("203.0.113.7");
  });

  it("refuses what is not an address", () => {
    for (const bad of ["", "1.2.3", "1.2.3.4.5", "2001:db8", "1::2::3", "gggg::1", "1:2:3:4:5:6:7:8:9", "::1.2.3"]) expect(ipKey(bad)).toBeNull();
  });
});
