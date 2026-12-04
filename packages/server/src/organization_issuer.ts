import type { X509Certificate } from "node:crypto";
import {
  ProofVCError,
  PROOF_ORGANIZATION_CREDENTIAL_VCT,
} from "@proof.com/proof-vc-common";

function fail(message: string): never {
  throw new ProofVCError("verification_failed", message);
}

function certificateOrganization(leaf: X509Certificate): string | undefined {
  // Read from the parsed subject, not the `subject` string: a name can contain
  // the characters that string uses as separators.
  const organization = leaf.toLegacyObject().subject.O;
  return typeof organization === "string" ? organization : undefined;
}

/**
 * Ties a credential to the organization that claims to have issued it. The
 * chain only proves the signing certificate is one of Proof's, so without
 * these checks any such certificate could sign for any organization.
 *
 * The certificate carries the organization's legal name but not its ID: the
 * ID is consistent between `iss` and the claims, and is vouched for by the
 * legal name the same credential discloses.
 */
export function assertIssuedByOrganization(
  claims: Record<string, unknown>,
  leaf: X509Certificate,
  organizationId: string,
): void {
  if (claims["vct"] !== PROOF_ORGANIZATION_CREDENTIAL_VCT) {
    fail(
      `Credential vct ${String(claims["vct"])} cannot be issued by an organization`,
    );
  }

  const organization = claims["organization"];
  const disclosed =
    typeof organization === "object" && organization !== null
      ? (organization as Record<string, unknown>)
      : {};
  if (disclosed["id"] !== undefined && disclosed["id"] !== organizationId) {
    fail(
      `Credential organization id ${String(disclosed["id"])} does not match its issuer ${organizationId}`,
    );
  }
  if (
    disclosed["legal_name"] !== undefined &&
    disclosed["legal_name"] !== certificateOrganization(leaf)
  ) {
    fail(
      "Credential organization legal name does not match the signing certificate",
    );
  }
}
