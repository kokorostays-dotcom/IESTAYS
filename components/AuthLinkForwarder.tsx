"use client";

import { useEffect } from "react";

/**
 * Sign-in links from Supabase sometimes land on the wrong page. Staff
 * invitations and password resets go on to the page where the password is
 * chosen. Anything else, including a guest's expired link, goes to the guest
 * log-in: guests never set a password.
 */
export default function AuthLinkForwarder() {
  useEffect(() => {
    const { hash, pathname, search } = window.location;
    if (pathname.startsWith("/admin")) return;
    if (/[#&]type=(invite|recovery)\b/.test(hash) && /[#&]access_token=/.test(hash)) {
      window.location.replace(`/admin/set-password${hash}`);
    } else if (/[#&]error_code=/.test(hash)) {
      window.location.replace("/login?expired=1");
    } else if (pathname === "/" && /[?&]code=/.test(search)) {
      // A guest link that fell back to the home page: finish signing in.
      window.location.replace(`/api/auth/verify${search}`);
    }
  }, []);
  return null;
}
