"use client";

import { useEffect, useState } from "react";
import { Button, Empty, Field } from "./ui";
import { ApiError, requestLink } from "@/lib/store";

/** Seconds a guest waits before asking for another link to the same email. */
const RESEND_SECONDS = 60;

// When each email may ask again. Kept outside the component so closing and
// reopening the log-in popup doesn't reset the wait.
const readyAt = new Map<string, number>();

/** Seconds left before this email may ask again; 0 when it can. Ticks every second. */
function useWait(email: string) {
  const [now, setNow] = useState(() => Date.now());
  const until = readyAt.get(email) ?? 0;
  const left = Math.max(0, Math.ceil((until - now) / 1000));
  useEffect(() => {
    if (until <= Date.now()) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [until]);
  return { left, restart: () => setNow(Date.now()) };
}

const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

/** Passwordless login: the guest's booking email gets a one-time sign-in link. */
export default function SignIn() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [devLink, setDevLink] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const clean = email.trim().toLowerCase();
  const wait = useWait(clean);

  async function send() {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) return setError(true);
    if (wait.left > 0) return;
    setBusy(true);
    setFailed(null);
    try {
      setDevLink((await requestLink(clean)).devLink);
      readyAt.set(clean, Date.now() + RESEND_SECONDS * 1000);
      setSent(true);
    } catch (err) {
      if (err instanceof ApiError && err.retryAfter) {
        readyAt.set(clean, Date.now() + err.retryAfter * 1000);
      }
      setFailed(err instanceof Error ? err.message : "We couldn't send the link.");
    } finally {
      wait.restart();
      setBusy(false);
    }
  }

  if (sent) {
    return (
      <Empty
        icon="mail"
        title="Check your inbox"
        body={`If ${clean} has a booking with us, a sign-in link is on its way. It can take a minute to arrive, so check your spam folder too. The link works once.`}
        action={
          <div className="space-y-3">
            {devLink && (
              <a
                href={devLink}
                className="flex h-14 w-full items-center justify-center rounded-2xl bg-brand px-5 text-[15px] font-medium text-white"
              >
                Development: open the sign-in link
              </a>
            )}
            {failed && (
              <p role="alert" className="text-[13px] text-danger">
                {failed}
              </p>
            )}
            <Button variant="secondary" disabled={busy || wait.left > 0} onClick={send}>
              {busy
                ? "Sending…"
                : wait.left > 0
                  ? `Send a new link in ${clock(wait.left)}`
                  : "Send a new link"}
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                setSent(false);
                setFailed(null);
              }}
            >
              Use a different email
            </Button>
          </div>
        }
      />
    );
  }

  return (
    <form
      noValidate
      className="rise px-5 pt-8"
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
    >
      <h1 className="font-serif text-[34px] leading-tight">Log in</h1>
      <p className="mt-2 text-[14px] leading-relaxed text-muted">
        Enter the email you booked with and we&rsquo;ll send a secure sign-in link. No password
        to remember.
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
            setError(false);
            setFailed(null);
          }}
          error={error ? "Enter a valid email address." : undefined}
        />
        {failed && (
          <p role="alert" className="text-[13px] text-danger">
            {failed}
          </p>
        )}
        <Button type="submit" disabled={busy || wait.left > 0}>
          {busy
            ? "Sending…"
            : wait.left > 0
              ? `Send a new link in ${clock(wait.left)}`
              : "Email me a sign-in link"}
        </Button>
      </div>
      <p className="mt-8 text-center text-[13px] text-muted">
        Booked on Agoda, Trip.com or another site? Use the email on that booking.
      </p>
    </form>
  );
}
