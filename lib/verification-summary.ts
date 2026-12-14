
export type VerificationStatus = "passed" | "failed" | "running";

export interface VerificationSummary {
  status: VerificationStatus;
  message: string;
  timestamp: Date;
}

export function buildVerificationSummary(status: VerificationStatus, message: string): VerificationSummary {
  return {
    status,
    message,
    timestamp: new Date()
  };
}
