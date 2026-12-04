"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { request, ApiBancoError } = require("../services/apibanco");

const originalFetch = global.fetch;
const originalBaseUrl = process.env.APIBANCO_BASE_URL;

test.after(() => {
  global.fetch = originalFetch;
  if (originalBaseUrl === undefined) delete process.env.APIBANCO_BASE_URL;
  else process.env.APIBANCO_BASE_URL = originalBaseUrl;
});

test("rechaza destinos que no usan HTTPS", async () => {
  process.env.APIBANCO_BASE_URL = "http://example.test";
  await assert.rejects(request("/health/live"), error => error instanceof ApiBancoError && error.code === "CONFIG_ERROR");
});

test("serializa JSON, reenvía cookie de sesión y procesa Set-Cookie", async () => {
  process.env.APIBANCO_BASE_URL = "https://example.test/base";
  global.fetch = async (url, options) => {
    assert.equal(url, "https://example.test/path");
    assert.equal(options.method, "POST");
    assert.equal(options.headers.cookie, "bk_session=session-value");
    assert.equal(options.headers["content-type"], "application/json");
    assert.deepEqual(JSON.parse(options.body), { enabled: true });
    return new Response('{"ok":true}', {
      status: 200,
      headers: { "content-type": "application/json", "set-cookie": "bk_session=session-value; HttpOnly; Secure" }
    });
  };
  const result = await request("/path", { method: "POST", body: { enabled: true }, cookie: "bk_session=session-value" });
  assert.equal(result.status, 200);
  assert.deepEqual(result.data, { ok: true });
  assert.match(result.setCookie[0], /^bk_session=/);
});

test("convierte timeout en un error seguro 504", async () => {
  process.env.APIBANCO_BASE_URL = "https://example.test";
  global.fetch = (_url, { signal }) => new Promise((_, reject) => {
    signal.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })), { once: true });
  });
  await assert.rejects(request("/slow", { timeoutMs: 5 }), error => error.status === 504 && !error.message.includes("secret"));
});
