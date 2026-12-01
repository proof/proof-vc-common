import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { X509Certificate } from "node:crypto";

import { ProofVCError } from "../dist/index.js";
import {
  verifyChain,
  verifyChainToAnyRoot,
} from "../dist/certificates/chain_validator.js";
import { TRUST_ROOTS } from "../dist/certificates/trust_store/index.js";

const load = (name) =>
  new X509Certificate(
    readFileSync(new URL(`./fixtures/chain/${name}.crt`, import.meta.url)),
  );

const root = load("root");
const int = load("int");
const leaf = load("leaf");
const leafCa = load("leaf_ca");
const leafKeyCertSign = load("leaf_keycertsign");
const leafNoKeyUsage = load("leaf_nokeyusage");
const childOfKeyCertSign = load("child_of_keycertsign");
const childOfNoKeyUsage = load("child_of_nokeyusage");

function rejects(chain, pattern) {
  assert.throws(
    () => verifyChain(chain, root),
    (error) =>
      error instanceof ProofVCError &&
      error.code === "verification_failed" &&
      pattern.test(error.message),
  );
}

test("accepts a leaf issued by a CA intermediate chaining to the root", () => {
  verifyChain([leaf, int], root);
});

test("rejects a CA:false certificate used as an intermediate, even with keyCertSign", () => {
  assert.equal(leafKeyCertSign.ca, false);
  assert.equal(childOfKeyCertSign.checkIssued(leafKeyCertSign), true);
  rejects(
    [childOfKeyCertSign, leafKeyCertSign, int],
    /Certificate at index 1 is not a CA certificate/,
  );
});

test("rejects a CA:false certificate without keyUsage used as an intermediate", () => {
  assert.equal(leafNoKeyUsage.ca, false);
  rejects(
    [childOfNoKeyUsage, leafNoKeyUsage, int],
    /Certificate at index 1 is not a CA certificate/,
  );
});

test("rejects a CA:true leaf", () => {
  rejects([leafCa, int], /Leaf certificate must not be a CA certificate/);
});

test("rejects a chain that skips the intermediate", () => {
  rejects([leaf], /Certificate at index 0 not issued by next in chain/);
});

test("rejects a valid chain against a different root", () => {
  assert.throws(
    () => verifyChain([leaf, int], TRUST_ROOTS.development[0]),
    (error) =>
      error instanceof ProofVCError &&
      error.code === "verification_failed" &&
      /Certificate at index 1 not issued by next in chain/.test(error.message),
  );
});

test("rejects an empty chain", () => {
  rejects([], /empty chain/);
});

const withValidity = (cert, overrides) =>
  new Proxy(cert, {
    get(target, prop) {
      if (prop in overrides) return overrides[prop];
      const value = Reflect.get(target, prop, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });

test("rejects an expired leaf", () => {
  const expired = withValidity(leaf, { validTo: "Jan  1 00:00:00 2000 GMT" });
  rejects([expired, int], /Certificate at index 0 is expired or not yet valid/);
});

test("rejects a leaf that is not yet valid", () => {
  const future = withValidity(leaf, { validFrom: "Jan  1 00:00:00 2100 GMT" });
  rejects([future, int], /Certificate at index 0 is expired or not yet valid/);
});

test("rejects an unparseable validity date instead of skipping the check", () => {
  const broken = withValidity(leaf, { validTo: undefined });
  rejects([broken, int], /Unparseable certificate date/);
});

test("accepts a chain that reaches the second of several roots", () => {
  verifyChainToAnyRoot([leaf, int], [TRUST_ROOTS.development[0], root]);
});

test("rejects a chain that reaches none of the roots", () => {
  assert.throws(
    () => verifyChainToAnyRoot([leaf, int], TRUST_ROOTS.development),
    (error) =>
      error instanceof ProofVCError &&
      /Chain does not reach a trusted root/.test(error.message),
  );
});

test("trusts the notapki test root in development only", () => {
  const names = (roots) => roots.map((cert) => cert.subject);
  assert.match(
    names(TRUST_ROOTS.development).join("\n"),
    /CN=Proof Internal Testing Root CA/,
  );
  assert.doesNotMatch(
    names(TRUST_ROOTS.production).join("\n"),
    /Proof Internal Testing Root CA/,
  );
});
