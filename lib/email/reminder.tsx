/**
 * Reminder email (T064, FR-027) — the same plain-HTML-and-Resend shape as
 * lib/email/invite.tsx, with the same palette (plaster ground, espresso ink,
 * cedar accent) and the same brand-first font stack.
 *
 * WHICH NOTIFICATIONS GET AN EMAIL, AND WHY NOT ALL OF THEM.
 *
 * An inbox is a scarce resource; an in-app notification is not. Everything the
 * cron announces lands in the notification centre either way, and only the
 * deadlines somebody would want to be interrupted about are mirrored to email:
 *
 *   * `rent_due`, `lease_ending`, `warranty_expiring`, `appliance_aging` —
 *     dated facts about money and cover, each announced once per fact by the
 *     dedupe key, so the ceiling is a handful of emails a month per property;
 *   * `maintenance_emergency` — the one thing in HomeOS that is genuinely
 *     urgent, and the one a landlord would not forgive us for burying.
 *
 * `task_due` is deliberately NOT emailed. It fires for every open task on its
 * due date, which for anyone using the tasks list properly is a daily email
 * that says what the app already says — the fastest way to teach someone to
 * filter HomeOS to a folder they never open. Chat is not emailed either: a
 * message has its own live channel and its own unread badge (T055), and mail is
 * the wrong medium for a conversation.
 *
 * Degrades in dev exactly as the invite does: with no RESEND_API_KEY,
 * `sendReminderEmail` reports `{ sent: false }` and nothing anywhere breaks —
 * the notification row has already landed and IS the notification.
 */
import { Resend } from "resend";

/** The notification types worth an interruption. See the header note. */
export const EMAILED_NOTIFICATION_TYPES = [
  "rent_due",
  "lease_ending",
  "warranty_expiring",
  "appliance_aging",
  "maintenance_emergency",
] as const;

export type EmailedNotificationType =
  (typeof EMAILED_NOTIFICATION_TYPES)[number];

export function isEmailedNotificationType(type: string): boolean {
  return (EMAILED_NOTIFICATION_TYPES as readonly string[]).includes(type);
}

export interface ReminderEmailItem {
  type: string;
  title: string;
  body?: string | null;
  /** In-app path — turned into an absolute URL for the button. */
  linkPath?: string | null;
}

export interface ReminderEmailInput {
  to: string;
  /** How to greet them; omitted when the profile carries no name. */
  name?: string | null;
  items: ReminderEmailItem[];
  /** Absolute site origin, no trailing slash (getSiteUrl()). */
  siteUrl: string;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/** A left-hand rule in the colour of the thing being announced. */
const ACCENTS: Record<string, string> = {
  rent_due: "#2f5d50",
  lease_ending: "#c2410c",
  warranty_expiring: "#c9a227",
  appliance_aging: "#6b6455",
  maintenance_emergency: "#c2410c",
};

/**
 * The subject line. One item names itself; several are counted, because a
 * subject that lists three deadlines is a subject nobody finishes reading.
 */
export function reminderEmailSubject(items: ReminderEmailItem[]): string {
  if (items.length === 0) return "HomeOS";
  if (items.length === 1) return items[0].title;
  return `${items.length} things to look at on HomeOS`;
}

/** Inline-styled HTML that renders acceptably in every mail client. */
export function renderReminderEmailHtml(input: ReminderEmailInput): string {
  const site = input.siteUrl.replace(/\/+$/, "");
  const greeting = input.name?.trim()
    ? `Hello ${escapeHtml(input.name.trim())},`
    : "Hello,";

  const rows = input.items
    .map((item) => {
      const accent = ACCENTS[item.type] ?? "#2f5d50";
      const body = item.body?.trim()
        ? `<div style="font-size:14px;line-height:1.5;color:#5c5344;padding-top:4px;">${escapeHtml(item.body.trim())}</div>`
        : "";
      const link = item.linkPath
        ? `<div style="padding-top:6px;"><a href="${escapeHtml(`${site}${item.linkPath}`)}" style="font-size:13px;color:#2f5d50;text-decoration:underline;">Open in HomeOS</a></div>`
        : "";
      return `<tr><td style="padding:0 0 16px 0;">
        <div style="border-left:3px solid ${accent};padding-left:12px;">
          <div style="font-size:16px;font-weight:600;color:#221b14;">${escapeHtml(item.title)}</div>
          ${body}
          ${link}
        </div>
      </td></tr>`;
    })
    .join("");

  return `<!doctype html>
<html>
  <body style="margin:0;padding:32px 16px;background:#faf7f1;color:#221b14;font-family:'Schibsted Grotesk','Helvetica Neue',Helvetica,Arial,sans-serif;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
      <tr><td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#ffffff;border-radius:12px;padding:32px;">
          <tr><td style="font-size:18px;font-weight:700;padding-bottom:16px;">Home<span style="color:#2f5d50;">OS</span></td></tr>
          <tr><td style="font-size:15px;line-height:1.5;color:#5c5344;padding-bottom:20px;">
            ${greeting} here is what is coming up.
          </td></tr>
          ${rows}
          <tr><td style="padding-top:8px;">
            <a href="${escapeHtml(`${site}/notifications`)}" style="display:inline-block;background:#2f5d50;color:#ffffff;text-decoration:none;font-size:15px;font-weight:600;padding:12px 24px;border-radius:8px;">Open HomeOS</a>
          </td></tr>
          <tr><td style="font-size:13px;line-height:1.5;color:#8a8071;padding-top:24px;">
            You are getting this because you own or manage a property on HomeOS,
            or because it concerns your tenancy. Everything here is also in your
            notification centre.
          </td></tr>
        </table>
      </td></tr>
    </table>
  </body>
</html>`;
}

export interface SendReminderResult {
  sent: boolean;
  error?: string;
}

export async function sendReminderEmail(
  input: ReminderEmailInput,
): Promise<SendReminderResult> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    return { sent: false, error: "RESEND_API_KEY is not configured" };
  }
  if (input.items.length === 0) {
    return { sent: false, error: "Nothing to send" };
  }

  try {
    const resend = new Resend(apiKey);
    const from = process.env.RESEND_FROM ?? "HomeOS <onboarding@resend.dev>";
    const { error } = await resend.emails.send({
      from,
      to: input.to,
      subject: reminderEmailSubject(input.items),
      html: renderReminderEmailHtml(input),
    });
    if (error) return { sent: false, error: error.message };
    return { sent: true };
  } catch (cause) {
    return {
      sent: false,
      error: cause instanceof Error ? cause.message : "Unknown email error",
    };
  }
}
