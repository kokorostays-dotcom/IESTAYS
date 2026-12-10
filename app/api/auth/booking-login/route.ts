import { setTimeout as sleep } from "node:timers/promises";
import { startGuestSession } from "@/lib/server/auth";
import { HttpError, isEmail } from "@/lib/server/bookings";
import { db } from "@/lib/server/db";
import { need, route } from "@/lib/server/http";

/**
 * Instant log-in with the booking email plus the booking reference, like an
 * airline's "manage booking". Nothing is emailed. The reference is what keeps
 * a stranger who only knows someone's email out of their stay and door code.
 */
export const POST = route(async (b) => {
  const email = need(
    isEmail(b.email) && b.email.trim().toLowerCase(),
    "Enter a valid email address.",
  );
  // Accept "kkr-f8c72a", "F8C72A" or "KKR F8C72A".
  const raw =
    typeof b.ref === "string"
      ? b.ref.toUpperCase().replace(/[^A-Z0-9]/g, "")
      : "";
  const ref = need(
    /^(KKR)?[0-9A-F]{6}$/.test(raw) && `KKR-${raw.slice(-6)}`,
    "Enter your booking reference, like KKR-1A2B3C.",
  );
  const [found] =
    await db()`select 1 from bookings where email = ${email} and ref = ${ref} limit 1`;
  if (!found) {
    // A short pause makes guessing references slow.
    await sleep(800);
    throw new HttpError(
      404,
      "no_match",
      "We couldn't find a booking with that email and reference. Check both and try again.",
    );
  }
  await startGuestSession(email);
  return { ok: true };
});
