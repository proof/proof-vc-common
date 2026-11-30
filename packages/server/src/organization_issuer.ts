import type { X509Certificate } from "node:crypto";
import {
  ProofVCError,
  PROOF_ORGANIZATION_CREDENTIAL_VCT,
} from "@proof.com/proof-vc-common";

// Organizations issue credentials under their own issuer URL, which is Proof's
// credential issuer followed by this path and the organization's ID.
const ORGANIZATIONS_PATH = "/organizations/";
const ORGANIZATION_ID = /^[A-Za-z0-9_-]+$/;

function fail(message: string): never {
  throw new ProofVCError("verification_failed", message);
}

/**
 * The ID of the organization named by a credential's `iss`, or `undefined`
 * when `iss` is not an organization's issuer URL in this environment.
 */
export function organizationIdFromIssuer(
  iss: unknown,
  proofIssuer: string,
): string | undefined {
  const prefix = `${proofIssuer}${ORGANIZATIONS_PATH}`;
  if (typeof iss !== "string" || !iss.startsWith(prefix)) {
    return undefined;
  }
  const id = iss.slice(prefix.length);
  return ORGANIZATION_ID.test(id) ? id : undefined;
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
