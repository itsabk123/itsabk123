import { afterAll, beforeAll, describe, expect, it } from "vitest";
import http from "http";
import type { AddressInfo } from "net";

let srv: http.Server, port: number, hits = 0;
beforeAll(async () => {
  srv = http.createServer((_, res) => { hits++; res.end("majlis-token-123"); });
  await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
  port = (srv.address() as AddressInfo).port;
});
afterAll(() => srv.close());

describe("safeFetchText SSRF protection", () => {
  it("never contacts loopback / private hosts, by IP or by name", async () => {
    const { safeFetchText } = await import("@/lib/safe-fetch");
    for (const u of [`http://127.0.0.1:${port}/`, `http://localhost:${port}/`, `http://[::1]:${port}/`, `http://0.0.0.0:${port}/`, "http://169.254.169.254/latest/meta-data/", "http://10.0.0.1/", "ftp://example.com/", "http://example.com:8080/", "http://user:pw@example.com/"])
      expect(await safeFetchText(u), u).toBeNull();
    expect(hits).toBe(0);
  });
  it("the pinned agent refuses a hostname that resolves to a private address at connect time (DNS-rebinding defence)", async () => {
    const { guardedAgent } = await import("@/lib/safe-fetch");
    await expect(fetch(`http://localhost:${port}/`, { dispatcher: guardedAgent } as RequestInit)).rejects.toThrow();
    expect(hits).toBe(0);
  });
});
