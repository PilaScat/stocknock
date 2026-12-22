export interface Notification {
  title: string;
  body: string;
  path?: string;
}

export const FAILURE_KINDS = ["refused", "silent", "gone", "unsent"] as const;
export type FailureKind = (typeof FAILURE_KINDS)[number];

export interface Failure {
  kind: FailureKind;
  error: string;
}

export type SendResult = { ok: true } | ({ ok: false } & Failure);
