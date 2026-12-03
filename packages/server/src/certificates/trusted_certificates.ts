import { X509Certificate } from "node:crypto";
import { ProofVCError } from "@proof.com/proof-vc-common";
import { verifyChain } from "./chain_validator.ts";

const PEM_CERTIFICATE =
  /-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g;

const MAX_CHAIN_LENGTH = 8;

export type TrustedCertificates = {
  roots: X509Certificate[];
  intermediates: X509Certificate[];
  leaves: X509Certificate[];
};

function fail(message: string): never {
  throw new ProofVCError("verification_failed", message);
}

function isSelfSigned(cert: X509Certificate): boolean {
  return cert.checkIssued(cert) && cert.verify(cert.publicKey);
}

function includes(certs: X509Certificate[], cert: X509Certificate): boolean {
  return certs.some((candidate) => candidate.raw.equals(cert.raw));
}

export function parseTrustedCertificates(pem: string): TrustedCertificates {
  if (typeof pem !== "string") {
    throw new ProofVCError(
      "invalid_config",
      "`trustedCertificates` must be a PEM string",
    );
  }
  const blocks = pem.match(PEM_CERTIFICATE) ?? [];
  if (blocks.length === 0) {
    throw new ProofVCError(
      "invalid_config",
      "`trustedCertificates` contains no PEM certificate",
    );
  }
  const trusted: TrustedCertificates = {
    roots: [],
    intermediates: [],
    leaves: [],
  };
  for (const block of blocks) {
    let cert: X509Certificate;
    try {
      cert = new X509Certificate(block);
    } catch (cause) {
      throw new ProofVCError(
        "invalid_config",
        "`trustedCertificates` contains a malformed certificate",
        { cause },
      );
    }
    if (!cert.ca) {
      trusted.leaves.push(cert);
    } else if (isSelfSigned(cert)) {
      trusted.roots.push(cert);
    } else {
      trusted.intermediates.push(cert);
    }
  }
  return trusted;
}

/**
 * The signing certificate must be one of the bundle's leaves, and must chain
 * through CA certificates (from x5c or the bundle) to one of the bundle's roots.
 */
export function verifyTrustedChain(
  x5c: X509Certificate[],
  trusted: TrustedCertificates,
): void {
  const leaf = x5c[0];
  if (leaf === undefined) {
    fail("verifyTrustedChain: empty chain");
  }
  if (!includes(trusted.leaves, leaf)) {
    fail("Signing certificate is not in trustedCertificates");
  }

  const issuers = [...x5c.slice(1), ...trusted.intermediates];
  const issuedBy = (cert: X509Certificate, candidate: X509Certificate) =>
    candidate.ca &&
    cert.checkIssued(candidate) &&
    cert.verify(candidate.publicKey);

  const chain = [leaf];
  while (chain.length <= MAX_CHAIN_LENGTH) {
    const current = chain[chain.length - 1]!;
    const root = trusted.roots.find((candidate) =>
      issuedBy(current, candidate),
    );
    if (root !== undefined) {
      verifyChain(chain, root);
      return;
    }
    const next = issuers.find(
      (candidate) =>
        !includes(chain, candidate) && issuedBy(current, candidate),
    );
    if (next === undefined) {
      break;
    }
    chain.push(next);
  }
  fail("Signing certificate does not chain to a root in trustedCertificates");
}
