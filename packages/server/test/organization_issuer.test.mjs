import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { X509Certificate } from "node:crypto";

import {
  createVerifier,
  ProofVCError,
  PROOF_CREDENTIAL_V1_VCT,
  PROOF_ORGANIZATION_CREDENTIAL_VCT,
} from "../dist/index.js";
import {
  assertIssuedByOrganization,
  organizationIdFromIssuer,
} from "../dist/organization_issuer.js";

const PROOF_ISSUER = "https://api.fairfax.proof.com";

// The sandbox presentation is signed by Proof's own organization authenticity
// certificate (O=Proof.com), which makes its leaf a real example of the
// certificate an organization signs with.
const SANDBOX_VC = JSON.parse(
  Buffer.from(
    readFileSync(
      new URL("./fixtures/sandbox-vp-token.txt", import.meta.url),
      "utf8",
    ).trim(),
    "base64url",
  ).toString("utf8"),
).proof_id_default[0];
const SANDBOX_MS = (1790603873 + 60) * 1000;

function jwtPart(vc, index) {
  return JSON.parse(
    Buffer.from(vc.split("~")[0].split(".")[index], "base64url").toString(),
  );
}

const organizationLeaf = new X509Certificate(
  Buffer.from(jwtPart(SANDBOX_VC, 0).x5c[0], "base64"),
);

const organizationClaims = (organization) => ({
  vct: PROOF_ORGANIZATION_CREDENTIAL_VCT,
  ...(organization !== undefined && { organization }),
});

function rejects(fn, substring) {
  assert.throws(fn, (error) => {
    assert.ok(error instanceof ProofVCError);
    assert.equal(error.code, "verification_failed");
    assert.ok(
      error.message.includes(substring),
      `expected an error containing "${substring}", got "${error.message}"`,
    );
    return true;
  });
}

test("organizationIdFromIssuer reads the organization from its issuer URL", () => {
  assert.equal(
    organizationIdFromIssuer(
      `${PROOF_ISSUER}/organizations/ord36658n`,
      PROOF_ISSUER,
    ),
    "ord36658n",
  );
});

test("organizationIdFromIssuer rejects anything that is not an organization of this environment", () => {
  for (const iss of [
    PROOF_ISSUER,
    `${PROOF_ISSUER}/organizations/`,
    `${PROOF_ISSUER}/organizations/ord36658n/extra`,
    `${PROOF_ISSUER}/organizations/ord36658n?x=1`,
    `${PROOF_ISSUER}.evil.example/organizations/ord36658n`,
    "https://api.proof.com/organizations/ord36658n",
    undefined,
    42,
  ]) {
    assert.equal(organizationIdFromIssuer(iss, PROOF_ISSUER), undefined);
  }
});

test("an organization credential is accepted when its claims match the issuer and certificate", () => {
  assertIssuedByOrganization(
    organizationClaims({ id: "ord36658n", legal_name: "Proof.com" }),
    organizationLeaf,
    "ord36658n",
  );
});

test("an organization credential is accepted when it discloses no organization claims", () => {
  assertIssuedByOrganization(
    organizationClaims(),
    organizationLeaf,
    "ord36658n",
  );
});

test("an organization cannot issue another credential type", () => {
  rejects(
    () =>
      assertIssuedByOrganization(
        { vct: PROOF_CREDENTIAL_V1_VCT },
        organizationLeaf,
        "ord36658n",
      ),
    "cannot be issued by an organization",
  );
});

test("an organization credential cannot name a different organization than its issuer", () => {
  rejects(
    () =>
      assertIssuedByOrganization(
        organizationClaims({ id: "orother" }),
        organizationLeaf,
        "ord36658n",
      ),
    "does not match its issuer",
  );
});

test("an organization credential cannot carry a legal name its certificate does not", () => {
  rejects(
    () =>
      assertIssuedByOrganization(
        organizationClaims({ legal_name: "Someone Else Inc." }),
        organizationLeaf,
        "ord36658n",
      ),
    "does not match the signing certificate",
  );
});

// The payload is rewritten without re-signing, so these stop at the checks
// that run before the signature is verified.
function withPayload(vc, patch) {
  const segments = vc.split("~");
  const parts = segments[0].split(".");
  parts[1] = Buffer.from(
    JSON.stringify({ ...jwtPart(vc, 1), ...patch }),
  ).toString("base64url");
  segments[0] = parts.join(".");
  return segments.join("~");
}

async function verifyRejects(vc, substring) {
  const RealDate = Date;
  globalThis.Date = class extends RealDate {
    constructor(...args) {
      if (args.length > 0) {
        super(...args);
      } else {
        super(SANDBOX_MS);
      }
    }
    static now() {
      return SANDBOX_MS;
    }
  };
  try {
    await assert.rejects(
      createVerifier({ environment: "sandbox" }).verify({ encodedSDJWT: vc }),
      (error) => {
        assert.ok(error instanceof ProofVCError);
        assert.ok(
          error.message.includes(substring),
          `expected an error containing "${substring}", got "${error.message}"`,
        );
        return true;
      },
    );
  } finally {
    globalThis.Date = RealDate;
  }
}

test("verify rejects a Proof credential type under an organization issuer", async () => {
  await verifyRejects(
    withPayload(SANDBOX_VC, { iss: `${PROOF_ISSUER}/organizations/ord36658n` }),
    "cannot be issued by an organization",
  );
});

test("verify rejects an organization issuer from another environment", async () => {
  await verifyRejects(
    withPayload(SANDBOX_VC, {
      iss: "https://api.proof.com/organizations/ord36658n",
    }),
    "does not match expected issuer",
  );
});
