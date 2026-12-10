"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import { Button, Empty, Field } from "./ui";
import { ApiError, bookingLogin, requestLink, verifyCode } from "@/lib/store";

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

/** True when an old or used link sent the guest back here. */
const useExpiredLink = () =>
  useSyncExternalStore(
    () => () => {},
    () => new URLSearchParams(window.location.search).has("expired"),
    () => false,
  );

const clock = (s: number) =>
  `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

/**
 * Guest log-in. Normally instant with email plus booking reference; a guest
 * who has lost the reference can have a one-time link emailed instead.
 */
export default function SignIn() {
  const [byEmail, setByEmail] = useState(false);
  const [ref, setRef] = useState("");
  const [refError, setRefError] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [devLink, setDevLink] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const clean = email.trim().toLowerCase();
  const wait = useWait(clean);
  const expiredLink = useExpiredLink();
  const router = useRouter();
  const [code, setCode] = useState("");
  const [withCode, setWithCode] = useState(false);
  const [checking, setChecking] = useState(false);
  const [codeError, setCodeError] = useState<string | null>(null);

  async function confirmCode() {
    const digits = code.replace(/\D/g, "");
    if (digits.length < 6)
      return setCodeError("Enter the 6-digit code from the email.");
    setChecking(true);
    setCodeError(null);
    try {
      await verifyCode(clean, digits);
      router.push("/stays");
    } catch (err) {
      setCodeError(
        err instanceof Error ? err.message : "That code didn't work.",
      );
      setChecking(false);
    }
  }

  async function logIn() {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) return setError(true);
    if (!ref.trim()) return setRefError("Enter your booking reference.");
    setBusy(true);
    setFailed(null);
    try {
      await bookingLogin(clean, ref.trim());
      router.push("/stays");
    } catch (err) {
      setFailed(err instanceof Error ? err.message : "We couldn't log you in.");
      setBusy(false);
    }
  }

  async function send() {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) return setError(true);
    if (wait.left > 0) return;
    setBusy(true);
    setFailed(null);
    try {
      const sent = await requestLink(clean);
      setDevLink(sent.devLink);
      setWithCode(sent.withCode);
      readyAt.set(clean, Date.now() + RESEND_SECONDS * 1000);
      setSent(true);
    } catch (err) {
      if (err instanceof ApiError && err.retryAfter) {
        readyAt.set(clean, Date.now() + err.retryAfter * 1000);
      }
      setFailed(
        err instanceof Error ? err.message : "We couldn't send the link.",
      );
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
        body={`If ${clean} has a booking with us, ${withCode ? "an email with a sign-in link and a 6-digit code" : "a sign-in link"} is on its way. It can take a minute to arrive, so check your spam folder too.`}
        action={
          <div className="space-y-3">
            {withCode && (
              <form
                noValidate
                className="space-y-3 pb-3 text-left"
                onSubmit={(e) => {
                  e.preventDefault();
                  void confirmCode();
                }}
              >
                <Field
                  label="Code from the email"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  placeholder="123456"
                  maxLength={10}
                  value={code}
                  onChange={(e) => {
                    setCode(e.target.value);
                    setCodeError(null);
                  }}
                  error={codeError ?? undefined}
                />
                <Button type="submit" disabled={checking}>
                  {checking ? "Signing in…" : "Sign in"}
                </Button>
              </form>
            )}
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
            <Button
              variant="secondary"
              disabled={busy || wait.left > 0}
              onClick={send}
            >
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
        void (byEmail ? send() : logIn());
      }}
    >
      <h1 className="font-serif text-[34px] leading-tight">Log in</h1>
      <p className="mt-2 text-[14px] leading-relaxed text-muted">
        {byEmail
          ? "Enter the email you booked with and we\u2019ll send a secure sign-in link."
          : "Enter the email you booked with and your booking reference. No password needed."}
      </p>
      {expiredLink && (
        <p
          role="status"
          className="mt-5 rounded-2xl bg-brand-soft px-4 py-3 text-[14px] leading-relaxed"
        >
          That sign-in link has expired or was already used. Each new email
          replaces the last one, so use the latest email, or send yourself a new
          link below.
        </p>
      )}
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
        {!byEmail && (
          <Field
            label="Booking reference"
            autoCapitalize="characters"
            autoComplete="off"
            placeholder="KKR-1A2B3C"
            value={ref}
            onChange={(e) => {
              setRef(e.target.value);
              setRefError(null);
              setFailed(null);
            }}
            hint="It's on your booking confirmation."
            error={refError ?? undefined}
          />
        )}
        {failed && (
          <p role="alert" className="text-[13px] text-danger">
            {failed}
          </p>
        )}
        {byEmail ? (
          <Button type="submit" disabled={busy || wait.left > 0}>
            {busy
              ? "Sending…"
              : wait.left > 0
                ? `Send a new link in ${clock(wait.left)}`
                : "Email me a sign-in link"}
          </Button>
        ) : (
          <Button type="submit" disabled={busy}>
            {busy ? "Logging in…" : "Log in"}
          </Button>
        )}
        <Button
          variant="ghost"
          onClick={() => {
            setByEmail(!byEmail);
            setFailed(null);
          }}
        >
          {byEmail
            ? "I have my booking reference"
            : "Lost your reference? Email me a link"}
        </Button>
      </div>
      <p className="mt-8 text-center text-[13px] text-muted">
        Booked on Agoda, Trip.com or another site? Use the email on that
        booking.
      </p>
    </form>
  );
}
