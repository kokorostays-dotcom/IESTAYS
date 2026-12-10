import { setTimeout as sleep } from "node:timers/promises";
import { startGuestSession } from "@/lib/server/auth";
import { hasBooking, HttpError, isEmail } from "@/lib/server/bookings";
import { need, route } from "@/lib/server/http";

/**
 * Instant guest log-in with just the booking email: no password, no code,
 * nothing emailed. Note that anyone who knows a guest's email can open their
 * stay, door code included.
 */
export const POST = route(async (b) => {
  const email = need(isEmail(b.email) && b.email.trim().toLowerCase(), "Enter a valid email address.");
  if (!(await hasBooking(email))) {
    // A short pause slows down anyone trying lots of addresses.
    await sleep(800);
    throw new HttpError(
      404,
      "no_match",
      "We couldn't find a booking with that email. Use the email you booked with.",
    );
  }
  await startGuestSession(email);
  return { ok: true };
});
