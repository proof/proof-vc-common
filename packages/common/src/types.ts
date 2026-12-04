export type Environment = "sandbox" | "production";
export type ResponseMode = "fragment" | "direct_post";
export type ResponseType = "vp_token";
export type KnownScope =
  | "urn:proof:params:scope:verifiable-credentials:basic"
  | "urn:proof:params:scope:verifiable-credentials:nationality:us"
  | "urn:proof:params:scope:verifiable-credentials:organization";
export type Scope = string;
export type CredentialID =
  "proof_id_default" | "proof_id_nationality_us" | "proof_organization";
export type CredentialType =
  "ProofCredentialV1" | "ProofOrganizationCredential" | "Default";
export type Format = "dc+sd-jwt";
