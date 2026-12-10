"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Field } from "./ui";
import { emailLogin } from "@/lib/store";

/** "Find my booking": type the booking email and the stay opens. No log-in step. */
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
      setError(err instanceof Error ? err.message : "We couldn't find that booking.");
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
      <h1 className="font-serif text-[34px] leading-tight">Find my booking</h1>
      <p className="mt-2 text-[14px] leading-relaxed text-muted">
        Type the email you booked with and your stay opens.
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
          {busy ? "Opening…" : "Show my stay"}
        </Button>
      </div>
    </form>
  );
}
