import { afterAll, beforeAll, describe, expect, it } from "vitest";
import os from "os";
import fs from "fs";
import path from "path";
import { createRequire } from "module";

// Spins up an in-process S3-compatible server (s3rver) and exercises the real S3 driver in src/lib/storage.ts.
const require = createRequire(import.meta.url);
const S3rver = require("s3rver");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "s3test-"));
let server: { run(): Promise<unknown>; close(): Promise<unknown> };
const PORT = 4569;

beforeAll(async () => {
  server = new S3rver({ port: PORT, address: "127.0.0.1", silent: true, directory: dir, configureBuckets: [{ name: "majlis-test", configs: [] }] });
  await server.run();
  Object.assign(process.env, { S3_BUCKET: "majlis-test", S3_ACCESS_KEY_ID: "S3RVER", S3_SECRET_ACCESS_KEY: "S3RVER", S3_ENDPOINT: `http://127.0.0.1:${PORT}`, S3_REGION: "us-east-1", APP_SECRET: "test-secret-test-secret" });
});
afterAll(async () => { await server?.close(); fs.rmSync(dir, { recursive: true, force: true }); });

const png = () => new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4])], "pic.png", { type: "image/png" });

describe("S3 storage driver", () => {
  it("stores, reads back, presigns and deletes", async () => {
    const st = await import("@/lib/storage");
    expect(st.storageDriver()).toBe("s3");
    const f = await st.putFile(png(), "pub/profile1", { imagesOnly: true });
    expect(f.key).toMatch(/^pub\/profile1\/[\w-]+\.png$/);
    expect((await st.getFile(f.key)).length).toBe(12);
    const url = await st.signedUrl(f.key, 60);
    expect(url).toMatch(/^http:\/\/127\.0\.0\.1:4569\/majlis-test\/pub\/profile1\//);
    expect(url).toContain("X-Amz-Signature");
    const res = await fetch(url);
    expect(res.status).toBe(200);
    expect((await res.arrayBuffer()).byteLength).toBe(12);
    await st.deleteFile(f.key);
    await expect(st.getFile(f.key)).rejects.toThrow();
  });
  it("rejects disguised and oversized files before they reach storage", async () => {
    const st = await import("@/lib/storage");
    await expect(st.putFile(new File(["<script>alert(1)</script>"], "evil.png", { type: "image/png" }), "x")).rejects.toThrow(/Only PDF/);
    await expect(st.putFile(new File([new Uint8Array(6 * 1024 * 1024)], "big.pdf"), "x")).rejects.toThrow(/larger than 5 MB/);
    await expect(st.putFile(new File(["%PDF-1.4 hi"], "doc.pdf"), "x", { imagesOnly: true })).rejects.toThrow(/Only PNG/);
  });
});
