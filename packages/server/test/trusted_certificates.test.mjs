import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createPrivateKey, X509Certificate } from "node:crypto";
import { SdJwtVcInstance } from "@sd-jwt/sd-jwt-vc";
import { ES256, hasher } from "@owf/crypto";

import { createVerifier, ProofVCError } from "../dist/index.js";

// Throwaway CA hierarchy generated per run with openssl; the keys live in a
// temp directory that is removed after the suite.
const EXTENSIONS = `
[req]
distinguished_name = dn

[dn]

[root]
basicConstraints = critical, CA:TRUE, pathlen:1
keyUsage = critical, keyCertSign, cRLSign
subjectKeyIdentifier = hash

[intermediate]
basicConstraints = critical, CA:TRUE, pathlen:0
keyUsage = critical, keyCertSign, cRLSign
subjectKeyIdentifier = hash
authorityKeyIdentifier = keyid:always

[leaf]
basicConstraints = critical, CA:FALSE
keyUsage = critical, digitalSignature
subjectKeyIdentifier = hash
authorityKeyIdentifier = keyid:always
`;

const PROOF_ISSUER = "https://api.fairfax.proof.com";
const DAY_MS = 24 * 60 * 60 * 1000;

let dir;
const certs = {};

function openssl(...args) {
  execFileSync("openssl", args, { cwd: dir, stdio: "pipe" });
}

function issue(name, subject, signer, extensions, days) {
  openssl(
    "ecparam",
    "-name",
    "prime256v1",
    "-genkey",
    "-noout",
    "-out",
    `${name}.key`,
  );
  openssl(
    "req",
    "-new",
    "-key",
    `${name}.key`,
    "-subj",
    subject,
    "-out",
    `${name}.csr`,
  );
  openssl(
    "x509",
    "-req",
    "-in",
    `${name}.csr`,
    "-CA",
    `${signer}.crt`,
    "-CAkey",
    `${signer}.key`,
    "-CAcreateserial",
    "-sha256",
    "-days",
    String(days),
    "-extfile",
    "ext.cnf",
    "-extensions",
    extensions,
    "-out",
    `${name}.crt`,
  );
  load(name);
}

function load(name) {
  const pem = readFileSync(join(dir, `${name}.crt`), "utf8");
  certs[name] = {
    pem,
    der: new X509Certificate(pem).raw.toString("base64"),
    jwk: createPrivateKey(readFileSync(join(dir, `${name}.key`))).export({
      format: "jwk",
    }),
  };
}

before(() => {
  dir = mkdtempSync(join(tmpdir(), "proof-vc-trusted-"));
  writeFileSync(join(dir, "ext.cnf"), EXTENSIONS);
  openssl(
    "ecparam",
    "-name",
    "prime256v1",
    "-genkey",
    "-noout",
    "-out",
    "root.key",
  );
  openssl(
    "req",
    "-new",
    "-x509",
    "-key",
    "root.key",
    "-sha256",
    "-days",
    "3650",
    "-subj",
    "/C=US/O=Test/CN=Test Root CA",
    "-config",
    "ext.cnf",
    "-extensions",
    "root",
    "-out",
    "root.crt",
  );
  load("root");
  issue(
    "int",
    "/C=US/O=Test/CN=Test Organization Authenticity CA",
    "root",
    "intermediate",
    3650,
  );
  issue("proof", "/C=US/O=Proof.com/CN=Proof.com", "int", "leaf", 365);
  issue("orgA", "/C=US/O=Company A/CN=Company A", "int", "leaf", 365);
  issue("orgB", "/C=US/O=Company B/CN=Company B", "int", "leaf", 365);
  issue("shortLived", "/C=US/O=Company C/CN=Company C", "int", "leaf", 1);
});

after(() => {
  rmSync(dir, { recursive: true, force: true });
});

const bundle = (...names) => names.map((name) => certs[name].pem).join("\n");

// The O of each leaf's subject, which an organization credential's legal_name must equal.
const CERTIFICATE_ORGANIZATION = {
  proof: "Proof.com",
  orgA: "Company A",
  orgB: "Company B",
  shortLived: "Company C",
};

async function credential(signerName, iss, x5cNames) {
  const sdjwt = new SdJwtVcInstance({
    hasher,
    signer: await ES256.getSigner(certs[signerName].jwk),
    signAlg: "ES256",
    saltGenerator: () => "c2FsdA",
  });
  // An organization credential names its issuing organization, and the verifier checks that the
  // claim agrees with the organization in the issuer URL and with the signing certificate.
  const organizationId = iss.split("/organizations/")[1];
  const payload = organizationId
    ? {
        iss,
        iat: Math.floor(Date.now() / 1000),
        vct: "https://credentials.notarize.com/ProofOrganizationCredential",
        organization: {
          legal_name: CERTIFICATE_ORGANIZATION[signerName],
          id: organizationId,
        },
      }
    : {
        iss,
        iat: Math.floor(Date.now() / 1000),
        vct: "https://credentials.notarize.com/ProofCredentialV1",
        given_name: "Taylor",
      };
  return sdjwt.issue(
    payload,
    { _sd: organizationId ? ["organization"] : ["given_name"] },
    {
      header: {
        typ: "dc+sd-jwt",
        x5c: x5cNames.map((name) => certs[name].der),
      },
    },
  );
}

const vpToken = (records) =>
  Buffer.from(JSON.stringify(records)).toString("base64url");

const verifier = () => createVerifier({ environment: "sandbox" });

async function rejectsWith(promise, code, pattern) {
  await assert.rejects(
    promise,
    (error) =>
      error instanceof ProofVCError &&
      error.code === code &&
      pattern.test(error.message),
  );
}

test("accepts a badge whose org leaf, intermediate and root are in the bundle", async () => {
  const encodedSDJWT = await credential(
    "orgA",
    `${PROOF_ISSUER}/organizations/orgA`,
    ["orgA", "int"],
  );
  const result = await verifier().verifyVPToken({
    encodedVPToken: vpToken({ badge: [encodedSDJWT] }),
    trustedCertificates: bundle("orgA", "int", "root"),
  });
  assert.equal(result.badge[0].getIssuingOrganizationId(), "orgA");
});

test("accepts a Digital ID and a badge with the same bundle, through the same path", async () => {
  const digitalId = await credential("proof", PROOF_ISSUER, ["proof", "int"]);
  const badge = await credential("orgA", `${PROOF_ISSUER}/organizations/orgA`, [
    "orgA",
  ]);
  const result = await verifier().verifyVPToken({
    encodedVPToken: vpToken({ proof_id_default: [digitalId], badge: [badge] }),
    trustedCertificates: bundle("root", "int", "proof", "orgA"),
  });
  assert.equal(
    result.proof_id_default[0].getIssuingOrganizationId(),
    undefined,
  );
  assert.equal(result.badge[0].getIssuingOrganizationId(), "orgA");
});

test("rejects a badge from an organization whose leaf is not in the bundle", async () => {
  const encodedSDJWT = await credential(
    "orgB",
    `${PROOF_ISSUER}/organizations/orgB`,
    ["orgB", "int"],
  );
  await rejectsWith(
    verifier().verify({
      encodedSDJWT,
      trustedCertificates: bundle("orgA", "int", "root"),
    }),
    "verification_failed",
    /Signing certificate is not in trustedCertificates/,
  );
});

test("rejects a chain whose intermediate is neither in x5c nor in the bundle", async () => {
  const encodedSDJWT = await credential(
    "orgA",
    `${PROOF_ISSUER}/organizations/orgA`,
    ["orgA"],
  );
  await rejectsWith(
    verifier().verify({
      encodedSDJWT,
      trustedCertificates: bundle("orgA", "root"),
    }),
    "verification_failed",
    /does not chain to a root in trustedCertificates/,
  );
});

test("rejects a chain whose root is not in the bundle", async () => {
  const encodedSDJWT = await credential(
    "orgA",
    `${PROOF_ISSUER}/organizations/orgA`,
    ["orgA", "int"],
  );
  await rejectsWith(
    verifier().verify({
      encodedSDJWT,
      trustedCertificates: bundle("orgA", "int"),
    }),
    "verification_failed",
    /does not chain to a root in trustedCertificates/,
  );
});

test("rejects an expired leaf", async (t) => {
  const encodedSDJWT = await credential(
    "shortLived",
    `${PROOF_ISSUER}/organizations/orgC`,
    ["shortLived", "int"],
  );
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() + 3 * DAY_MS });
  await rejectsWith(
    verifier().verify({
      encodedSDJWT,
      trustedCertificates: bundle("shortLived", "int", "root"),
    }),
    "verification_failed",
    /Certificate at index 0 is expired or not yet valid/,
  );
});

test("rejects an organization iss without trustedCertificates, as before", async () => {
  const encodedSDJWT = await credential(
    "orgA",
    `${PROOF_ISSUER}/organizations/orgA`,
    ["orgA", "int"],
  );
  await rejectsWith(
    verifier().verify({ encodedSDJWT }),
    "verification_failed",
    /does not match expected issuer/,
  );
});

test("rejects a bundle without a PEM certificate", async () => {
  await rejectsWith(
    verifier().verify({ encodedSDJWT: "x", trustedCertificates: "nope" }),
    "invalid_config",
    /contains no PEM certificate/,
  );
});
