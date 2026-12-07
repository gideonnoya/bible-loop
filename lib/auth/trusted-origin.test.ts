import assert from "node:assert/strict";
import test from "node:test";
import { originToTrust } from "./trusted-origin";

test("trusts the https origin that matches the forwarded host", () => {
  assert.equal(
    originToTrust({
      origin: "https://bible-loop.example",
      host: "internal.local",
      forwardedHost: "bible-loop.example",
    }),
    "https://bible-loop.example",
  );
});

test("trusts the https origin that matches the host header", () => {
  assert.equal(
    originToTrust({
      origin: "https://bible-loop.example:8443",
      host: "bible-loop.example:8443",
      forwardedHost: null,
    }),
    "https://bible-loop.example:8443",
  );
});

test("does not trust a different site or a local origin", () => {
  assert.equal(
    originToTrust({
      origin: "https://evil.example",
      host: "bible-loop.example",
      forwardedHost: "bible-loop.example",
    }),
    null,
  );
  assert.equal(
    originToTrust({
      origin: "https://localhost:3000",
      host: "localhost:3000",
      forwardedHost: null,
    }),
    null,
  );
  assert.equal(
    originToTrust({
      origin: "http://bible-loop.example",
      host: "bible-loop.example",
      forwardedHost: null,
    }),
    null,
  );
  assert.equal(
    originToTrust({
      origin: "https://bible-loop.example/",
      host: "bible-loop.example",
      forwardedHost: null,
    }),
    null,
  );
});
