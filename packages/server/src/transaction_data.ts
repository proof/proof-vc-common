import {
  DEFAULT_CREDENTIAL_ID,
  type CredentialID,
} from "@proof.com/proof-vc-common";

export const TX_DATA_TYPE = {
  WIRE_INSTRUCTIONS:
    "urn:proof:params:vc:transaction-data:wire-instructions:v1",
  PAYMENT_MANDATE: "urn:proof:params:vc:transaction-data:payment-mandate:v1",
  PAYMENT_ITEMIZED: "urn:proof:params:vc:transaction-data:payment-itemized:v1",
  SESSION_DATA: "urn:proof:params:vc:transaction-data:session-data",
  MPP_PAYMENT_CHALLENGE:
    "urn:proof:params:vc:transaction-data:mpp-payment-challenge:v1",
} as const;

export type TransactionDataType =
  (typeof TX_DATA_TYPE)[keyof typeof TX_DATA_TYPE];

export const TX_DATA_CLAIM = {
  [TX_DATA_TYPE.WIRE_INSTRUCTIONS]: "wire_instructions_v1",
  [TX_DATA_TYPE.PAYMENT_MANDATE]: "payment_mandate_v1",
  [TX_DATA_TYPE.PAYMENT_ITEMIZED]: "payment_itemized_v1",
  [TX_DATA_TYPE.SESSION_DATA]: "session_data",
  [TX_DATA_TYPE.MPP_PAYMENT_CHALLENGE]: "mpp_payment_challenge_v1",
} as const satisfies Record<TransactionDataType, string>;

export type TransactionDataOptions = {
  /**
   * The credential that signs the transaction data. It must be the credential
   * the request's scope asks for. Defaults to `proof_id_default`.
   */
  credentialId?: CredentialID;
};

function credentialIds(options?: TransactionDataOptions): readonly string[] {
  return [options?.credentialId ?? DEFAULT_CREDENTIAL_ID];
}

export type WireInstructionsPayload = {
  recipient: {
    institution_name: string;
    routing_number: string;
    account_number: string;
    individual_name?: string;
    website?: string;
  };
  source: {
    individual_name: string;
    account_number: string;
    routing_number: string;
    institution_name?: string;
  };
  amount: number;
  currency: string;
  memo?: string;
};

export type PaymentMandatePayload = {
  payment_instrument: {
    type: string;
    id: string;
    description?: string;
  };
  payee: {
    name: string;
    id?: string;
    website?: string;
  };
  prompt_summary: string;
  amount: number;
  currency: string;
};

export type PaymentItemizedItem = {
  quantity: number;
  unit_cost: number;
  label: string;
};

export type PaymentItemizedPayload = {
  currency: string;
  items: PaymentItemizedItem[];
  title?: string;
  description?: string;
};

export type SessionDataPayload = {
  ip_address: string;
  device_id?: string;
};

export type MppPaymentChallengePayload = {
  challenge_id: string;
  realm: string;
  method: string;
  intent: string;
  amount: string;
  currency: string;
  recipient: string;
  expires?: string;
};

type Envelope<T extends string, P> = {
  type: T;
  credential_ids: readonly string[];
  payload: P;
};

export type WireInstructionsTransactionData = Envelope<
  typeof TX_DATA_TYPE.WIRE_INSTRUCTIONS,
  WireInstructionsPayload
>;
export type PaymentMandateTransactionData = Envelope<
  typeof TX_DATA_TYPE.PAYMENT_MANDATE,
  PaymentMandatePayload
>;
export type PaymentItemizedTransactionData = Envelope<
  typeof TX_DATA_TYPE.PAYMENT_ITEMIZED,
  PaymentItemizedPayload
>;
export type SessionDataTransactionData = Envelope<
  typeof TX_DATA_TYPE.SESSION_DATA,
  SessionDataPayload
>;

export type MppPaymentChallengeTransactionData = Envelope<
  typeof TX_DATA_TYPE.MPP_PAYMENT_CHALLENGE,
  MppPaymentChallengePayload
>;

export type TransactionData =
  | WireInstructionsTransactionData
  | PaymentMandateTransactionData
  | PaymentItemizedTransactionData
  | SessionDataTransactionData
  | MppPaymentChallengeTransactionData;

export type TransactionDataPayload<T extends TransactionDataType> = Extract<
  TransactionData,
  { type: T }
>["payload"];

export const transactionData = {
  wireInstructions(
    payload: WireInstructionsPayload,
    options?: TransactionDataOptions,
  ): WireInstructionsTransactionData {
    return {
      type: TX_DATA_TYPE.WIRE_INSTRUCTIONS,
      credential_ids: credentialIds(options),
      payload,
    };
  },
  paymentMandate(
    payload: PaymentMandatePayload,
    options?: TransactionDataOptions,
  ): PaymentMandateTransactionData {
    return {
      type: TX_DATA_TYPE.PAYMENT_MANDATE,
      credential_ids: credentialIds(options),
      payload,
    };
  },
  paymentItemized(
    payload: PaymentItemizedPayload,
    options?: TransactionDataOptions,
  ): PaymentItemizedTransactionData {
    return {
      type: TX_DATA_TYPE.PAYMENT_ITEMIZED,
      credential_ids: credentialIds(options),
      payload,
    };
  },
  sessionData(
    payload: SessionDataPayload,
    options?: TransactionDataOptions,
  ): SessionDataTransactionData {
    return {
      type: TX_DATA_TYPE.SESSION_DATA,
      credential_ids: credentialIds(options),
      payload,
    };
  },
  mppPaymentChallenge(
    {
      challenge_id,
      realm,
      method,
      intent,
      amount,
      currency,
      recipient,
      expires,
    }: MppPaymentChallengePayload,
    options?: TransactionDataOptions,
  ): MppPaymentChallengeTransactionData {
    return {
      type: TX_DATA_TYPE.MPP_PAYMENT_CHALLENGE,
      credential_ids: credentialIds(options),
      payload: {
        challenge_id,
        realm,
        method,
        intent,
        amount,
        currency,
        recipient,
        ...(expires !== undefined && { expires }),
      },
    };
  },
} as const;

function base64UrlEncode(s: string): string {
  const bytes = new TextEncoder().encode(s);
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

export function encodeTransactionData(data: TransactionData): string {
  return base64UrlEncode(JSON.stringify(data));
}
