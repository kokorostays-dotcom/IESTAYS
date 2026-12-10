import "server-only";
import { randomBytes } from "node:crypto";
import { createServerClient } from "@supabase/ssr";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { findStaff } from "./bookings";
import { db } from "./db";
import { HttpError, notConnected } from "./errors";
import { mailConfigured, sendMail } from "./mail";

// Sign-in is Supabase Auth. Guests and staff are the same kind of Supabase
// user; what makes someone staff is a row in the staff table. The two sessions
// are kept in separate cookies, so a staff member can also be signed in as a
// guest in the same browser.

export type StaffUser = { email: string; name: string; role: "Administrator" | "Property staff" };
type Kind = "guest" | "staff";

const CLIENT = "kokoro_client";
const secure = process.env.NODE_ENV === "production";
export const isDev = process.env.NODE_ENV !== "production";

function env() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publishable =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url) throw notConnected("NEXT_PUBLIC_SUPABASE_URL");
  if (!publishable) throw notConnected("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY");
  return { url, publishable };
}

/** A Supabase client whose session lives in this browser's cookies. */
async function sessionClient(kind: Kind): Promise<SupabaseClient> {
  const { url, publishable } = env();
  const jar = await cookies();
  return createServerClient(url, publishable, {
    cookieOptions: { name: `kokoro-${kind}` },
    cookies: {
      getAll: () => jar.getAll(),
      setAll: (list) => {
        // The browser never reads these, so scripts on the page can't either.
        for (const c of list) {
          jar.set(c.name, c.value, { ...c.options, httpOnly: true, secure, sameSite: "lax" });
        }
      },
    },
  });
}

/**
 * Supabase limits how many emails it sends (very few an hour on its built-in
 * mailer). Say so plainly instead of a generic failure.
 */
/** How long a guest waits before asking for another sign-in link. */
export const RESEND_SECONDS = 60;

function emailError(error: { status?: number; code?: string; message?: string }): Error {
  const limited =
    error.status === 429 || /rate_limit/.test(error.code ?? "") || /rate limit/i.test(error.message ?? "");
  if (!limited) return error as Error;
  // One email address can ask again after a short wait ("...only request this after 42 seconds").
  const wait = Number(/after (\d+) seconds?/i.exec(error.message ?? "")?.[1]);
  if (wait > 0) {
    return new HttpError(
      429,
      "email_wait",
      `We've just sent you a link. You can ask for another in ${wait} seconds.`,
      wait,
    );
  }
  return new HttpError(
    429,
    "email_rate_limited",
    "We've sent a lot of sign-in emails in the last hour. Check your inbox and spam folder for the last link, or try again in a few minutes.",
    RESEND_SECONDS,
  );
}

const globalForAuth = globalThis as unknown as {
  kokoroAdmin?: SupabaseClient;
  kokoroPublic?: SupabaseClient;
};
const stateless = { auth: { persistSession: false, autoRefreshToken: false } };

/** Full-access client for managing users. Uses the secret key; server only. */
function adminClient(): SupabaseClient {
  const secret = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret) throw notConnected("SUPABASE_SECRET_KEY");
  return (globalForAuth.kokoroAdmin ??= createClient(env().url, secret, stateless));
}

/** Session-less client for emails whose links may be opened on any device. */
function publicClient(): SupabaseClient {
  const { url, publishable } = env();
  return (globalForAuth.kokoroPublic ??= createClient(url, publishable, stateless));
}

async function sessionEmail(kind: Kind): Promise<string | null> {
  const { data } = await (await sessionClient(kind)).auth.getUser();
  return data.user?.email?.toLowerCase() ?? null;
}

async function endSession(kind: Kind) {
  await (await sessionClient(kind)).auth.signOut({ scope: "local" });
}

/* ---------- Guests ---------- */

export const getGuestEmail = () => sessionEmail("guest");
export const endGuestSession = () => endSession("guest");

/** A one-time sign-in token for this email, creating the Supabase user if needed. */
async function guestToken(email: string) {
  const admin = adminClient().auth.admin;
  // Returning guests already have an account; only create one when needed.
  let link = await admin.generateLink({ type: "magiclink", email });
  if (link.error) {
    const created = await admin.createUser({ email, email_confirm: true });
    if (created.error && created.error.code !== "email_exists") throw created.error;
    link = await admin.generateLink({ type: "magiclink", email });
  }
  if (link.error) throw link.error;
  return {
    hash: link.data.properties.hashed_token,
    type: link.data.properties.verification_type,
    code: link.data.properties.email_otp,
  };
}

/** Signs this browser in from a one-time token. False if it is used up or expired. */
export async function verifyGuestToken(hash: string, type: string): Promise<boolean> {
  const { error } = await (await sessionClient("guest")).auth.verifyOtp({ token_hash: hash, type });
  return !error;
}

/** Signs this browser in from the code in the sign-in email. False if wrong or expired. */
export async function verifyGuestCode(email: string, code: string): Promise<boolean> {
  const { error } = await (await sessionClient("guest")).auth.verifyOtp({
    email,
    token: code,
    type: "email",
  });
  return !error;
}

/** Finishes a sign-in started in this same browser by an emailed link. */
export async function exchangeGuestCode(code: string): Promise<boolean> {
  const { error } = await (await sessionClient("guest")).auth.exchangeCodeForSession(code);
  return !error;
}

/** Signs the guest in straight after they book, with no email round trip. */
export async function startGuestSession(email: string) {
  const token = await guestToken(email);
  if (!(await verifyGuestToken(token.hash, token.type))) {
    throw new Error("Supabase did not accept the sign-in token it just issued.");
  }
}

const SIGN_IN_SUBJECT = "Your Kokoro sign-in link";

/** Refuses a second sign-in email to the same address within RESEND_SECONDS. */
async function assertCanResend(email: string) {
  const [last] = await db()<{ wait: number }[]>`
    select ceil(extract(epoch from created_at + make_interval(secs => ${RESEND_SECONDS}) - now()))::int as wait
    from outbox where recipient = ${email} and subject = ${SIGN_IN_SUBJECT}
    order by id desc limit 1`;
  if (last && last.wait > 0) {
    throw new HttpError(
      429,
      "email_wait",
      `We've just sent you a link. You can ask for another in ${last.wait} seconds.`,
      last.wait,
    );
  }
}

/**
 * Sends the guest a sign-in email with a link and a 6-digit code. With SMTP
 * set up the app sends it itself, so the link works on any device and only the
 * one-minute wait applies. Without it, Supabase's own mailer sends a link.
 * In development the link is returned instead of emailed.
 */
export async function sendGuestLink(email: string, origin: string): Promise<string | null> {
  await assertCanResend(email);
  const landing = `${origin}/api/auth/verify`;
  if (isDev || mailConfigured()) {
    const token = await guestToken(email);
    const link = `${landing}?token_hash=${encodeURIComponent(token.hash)}&type=${token.type}`;
    if (isDev && !mailConfigured()) return link;
    await sendMail(
      email,
      SIGN_IN_SUBJECT,
      [
        "Tap the link below to sign in to your stay. It works once and expires in an hour.",
        "",
        link,
        "",
        `Or enter this code on the sign-in screen: ${token.code}`,
        "",
        "If you didn't ask to sign in, you can ignore this email.",
      ].join("\n"),
      signInHtml(link, token.code),
    );
  } else {
    const { error } = await (await sessionClient("guest")).auth.signInWithOtp({
      email,
      options: { shouldCreateUser: true, emailRedirectTo: landing },
    });
    if (error) throw emailError(error);
  }
  await db()`insert into outbox (recipient, subject, body) values (${email}, ${SIGN_IN_SUBJECT}, ${"Sign-in email sent."})`;
  return null;
}

const signInHtml = (link: string, code: string) => `<!doctype html>
<div style="font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;max-width:440px;margin:0 auto;padding:32px 24px;color:#2b241f">
  <p style="font-size:13px;letter-spacing:.3em;margin:0 0 28px">KOKORO</p>
  <h1 style="font-size:22px;font-weight:500;margin:0 0 12px">Sign in to your stay</h1>
  <p style="font-size:15px;line-height:1.5;margin:0 0 24px">Tap the button to sign in. It works once and expires in an hour.</p>
  <a href="${link}" style="display:inline-block;background:#5a4636;color:#fff;text-decoration:none;padding:14px 28px;border-radius:12px;font-size:15px">Sign in</a>
  <p style="font-size:15px;line-height:1.5;margin:28px 0 8px">Or enter this code on the sign-in screen:</p>
  <p style="font-size:30px;letter-spacing:.25em;font-weight:600;margin:0 0 28px">${code}</p>
  <p style="font-size:13px;color:#8a7f76;margin:0">If you didn't ask to sign in, you can ignore this email.</p>
</div>`;

/* ---------- Staff ---------- */

export async function getStaff(): Promise<StaffUser | null> {
  const email = await sessionEmail("staff");
  return email ? findStaff(email) : null;
}

export const endStaffSession = () => endSession("staff");

const badCredentials = () =>
  new HttpError(401, "bad_credentials", "That email and password don't match a staff account.");

export async function staffSignIn(email: string, password: string) {
  // Same message for an unknown email, a wrong password and a non-staff account.
  if (!(await findStaff(email))) throw badCredentials();
  const { error } = await (await sessionClient("staff")).auth.signInWithPassword({ email, password });
  if (error) throw badCredentials();
}

const setPasswordUrl = (origin: string) => `${origin}/admin/set-password`;

/**
 * Emails a link for choosing a password: an invitation for someone new, a
 * reset for someone who already has a Supabase account (a past guest, say).
 */
export async function sendStaffInvite(email: string, origin: string) {
  const redirectTo = setPasswordUrl(origin);
  const invited = await adminClient().auth.admin.inviteUserByEmail(email, { redirectTo });
  if (!invited.error) return;
  if (invited.error.code !== "email_exists") throw emailError(invited.error);
  const reset = await publicClient().auth.resetPasswordForEmail(email, { redirectTo });
  if (reset.error) throw emailError(reset.error);
}

export async function sendStaffReset(email: string, origin: string) {
  const { error } = await publicClient().auth.resetPasswordForEmail(email, {
    redirectTo: setPasswordUrl(origin),
  });
  if (error) throw emailError(error);
}

/**
 * Sets a staff member's password using the access token from their invitation
 * or reset link, then signs them in.
 */
export async function setStaffPassword(accessToken: string, password: string) {
  const admin = adminClient().auth;
  const { data } = await admin.getUser(accessToken);
  const email = data.user?.email?.toLowerCase();
  if (!data.user || !email || !(await findStaff(email))) {
    throw new HttpError(
      401,
      "link_expired",
      "This link has expired or isn't for a staff account. Ask an administrator for a new one.",
    );
  }
  const updated = await admin.admin.updateUserById(data.user.id, { password });
  if (updated.error) {
    throw new HttpError(400, "weak_password", updated.error.message);
  }
  await staffSignIn(email, password);
}

/* ---------- Shared ---------- */

/** Anonymous browser id, so a guest's own hold never blocks their retry. */
export async function clientId(): Promise<string> {
  const jar = await cookies();
  const existing = jar.get(CLIENT)?.value;
  if (existing) return existing;
  const id = randomBytes(32).toString("base64url");
  jar.set(CLIENT, id, { httpOnly: true, sameSite: "lax", secure, path: "/", maxAge: 30 * 86_400 });
  return id;
}

/**
 * Booking emails (confirmations, cancellations): kept in the outbox table,
 * and sent from the business mailbox once SMTP is set up.
 */
export async function sendEmail(recipient: string, subject: string, body: string) {
  await db()`insert into outbox (recipient, subject, body) values (${recipient}, ${subject}, ${body})`;
  if (mailConfigured()) await sendMail(recipient, subject, body);
}
