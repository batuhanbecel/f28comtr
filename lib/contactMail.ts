import nodemailer from 'nodemailer';

const DEFAULT_TO = 'info@f28.com.tr';

export interface ContactPayload {
  name: string;
  email: string;
  subject: string;
  message: string;
}

function getSmtpConfig() {
  const user = process.env.CONTACT_SMTP_USER?.trim();
  const pass = process.env.CONTACT_SMTP_PASS?.trim();
  const to = process.env.CONTACT_TO?.trim() || DEFAULT_TO;

  if (!user || !pass) {
    throw new Error('CONTACT_SMTP_USER and CONTACT_SMTP_PASS must be set');
  }

  return { user, pass, to };
}

/** True when CONTACT_SMTP_USER and CONTACT_SMTP_PASS are both set (names only, never values). */
export function isSmtpConfigured(): boolean {
  return Boolean(process.env.CONTACT_SMTP_USER?.trim() && process.env.CONTACT_SMTP_PASS?.trim());
}

/** The shared Gmail SMTP transport (CONTACT_SMTP_* env); throws when not configured. */
export function createMailTransport() {
  const { user, pass } = getSmtpConfig();
  return {
    user,
    transport: nodemailer.createTransport({
      host: 'smtp.gmail.com',
      port: 587,
      secure: false,
      auth: { user, pass },
    }),
  };
}

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
  /** Display name of the sender; the address is always CONTACT_SMTP_USER. */
  fromName?: string;
}

/** Sends one message through the shared transport (used by the admin password reset). */
export async function sendMail(message: MailMessage): Promise<void> {
  const { user, transport } = createMailTransport();
  const fromName = (message.fromName ?? 'f/2.8').replace(/["\\\r\n]/g, '');
  await transport.sendMail({
    from: `"${fromName}" <${user}>`,
    to: message.to,
    subject: message.subject,
    text: message.text,
    ...(message.html ? { html: message.html } : {}),
  });
}

export function escapeHtml(value: string) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

export async function sendContactEmail(payload: ContactPayload) {
  const { to } = getSmtpConfig();
  const { user, transport } = createMailTransport();

  const { name, email, subject, message } = payload;
  const safeName = escapeHtml(name);
  const safeEmail = escapeHtml(email);
  const safeSubject = escapeHtml(subject);
  const safeMessage = escapeHtml(message).replaceAll('\n', '<br />');

  await transport.sendMail({
    from: `"f/2.8 Contact" <${user}>`,
    to,
    replyTo: email,
    subject: `[f/2.8] ${subject}`,
    text: `Name: ${name}\nEmail: ${email}\nSubject: ${subject}\n\n${message}`,
    html: `<p><strong>Name:</strong> ${safeName}</p><p><strong>Email:</strong> ${safeEmail}</p><p><strong>Subject:</strong> ${safeSubject}</p><p><strong>Message:</strong></p><p>${safeMessage}</p>`,
  });
}
