import "server-only";
import nodemailer, { type Transporter } from "nodemailer";

// Emails go out through the business's own mailbox (Gmail by default) when
// SMTP_USER and SMTP_PASS are set. That avoids Supabase's built-in mailer,
// which only sends a couple of emails an hour.

export const mailConfigured = () => !!(process.env.SMTP_USER && process.env.SMTP_PASS);

const globalForMail = globalThis as unknown as { kokoroMail?: Transporter };

function transport(): Transporter {
  const port = Number(process.env.SMTP_PORT ?? 465);
  return (globalForMail.kokoroMail ??= nodemailer.createTransport({
    host: process.env.SMTP_HOST ?? "smtp.gmail.com",
    port,
    secure: port === 465,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
  }));
}

export async function sendMail(to: string, subject: string, text: string, html?: string) {
  const name = process.env.MAIL_FROM_NAME ?? "Kokoro Hospitality";
  const address = process.env.MAIL_FROM ?? process.env.SMTP_USER!;
  await transport().sendMail({ from: { name, address }, to, subject, text, html });
}
