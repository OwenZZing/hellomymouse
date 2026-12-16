const { test } = require("node:test");
const assert = require("node:assert/strict");
const { getScriptNonceFromHeader } = require("next/dist/server/app-render/get-script-nonce-from-header");
const { contentSecurityPolicy } = require("../security.cjs");

test("Next.js recognizes the analysis page nonce and blocks inline event attributes", () => {
  const token = Buffer.from("test-request").toString("base64");
  const policy = contentSecurityPolicy(token);
  assert.equal(getScriptNonceFromHeader(policy), token);
  const scripts = policy.split("; ").find(directive => directive.startsWith("script-src "));
  assert.doesNotMatch(scripts, /unsafe-inline/);
  assert.match(policy, /script-src-attr 'none'/);
  assert.match(policy, /object-src 'none'/);
  assert.match(policy, /frame-ancestors 'self'/);
});

test("standalone tools only load local scripts", () => {
  const policy = contentSecurityPolicy("", true);
  assert.match(policy, /script-src 'self';/);
  assert.doesNotMatch(policy, /google-analytics|github\.com/);
});
