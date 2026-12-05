import assert from "node:assert/strict";
import { test } from "node:test";
import { credentialsConfigured, getGoogleCredentials, resolveRevenueCurrency } from "../../src/config/env.js";

test("resolveRevenueCurrency accepts a 3-letter code, case-insensitively", () => {
  assert.equal(resolveRevenueCurrency("EUR"), "EUR");
  assert.equal(resolveRevenueCurrency(" eur "), "EUR");
});

test("resolveRevenueCurrency falls back to USD when blank, missing or malformed", () => {
  // A blank value is what an unset plugin option or `REVENUE_CURRENCY=` produces;
  // sending it to YouTube would make every revenue figure come back null.
  assert.equal(resolveRevenueCurrency(undefined), "USD");
  assert.equal(resolveRevenueCurrency(""), "USD");
  assert.equal(resolveRevenueCurrency("   "), "USD");
  assert.equal(resolveRevenueCurrency("dollars"), "USD");
  assert.equal(resolveRevenueCurrency("US"), "USD");
});

test("getGoogleCredentials trims values and reports missing ones as empty", () => {
  assert.deepEqual(getGoogleCredentials({ GOOGLE_CLIENT_ID: " id.apps.googleusercontent.com ", GOOGLE_CLIENT_SECRET: "s\n" }), {
    clientId: "id.apps.googleusercontent.com",
    clientSecret: "s",
  });
  assert.deepEqual(getGoogleCredentials({}), { clientId: "", clientSecret: "" });
});

test("credentialsConfigured needs both the client ID and the secret", () => {
  assert.equal(credentialsConfigured({ clientId: "id", clientSecret: "secret" }), true);
  assert.equal(credentialsConfigured({ clientId: "id", clientSecret: "" }), false);
  assert.equal(credentialsConfigured({ clientId: "", clientSecret: "secret" }), false);
});
