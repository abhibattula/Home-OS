/**
 * Invitation email (T023, FR-003). Plain HTML template + Resend delivery.
 *
 * Degrades in dev: when RESEND_API_KEY is absent, sendInviteEmail reports
 * `{ sent: false }` and the caller surfaces the invite URL as a copyable
 * "dev invite link" instead — the flow never depends on email delivery.
 */
import { Resend } from "resend";

export interface InviteEmailInput {
  to: string;
  propertyName: string;
  role: string;
  invitedByName: string | null;
  inviteUrl: string;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/** Inline-styled HTML that renders acceptably in every mail client. */
export function renderInviteEmailHtml(input: InviteEmailInput): string {
  const property = escapeHtml(input.propertyName);
  const role = escapeHtml(input.role);
  const inviter = input.invitedByName
    ? escapeHtml(input.invitedByName)
    : "Someone";
  const url = escapeHtml(input.inviteUrl);

  return `<!doctype html>
<html>
  <body style="margin:0;padding:32px 16px;background:#faf7f1;color:#221b14;font-family:'Schibsted Grotesk','Helvetica Neue',Helvetica,Arial,sans-serif;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
      <tr><td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#ffffff;border-radius:12px;padding:32px;">
          <tr><td style="font-size:18px;font-weight:700;padding-bottom:16px;">Home<span style="color:#2f5d50;">OS</span></td></tr>
          <tr><td style="font-size:22px;font-weight:700;padding-bottom:8px;">You're invited to ${property}</td></tr>
          <tr><td style="font-size:15px;line-height:1.5;color:#5c5344;padding-bottom:24px;">
            ${inviter} invited you to join <strong>${property}</strong> on HomeOS as a <strong>${role}</strong>.
            Accept the invitation to see everything that's shared with you.
          </td></tr>
          <tr><td style="padding-bottom:24px;">
            <a href="${url}" style="display:inline-block;background:#2f5d50;color:#ffffff;text-decoration:none;font-size:15px;font-weight:600;padding:12px 24px;border-radius:8px;">Accept invitation</a>
          </td></tr>
          <tr><td style="font-size:13px;line-height:1.5;color:#8a8071;">
            Or paste this link into your browser:<br />
            <a href="${url}" style="color:#2f5d50;word-break:break-all;">${url}</a><br /><br />
            This invitation is single-use and expires automatically. If you weren't expecting it, you can ignore this email.
          </td></tr>
        </table>
      </td></tr>
    </table>
  </body>
</html>`;
}

export interface SendInviteResult {
  sent: boolean;
  error?: string;
}

export async function sendInviteEmail(
  input: InviteEmailInput,
): Promise<SendInviteResult> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    return { sent: false, error: "RESEND_API_KEY is not configured" };
  }

  try {
    const resend = new Resend(apiKey);
    const from = process.env.RESEND_FROM ?? "HomeOS <onboarding@resend.dev>";
    const { error } = await resend.emails.send({
      from,
      to: input.to,
      subject: `You're invited to ${input.propertyName} on HomeOS`,
      html: renderInviteEmailHtml(input),
    });
    if (error) {
      return { sent: false, error: error.message };
    }
    return { sent: true };
  } catch (cause) {
    return {
      sent: false,
      error: cause instanceof Error ? cause.message : "Unknown email error",
    };
  }
}
