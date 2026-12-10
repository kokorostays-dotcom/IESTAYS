"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Logo } from "./ui";
import { COMPANY } from "@/lib/data";
import { useAppState } from "@/lib/store";

const links = [
  { href: "/#stays", label: "Stays" },
  { href: "/saved", label: "Saved" },
  { href: "/#app", label: "Get the app" },
];

/** Desktop navigation. Phones use the tab bar instead. */
export default function SiteNav() {
  const { sessionEmail } = useAppState();
  const pathname = usePathname();

  if (pathname.startsWith("/admin")) return null;

  return (
    <>
      <div className="bg-ink px-5 py-2 text-center text-[12px] tracking-wide text-paper lg:px-10">
        {COMPANY.name} <span className="opacity-60">· UEN {COMPANY.uen}</span>
      </div>
      <header className="hidden h-[84px] items-center justify-between border-b border-line bg-paper px-10 lg:flex">
        <Logo />
        <nav aria-label="Main" className="flex items-center gap-8 text-[14px]">
          {links.map((l) => (
            <Link key={l.href} href={l.href} className="underline-offset-8 hover:underline">
              {l.label}
            </Link>
          ))}
          <Link href="/stays" className="underline-offset-8 hover:underline">
            My stay
          </Link>
          <AccountLink email={sessionEmail} />
        </nav>
      </header>
    </>
  );
}

/** The guest's initial, linking to their profile, once a stay is open on this device. */
export function AccountLink({ email }: { email: string | null }) {
  return email ? (
    <Link
      href="/profile"
      aria-label={`Profile for ${email}`}
      className="grid size-11 place-items-center rounded-full bg-brand text-[15px] font-medium text-white uppercase"
    >
      {email[0]}
    </Link>
  ) : null;
}
