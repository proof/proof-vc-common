import type { CredentialType, Format } from "@proof.com/proof-vc-common";
import type { ProofCredential } from "./types.ts";
import type { SdJwt } from "@sd-jwt/core";
import { TX_DATA_CLAIM } from "./transaction_data.ts";
import type {
  TransactionDataPayload,
  TransactionDataType,
} from "./transaction_data.ts";

export type { ProofCredential } from "./types.ts";

type CredentialParams = {
  sdjwt: SdJwt;
  claims: Record<string, unknown>;
};

type ProofCredentialV1Params = {
  given_name?: string;
  family_name?: string;
  birth_date?: string;
  is_over_18?: boolean;
  is_over_21?: boolean;
  is_over_65?: boolean;
  is_national_us?: boolean;
} & CredentialParams;

type DefaultProofCredentialParams = {
  vct?: string;
} & CredentialParams;

// An organization issues credentials under its own issuer URL, which is Proof's
// credential issuer followed by this path and the organization's ID.
const ORGANIZATION_ISSUER = /^https:\/\/[^/?#]+\/organizations\/([\w-]+)$/;

abstract class Credential implements ProofCredential {
  private readonly sdjwt: SdJwt;
  private readonly claims: Record<string, unknown>;

  protected constructor({ sdjwt, claims }: CredentialParams) {
    this.sdjwt = sdjwt;
    this.claims = claims;
  }

  abstract credentialType(): CredentialType;
  abstract format(): Format;

  public getClaims(): Record<string, unknown> {
    return this.claims;
  }

  public getSDJWT(): SdJwt {
    return this.sdjwt;
  }

  public getNonce(): string | undefined {
    return this.sdjwt.kbJwt?.payload?.nonce;
  }

  public getIssuingOrganizationId(): string | undefined {
    const iss = this.claims["iss"];
    return typeof iss === "string"
      ? ORGANIZATION_ISSUER.exec(iss)?.[1]
      : undefined;
  }

  public getTransactionData<T extends TransactionDataType>(
    type: T,
  ): TransactionDataPayload<T> | undefined {
    const payload: Record<string, unknown> | undefined =
      this.sdjwt.kbJwt?.payload;
    return payload?.[TX_DATA_CLAIM[type]] as
      TransactionDataPayload<T> | undefined;
  }

  public toJSON(): Record<string, unknown> {
    return {
      credentialType: this.credentialType(),
      format: this.format(),
      nonce: this.getNonce(),
    };
  }
}

export class ProofCredentialV1 extends Credential {
  public readonly givenName: string | undefined;
  public readonly familyName: string | undefined;
  public readonly birthDate: string | undefined;
  public readonly isOver18: boolean | undefined;
  public readonly isOver21: boolean | undefined;
  public readonly isOver65: boolean | undefined;
  public readonly isNationalUS: boolean | undefined;

  constructor(params: ProofCredentialV1Params) {
    super(params);
    this.givenName = params.given_name;
    this.familyName = params.family_name;
    this.birthDate = params.birth_date;
    this.isOver18 = params.is_over_18;
    this.isOver21 = params.is_over_21;
    this.isOver65 = params.is_over_65;
    this.isNationalUS = params.is_national_us;
  }

  public credentialType(): CredentialType {
    return "ProofCredentialV1";
  }

  public format(): Format {
    return "dc+sd-jwt";
  }

  public override toJSON(): Record<string, unknown> {
    return {
      ...super.toJSON(),
      givenName: this.givenName,
      familyName: this.familyName,
      birthDate: this.birthDate,
      isOver18: this.isOver18,
      isOver21: this.isOver21,
      isOver65: this.isOver65,
      isNationalUS: this.isNationalUS,
    };
  }
}

/**
 * A credential an organization issues to one of its members, signed with the
 * organization's authenticity certificate.
 */
export class ProofOrganizationCredential extends Credential {
  constructor(params: CredentialParams) {
    super(params);
  }

  public get organizationId(): string | undefined {
    return this.organizationClaim("id");
  }

  public get legalName(): string | undefined {
    return this.organizationClaim("legal_name");
  }

  private organizationClaim(name: string): string | undefined {
    const organization = this.getClaims()["organization"];
    if (typeof organization !== "object" || organization === null) {
      return undefined;
    }
    const value = (organization as Record<string, unknown>)[name];
    return typeof value === "string" ? value : undefined;
  }

  public credentialType(): CredentialType {
    return "ProofOrganizationCredential";
  }

  public format(): Format {
    return "dc+sd-jwt";
  }

  public override toJSON(): Record<string, unknown> {
    return {
      ...super.toJSON(),
      organizationId: this.organizationId,
      legalName: this.legalName,
    };
  }
}

export class DefaultProofCredential extends Credential {
  public readonly vct: string | undefined;

  constructor(params: DefaultProofCredentialParams) {
    super(params);
    this.vct = params.vct;
  }

  public credentialType(): CredentialType {
    return "Default";
  }

  public format(): Format {
    return "dc+sd-jwt";
  }

  public override toJSON(): Record<string, unknown> {
    return { ...super.toJSON(), vct: this.vct, claims: this.getClaims() };
  }
}

// this definition is a compile time guard, `satisfies` fails typecheck if a `CredentialType` has no class
const _CREDENTIAL_CLASSES = {
  ProofCredentialV1,
  ProofOrganizationCredential,
  Default: DefaultProofCredential,
} satisfies Record<CredentialType, unknown>;
