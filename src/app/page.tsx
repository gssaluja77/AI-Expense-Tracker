import type { Metadata } from "next";
import Link from "next/link";
import { SITE_DESCRIPTION, SITE_NAME, SITE_URL } from "@/lib/site";
import { TrackFlowLogo } from "@/components/brand/TrackFlowLogo";
import { redirect } from "next/navigation";
import {
  Sparkles,
  ScanText,
  Mail,
  Repeat,
  MessageSquareText,
  PieChart,
} from "lucide-react";
import { auth } from "@/lib/auth/config";
import { ThemeToggle } from "@/components/ThemeToggle";

const features = [
  {
    icon: Mail,
    title: "Adds expenses for you",
    body: "Connect your Gmail and card payments, UPI payments and receipts are added automatically.",
  },
  {
    icon: Sparkles,
    title: "Just type it",
    body: "Write “Spent 500 on dinner with the team” and we fill in the rest.",
  },
  {
    icon: ScanText,
    title: "Snap a receipt",
    body: "Take a photo and we read the shop, the items and the total.",
  },
  {
    icon: Repeat,
    title: "Know your subscriptions",
    body: "See everything you pay for regularly, and get a reminder before the next charge.",
  },
  {
    icon: PieChart,
    title: "Stay within budget",
    body: "Set a limit for food, shopping or anything else. We tell you when you're getting close.",
  },
  {
    icon: MessageSquareText,
    title: "Ask about your money",
    body: "“How much did I spend on food last month?” Ask, and get a straight answer.",
  },
];

export const metadata: Metadata = { alternates: { canonical: "/" } };

/** Tells search engines what this is. */
const structuredData = {
  "@context": "https://schema.org",
  "@type": "WebApplication",
  name: SITE_NAME,
  url: SITE_URL,
  description: SITE_DESCRIPTION,
  applicationCategory: "FinanceApplication",
  operatingSystem: "Any",
  offers: { "@type": "Offer", price: "0", priceCurrency: "INR" },
};

export default async function Home() {
  const session = await auth();
  if (session?.user) {
    redirect("/dashboard");
  }

  return (
    <div className="relative mx-auto max-w-6xl px-6 pb-10 pt-8">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }} />
      <header className="flex items-center justify-between">
        <Link href="/" className="flex items-center gap-2 font-semibold">
          <TrackFlowLogo size={36} className="shrink-0" />
          <span className="text-lg tracking-tight">TrackFlow</span>
        </Link>
        <div className="flex items-center gap-3">
          <ThemeToggle />
          <Link
            href="/login"
            className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-700"
          >
            Sign in
          </Link>
        </div>
      </header>

      <main>
      <section className="mt-16 text-center">
        <p className="text-sm font-semibold uppercase tracking-widest text-brand-600 dark:text-brand-400">
          TrackFlow
        </p>
        <h1 className="mt-3 text-4xl font-bold tracking-tight sm:text-6xl">
          Your expenses, on autopilot.
        </h1>
        <p className="mx-auto mt-5 max-w-2xl text-lg text-slate-600 dark:text-slate-300">
          See where your money goes without writing it all down. TrackFlow picks up
          your spending, keeps an eye on your bills and subscriptions, and answers
          your questions.
        </p>
        <div className="mt-8 flex items-center justify-center">
          <Link
            href="/login"
            className="rounded-xl bg-brand-600 px-6 py-3 font-semibold text-white shadow-lg shadow-brand-600/30 transition hover:bg-brand-700"
          >
            Get started
          </Link>
        </div>
      </section>

      <section aria-label="What TrackFlow does" className="mt-20 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {features.map(({ icon: Icon, title, body }) => (
          <div
            key={title}
            className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm transition hover:shadow-md dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-brand-50 text-brand-600 dark:bg-brand-950 dark:text-brand-300">
              <Icon className="h-5 w-5" />
            </div>
            <h2 className="mt-4 text-lg font-semibold">{title}</h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">{body}</p>
          </div>
        ))}
      </section>
      </main>

      <footer className="mt-16 border-t border-slate-200 pt-6 text-center text-sm text-slate-600 dark:border-slate-800 dark:text-slate-400">
        <p>&copy; {new Date().getFullYear()} TrackFlow</p>
        <p className="mt-2 flex justify-center gap-5">
          <Link href="/privacy" className="underline underline-offset-2 hover:text-slate-900 dark:hover:text-slate-100">Privacy</Link>
          <Link href="/data-deletion" className="underline underline-offset-2 hover:text-slate-900 dark:hover:text-slate-100">Delete your data</Link>
        </p>
      </footer>
    </div>
  );
}

