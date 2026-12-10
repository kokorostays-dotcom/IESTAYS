"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Field } from "./ui";
import { emailLogin } from "@/lib/store";

/** Guest log-in: type the booking email and you're in. */
export default function SignIn() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const clean = email.trim().toLowerCase();

  async function logIn() {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) return setError("Enter a valid email address.");
    setBusy(true);
    setError(null);
    try {
      await emailLogin(clean);
      router.push("/stays");
    } catch (err) {
      setError(err instanceof Error ? err.message : "We couldn't log you in.");
      setBusy(false);
    }
  }

  return (
    <form
      noValidate
      className="rise px-5 pt-8"
      onSubmit={(e) => {
        e.preventDefault();
        void logIn();
      }}
    >
      <h1 className="font-serif text-[34px] leading-tight">Log in</h1>
      <p className="mt-2 text-[14px] leading-relaxed text-muted">
        Enter the email you booked with to see your stay.
      </p>
      <div className="mt-6 space-y-4">
        <Field
          label="Email"
          type="email"
          inputMode="email"
          autoComplete="email"
          placeholder="you@example.com"
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            setError(null);
          }}
          error={error ?? undefined}
        />
        <Button type="submit" disabled={busy}>
          {busy ? "Logging in…" : "Log in"}
        </Button>
      </div>
    </form>
  );
}
