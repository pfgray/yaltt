import { strict as assert } from "assert";
import { test } from "node:test";
import { codeChallengeForVerifier, generateCodeVerifier } from "./pkce";

test("the S256 challenge matches the RFC 7636 appendix B vector", () => {
  assert.equal(
    codeChallengeForVerifier("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"),
    "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"
  );
});

test("generated verifiers are unpadded base64url within the RFC length", () => {
  const verifier = generateCodeVerifier();
  assert.match(verifier, /^[A-Za-z0-9_-]{43,128}$/);
  assert.notEqual(verifier, generateCodeVerifier());
});
