import test from "node:test";
import assert from "node:assert/strict";
import api from "./index.js";

test("rejects API requests without a bearer token", async () => {
  const response = await api.fetch(new Request("https://api.example/api/me"));
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { error: "Unauthorized." });
});

test("rejects browser requests from untrusted origins", async () => {
  const response = await api.fetch(new Request("https://api.example/api/me", {
    headers: { origin: "https://untrusted.example" },
  }));
  assert.equal(response.status, 403);
});

test("allows local development CORS preflight without a user token", async () => {
  const response = await api.fetch(new Request("https://api.example/api/me", {
    method: "OPTIONS",
    headers: { origin: "http://localhost:5173" },
  }));
  assert.equal(response.status, 204);
  assert.equal(response.headers.get("access-control-allow-origin"), "http://localhost:5173");
  assert.match(response.headers.get("access-control-allow-headers"), /authorization/i);
});
