export {
  verificationEmail,
  escapeHtml,
  TURAEN_EMAIL_LOGO_URL,
  TURAEN_SUPPORT_URL,
  TURAEN_FORGOT_PASSWORD_URL,
  TURAEN_TERMS_URL,
  TURAEN_PRIVACY_URL,
  TURAEN_COMPANY_ADDRESS,
  type VerificationEmailInput,
} from "./verification-email";

export {
  getResendClient,
  isResendConfigured,
  resolveFromEmail,
  DEFAULT_FROM_EMAIL,
} from "./mailer";
