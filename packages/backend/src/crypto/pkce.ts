import * as crypto from "crypto";

/** A new random code verifier (RFC 7636 section 4.1), 43 characters. */
export const generateCodeVerifier = () =>
  crypto.randomBytes(32).toString("base64url");

/** The S256 code challenge for a verifier (RFC 7636 section 4.2). */
export const codeChallengeForVerifier = (verifier: string) =>
  crypto.createHash("sha256").update(verifier).digest("base64url");
