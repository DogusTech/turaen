/**
 * Turaen transactional email templates.
 *
 * A single, Epic-Games-style verification layout drives every code email the
 * product sends (password reset today, email verification tomorrow). It is
 * intentionally table-based, inline-styled and dependency-free so Gmail,
 * Apple Mail, Outlook and the Gmail app all render the same crisp result.
 *
 * Theming: the template ships a Light Mode by default and an adaptive Dark Mode
 * via `<meta name="color-scheme">` + `@media (prefers-color-scheme: dark)` plus
 * the `[data-ogsc]` / `[data-ogsb]` hooks Outlook and some Gmail dark modes
 * use, so it renders white/light on light devices and deep near-black on dark
 * devices without any client-side script.
 */

export const TURAEN_EMAIL_LOGO_URL = "https://turaen.com/icon.png";
export const TURAEN_SUPPORT_URL = "https://turaen.com/support";
export const TURAEN_FORGOT_PASSWORD_URL = "https://turaen.com/forgot-password";
export const TURAEN_TERMS_URL = "https://turaen.com/terms-of-service";
export const TURAEN_PRIVACY_URL = "https://turaen.com/privacy-policy";
export const TURAEN_COMPANY_ADDRESS =
  "131 Continental Dr, Suite 305, Newark, DE, United States, 19713";

export type VerificationEmailInput = {
  /** The 6-digit verification code to display in the code card. */
  code: string;
  /** Headline shown under the logo (e.g. "Password Reset Verification"). */
  title?: string;
  /** Optional preheader text for the inbox preview line. */
  preheader?: string;
};

/**
 * Renders the shared Turaen verification email. Returns `subject`, `html` and a
 * plain-text fallback so every mail client renders the code legibly.
 */
export function verificationEmail({
  code,
  title = "Password Reset Verification",
  preheader = "Use this 6-digit code to verify your email address.",
}: VerificationEmailInput): { subject: string; html: string; text: string } {
  const subject = `Turaen — ${title}`;

  const text = [
    "Turaen",
    "",
    title,
    "",
    "Hi,",
    "Please use this 6-digit code to verify your email address and reset your password.",
    "",
    `    ${code}`,
    "",
    "Code will expire in 10 minutes.",
    "",
    "Code expired? Request a new code at " + TURAEN_FORGOT_PASSWORD_URL + ".",
    `If you're having issues with verification, please contact Turaen Support (${TURAEN_SUPPORT_URL}). If you did not make this request, you can ignore this email.`,
    "",
    "Thank you,",
    "The Turaen team",
    "",
    "---",
    "© 2026 Aeternexus, Inc. All rights reserved. Turaen and the Turaen logo are trademarks of Aeternexus, Inc.",
    TURAEN_COMPANY_ADDRESS,
    `Terms of Service (${TURAEN_TERMS_URL}) | Privacy Policy (${TURAEN_PRIVACY_URL}) | Support (${TURAEN_SUPPORT_URL})`,
  ].join("\n");

  const html = renderHtml({ code, title, preheader });

  return { subject, html, text };
}

/** Minimal HTML escaping for the few interpolated values (title, code). */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function renderHtml({ code, title, preheader }: Required<VerificationEmailInput>): string {
  return `<!doctype html>
<html lang="en" dir="ltr">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="x-apple-disable-message-reformatting">
  <meta name="color-scheme" content="light dark">
  <meta name="supported-color-schemes" content="light dark">
  <title>${escapeHtml(title)}</title>
  <style>
    :root { color-scheme: light dark; supported-color-schemes: light dark; }

    /* Base (Light Mode). */
    body { margin:0; padding:0; background:#f4f4f5; }
    .ta-wrap { background:#f4f4f5; }
    .ta-card { background:#ffffff; border-color:#e4e4e7; }
    .ta-title { color:#0b0b0e; }
    .ta-text { color:#3f3f46; }
    .ta-muted { color:#71717a; }
    .ta-code-card { background:#f3f4f6; border-color:#e4e4e7; }
    .ta-code { color:#0b0b0e; }
    .ta-code-sub { color:#71717a; }
    .ta-divider { border-color:#e4e4e7; }
    .ta-foot { color:#a1a1aa; }
    .ta-foot a { color:#52525b; }

    a { text-decoration:none; }

    /* Adaptive Dark Mode (modern clients). */
    @media (prefers-color-scheme: dark) {
      body, .ta-wrap { background:#0b0b0e !important; }
      .ta-card { background:#16161c !important; border-color:#26262e !important; }
      .ta-title { color:#f4f4f6 !important; }
      .ta-text { color:#c7c7d1 !important; }
      .ta-muted { color:#8b8b9a !important; }
      .ta-code-card { background:#16161c !important; border-color:#33333d !important; }
      .ta-code { color:#f4f4f6 !important; }
      .ta-code-sub { color:#8b8b9a !important; }
      .ta-divider { border-color:#26262e !important; }
      .ta-foot { color:#6b6b78 !important; }
      .ta-foot a { color:#a1a1aa !important; }
    }

    /* Outlook.com / Gmail dark-mode hooks. */
    [data-ogsc] body, [data-ogsc] .ta-wrap, [data-ogsb] body, [data-ogsb] .ta-wrap { background:#0b0b0e !important; }
    [data-ogsc] .ta-card, [data-ogsb] .ta-card { background:#16161c !important; border-color:#26262e !important; }
    [data-ogsc] .ta-title { color:#f4f4f6 !important; }
    [data-ogsc] .ta-text { color:#c7c7d1 !important; }
    [data-ogsc] .ta-muted { color:#8b8b9a !important; }
    [data-ogsc] .ta-code-card, [data-ogsb] .ta-code-card { background:#16161c !important; border-color:#33333d !important; }
    [data-ogsc] .ta-code, [data-ogsb] .ta-code { color:#f4f4f6 !important; }
    [data-ogsc] .ta-code-sub { color:#8b8b9a !important; }
    [data-ogsc] .ta-divider { border-color:#26262e !important; }
    [data-ogsc] .ta-foot { color:#6b6b78 !important; }
    [data-ogsc] .ta-foot a { color:#a1a1aa !important; }
  </style>
</head>
<body style="margin:0;padding:0;background:#f4f4f5;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(preheader)}</div>
  <table role="presentation" class="ta-wrap" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f4f4f5;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" class="ta-card" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:520px;background:#ffffff;border:1px solid #e4e4e7;border-radius:16px;">
          <tr>
            <td align="center" style="padding:36px 40px 8px;">
              <img src="${TURAEN_EMAIL_LOGO_URL}" width="132" height="36" alt="Turaen" style="display:block;width:132px;max-width:132px;height:auto;border:0;outline:none;text-decoration:none;">
            </td>
          </tr>
          <tr>
            <td style="padding:16px 40px 0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
              <h1 class="ta-title" style="margin:0;font-size:22px;line-height:1.3;font-weight:700;color:#0b0b0e;">${escapeHtml(title)}</h1>
              <p class="ta-text" style="margin:18px 0 0;font-size:15px;line-height:1.6;color:#3f3f46;">Hi,</p>
              <p class="ta-text" style="margin:8px 0 0;font-size:15px;line-height:1.6;color:#3f3f46;">Please use this 6-digit code to verify your email address and reset your password.</p>
            </td>
          </tr>
          <tr>
            <td style="padding:24px 40px 0;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="ta-code-card" style="background:#f3f4f6;border:1px solid #e4e4e7;border-radius:12px;">
                <tr>
                  <td align="center" style="padding:22px 16px;font-family:'SFMono-Regular',ui-monospace,Menlo,Consolas,monospace;">
                    <div class="ta-code" style="font-size:34px;line-height:1.2;font-weight:700;letter-spacing:6px;color:#0b0b0e;">${escapeHtml(code)}</div>
                    <div class="ta-code-sub" style="margin-top:10px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:13px;color:#71717a;">Code will expire in 10 minutes.</div>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:20px 40px 0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
              <p class="ta-muted" style="margin:0;font-size:13px;line-height:1.6;color:#71717a;">Code expired? Request a new code at <a href="${TURAEN_FORGOT_PASSWORD_URL}" class="ta-muted" style="color:#71717a;text-decoration:underline;">${TURAEN_FORGOT_PASSWORD_URL}</a>.</p>
              <p class="ta-muted" style="margin:10px 0 0;font-size:13px;line-height:1.6;color:#71717a;">If you&rsquo;re having issues with verification, please contact <a href="${TURAEN_SUPPORT_URL}" class="ta-muted" style="color:#71717a;text-decoration:underline;">Turaen Support</a>. If you did not make this request, you can ignore this email.</p>
            </td>
          </tr>
          <tr>
            <td style="padding:20px 40px 32px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
              <p class="ta-text" style="margin:0;font-size:15px;line-height:1.6;color:#3f3f46;">Thank you,</p>
              <p class="ta-text" style="margin:4px 0 0;font-size:15px;line-height:1.6;color:#3f3f46;">The Turaen team</p>
            </td>
          </tr>
          <tr>
            <td style="padding:0 40px;"><hr class="ta-divider" style="border:none;border-top:1px solid #e4e4e7;margin:0;"></td>
          </tr>
          <tr>
            <td align="center" style="padding:24px 40px 8px;">
              <img src="${TURAEN_EMAIL_LOGO_URL}" width="96" height="26" alt="Turaen" style="display:block;width:96px;max-width:96px;height:auto;border:0;outline:none;text-decoration:none;opacity:0.9;">
            </td>
          </tr>
          <tr>
            <td align="center" style="padding:8px 40px 34px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
              <p class="ta-foot" style="margin:0;font-size:11px;line-height:1.7;color:#a1a1aa;">&copy; 2026 Aeternexus, Inc. All rights reserved. Turaen and the Turaen logo are trademarks of Aeternexus, Inc.</p>
              <p class="ta-foot" style="margin:6px 0 0;font-size:11px;line-height:1.7;color:#a1a1aa;">${escapeHtml(TURAEN_COMPANY_ADDRESS)}</p>
              <p class="ta-foot" style="margin:10px 0 0;font-size:11px;line-height:1.7;color:#a1a1aa;">
                <a href="${TURAEN_TERMS_URL}" class="ta-foot" style="color:#52525b;text-decoration:underline;">Terms of Service</a>
                &nbsp;|&nbsp;
                <a href="${TURAEN_PRIVACY_URL}" class="ta-foot" style="color:#52525b;text-decoration:underline;">Privacy Policy</a>
                &nbsp;|&nbsp;
                <a href="${TURAEN_SUPPORT_URL}" class="ta-foot" style="color:#52525b;text-decoration:underline;">Support</a>
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

