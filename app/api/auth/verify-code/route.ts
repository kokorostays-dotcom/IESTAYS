import { verifyGuestCode } from "@/lib/server/auth";
import { HttpError, isEmail } from "@/lib/server/bookings";
import { need, route } from "@/lib/server/http";

/** Signs a guest in with the 6-digit code from their sign-in email. */
export const POST = route(async (b) => {
  const email = need(isEmail(b.email) && b.email.trim().toLowerCase(), "Enter a valid email address.");
  const code = need(
    typeof b.code === "string" && /^\d{6,10}$/.test(b.code.replace(/\s/g, "")) && b.code.replace(/\s/g, ""),
    "Enter the code from the email.",
  );
  if (!(await verifyGuestCode(email, code))) {
    throw new HttpError(
      400,
      "bad_code",
      "That code is wrong or has expired. Check the latest email, or send a new link.",
    );
  }
  return { ok: true };
});
