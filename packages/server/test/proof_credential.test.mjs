import { test } from "node:test";
import assert from "node:assert/strict";

import {
  ProofVCError,
  PROOF_CREDENTIAL_V1_VCT,
  PROOF_ORGANIZATION_CREDENTIAL_VCT,
  TX_DATA_TYPE,
} from "../dist/index.js";
import { getProofCredential } from "../dist/proof_credential_factory.js";

const sdjwtWith = (claims) => ({ getClaims: async () => claims });

test("maps is_national.us onto isNationalUS", async () => {
  const credential = await getProofCredential(
    sdjwtWith({
      vct: PROOF_CREDENTIAL_V1_VCT,
      age_equal_or_over: { 18: true },
      is_national: { us: true },
    }),
  );

  assert.equal(credential.isNationalUS, true);
  assert.equal(credential.isOver18, true);
  assert.equal(credential.givenName, undefined);
  assert.equal(credential.familyName, undefined);
});

test("exposes birth_date as the ISO string it was issued with", async () => {
  const credential = await getProofCredential(
    sdjwtWith({ vct: PROOF_CREDENTIAL_V1_VCT, birth_date: "1990-05-06" }),
  );

  assert.equal(credential.birthDate, "1990-05-06");
  assert.equal("dateOfBirth" in credential, false);
});

test("JSON serialization exposes the public accessors and never the SD-JWT", async () => {
  const sdjwt = {
    getClaims: async () => ({
      vct: PROOF_CREDENTIAL_V1_VCT,
      given_name: "Frodo",
      birth_date: "1990-05-06",
      age_equal_or_over: { 18: true },
    }),
    kbJwt: { payload: { nonce: "n-1" } },
  };
  const credential = await getProofCredential(sdjwt);

  assert.deepEqual(JSON.parse(JSON.stringify(credential)), {
    credentialType: "ProofCredentialV1",
    format: "dc+sd-jwt",
    nonce: "n-1",
    givenName: "Frodo",
    birthDate: "1990-05-06",
    isOver18: true,
  });
  assert.equal(JSON.stringify(credential).includes("kbJwt"), false);
});

test("getIssuingOrganizationId reads the organization from the issuer", async () => {
  const credential = await getProofCredential(
    sdjwtWith({
      vct: PROOF_ORGANIZATION_CREDENTIAL_VCT,
      iss: "https://api.fairfax.proof.com/organizations/ord36658n",
    }),
  );

  assert.equal(credential.getIssuingOrganizationId(), "ord36658n");
});

test("an organization credential reads its properties from the claims", async () => {
  const credential = await getProofCredential(
    sdjwtWith({
      vct: PROOF_ORGANIZATION_CREDENTIAL_VCT,
      iss: "https://api.fairfax.proof.com/organizations/ord36658n",
      organization: { id: "ord36658n", legal_name: "Acme Wire Co" },
    }),
  );

  assert.equal(credential.organizationId, "ord36658n");
  assert.equal(credential.legalName, "Acme Wire Co");
  assert.deepEqual(JSON.parse(JSON.stringify(credential)), {
    credentialType: "ProofOrganizationCredential",
    format: "dc+sd-jwt",
    organizationId: "ord36658n",
    legalName: "Acme Wire Co",
  });
});

test("an organization credential without disclosed claims has undefined properties", async () => {
  const credential = await getProofCredential(
    sdjwtWith({
      vct: PROOF_ORGANIZATION_CREDENTIAL_VCT,
      iss: "https://api.fairfax.proof.com/organizations/ord36658n",
    }),
  );

  assert.equal(credential.organizationId, undefined);
  assert.equal(credential.legalName, undefined);
});

test("an organization credential that an organization did not issue is rejected", async () => {
  await assert.rejects(
    getProofCredential(
      sdjwtWith({
        vct: PROOF_ORGANIZATION_CREDENTIAL_VCT,
        iss: "https://api.fairfax.proof.com",
      }),
    ),
    (error) =>
      error instanceof ProofVCError && error.code === "verification_failed",
  );
});

test("getIssuingOrganizationId is undefined when an organization did not issue the credential", async () => {
  for (const iss of [
    "https://api.fairfax.proof.com",
    "https://api.fairfax.proof.com/organizations/",
    "https://api.fairfax.proof.com/organizations/ord36658n/extra",
    "https://api.fairfax.proof.com/other/organizations/ord36658n",
    undefined,
    42,
  ]) {
    const credential = await getProofCredential(
      sdjwtWith({ vct: PROOF_CREDENTIAL_V1_VCT, iss }),
    );

    assert.equal(credential.getIssuingOrganizationId(), undefined);
  }
});

test("an unknown vct serializes its type, vct and claims", async () => {
  const claims = { vct: "https://example.com/other", foo: "bar" };
  const credential = await getProofCredential(sdjwtWith(claims));

  assert.deepEqual(JSON.parse(JSON.stringify(credential)), {
    credentialType: "Default",
    format: "dc+sd-jwt",
    vct: "https://example.com/other",
    claims,
  });
});

test("leaves isNationalUS undefined when is_national is absent", async () => {
  const credential = await getProofCredential(
    sdjwtWith({
      vct: PROOF_CREDENTIAL_V1_VCT,
      given_name: "Frodo",
      age_equal_or_over: { 18: true },
    }),
  );

  assert.equal(credential.isNationalUS, undefined);
  assert.equal(credential.givenName, "Frodo");
});

test("getTransactionData reads the KB-JWT claim of the transaction data type", async () => {
  const challenge = { challenge_id: "x7Tg2pLqR9mKvNwY3hBcZa", amount: "12.50" };
  const credential = await getProofCredential({
    getClaims: async () => ({ vct: PROOF_CREDENTIAL_V1_VCT }),
    kbJwt: { payload: { nonce: "n-1", mpp_payment_challenge_v1: challenge } },
  });

  assert.deepEqual(
    credential.getTransactionData(TX_DATA_TYPE.MPP_PAYMENT_CHALLENGE),
    challenge,
  );
  assert.equal(
    credential.getTransactionData(TX_DATA_TYPE.PAYMENT_ITEMIZED),
    undefined,
  );
});

test("getTransactionData returns undefined without a KB-JWT", async () => {
  const credential = await getProofCredential(
    sdjwtWith({ vct: PROOF_CREDENTIAL_V1_VCT }),
  );

  assert.equal(
    credential.getTransactionData(TX_DATA_TYPE.MPP_PAYMENT_CHALLENGE),
    undefined,
  );
});
