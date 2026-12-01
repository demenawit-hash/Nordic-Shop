import { getEnv } from "@/lib/env";
import { log } from "@/lib/logger";

export type EmailAttachment = { filename: string; content: Buffer | Uint8Array; contentType?: string };
export type EmailMessage = { to: string; subject: string; html: string; text: string; attachments?: EmailAttachment[] };

export interface EmailProvider {
  readonly name: string;
  send(msg: EmailMessage): Promise<void>;
}

class ConsoleEmailProvider implements EmailProvider {
  readonly name = "console";
  readonly sent: EmailMessage[] = [];
  async send(msg: EmailMessage) {
    this.sent.push(msg);
    log.info("email_console", { to: msg.to, subject: msg.subject, text: msg.text, attachments: msg.attachments?.map((a) => a.filename) });
  }
}

class ResendEmailProvider implements EmailProvider {
  readonly name = "resend";
  async send(msg: EmailMessage) {
    const env = getEnv();
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: env.EMAIL_FROM,
        to: [msg.to],
        subject: msg.subject,
        html: msg.html,
        text: msg.text,
        reply_to: env.SUPPORT_EMAIL,
        ...(msg.attachments?.length
          ? { attachments: msg.attachments.map((a) => ({ filename: a.filename, content: Buffer.from(a.content).toString("base64"), ...(a.contentType ? { content_type: a.contentType } : {}) })) }
          : {}),
      }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(`Resend HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
  }
}

let instance: EmailProvider | null = null;

export function getEmail(): EmailProvider {
  if (!instance) instance = getEnv().EMAIL_PROVIDER === "resend" ? new ResendEmailProvider() : new ConsoleEmailProvider();
  return instance;
}

export function setEmailForTesting(p: EmailProvider | null) {
  instance = p;
}

/** Email failures are logged, never thrown into business flows. */
export async function sendSafely(msg: EmailMessage): Promise<boolean> {
  try {
    await getEmail().send(msg);
    return true;
  } catch (err) {
    log.error("email_send_failed", { subject: msg.subject, err });
    return false;
  }
}
