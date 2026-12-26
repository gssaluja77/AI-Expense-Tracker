import Link from "next/link";
import { SUPPORT_EMAIL } from "@/lib/site";
import { TrackFlowLogo } from "@/components/brand/TrackFlowLogo";
import type { Metadata } from "next";

export const metadata: Metadata = {
  alternates: { canonical: "/privacy" },
  title: "Privacy Policy",
  description: "TrackFlow privacy policy: how we collect, use, and protect your data.",
};

const LAST_UPDATED = "December 25, 2026";
const APP_NAME = "TrackFlow";
const CONTACT_EMAIL = SUPPORT_EMAIL;

export default function PrivacyPage() {
  return (
    <div className="min-h-dvh bg-white text-slate-900 dark:bg-slate-950 dark:text-slate-200">
      <header className="border-b border-slate-200 px-6 py-4 dark:border-slate-800">
        <Link href="/" className="inline-flex items-center gap-2 font-semibold">
          <TrackFlowLogo size={30} className="shrink-0" />
          <span className="text-lg tracking-tight">{APP_NAME}</span>
        </Link>
      </header>

      <main className="mx-auto max-w-3xl px-6 py-12">
        <h1 className="text-3xl font-bold">Privacy Policy</h1>
        <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
          Last updated: {LAST_UPDATED}
        </p>

        <Section title="1. Introduction">
          <p>
            Welcome to {APP_NAME}. We respect your privacy and are committed to
            protecting your personal data. This policy explains what information
            we collect when you use {APP_NAME}, how we use it, and your rights
            regarding that information.
          </p>
        </Section>

        <Section title="2. Information We Collect">
          <p>We collect the following categories of information:</p>
          <ul className="mt-3 list-disc space-y-2 pl-5">
            <li>
              <strong>Account information</strong>: your name, email address,
              and profile picture, obtained via Google or Facebook OAuth when
              you sign in.
            </li>
            <li>
              <strong>Financial data you enter</strong>: transactions,
              categories, amounts, merchants, dates, notes, and budget limits
              that you create within the app.
            </li>
            <li>
              <strong>Receipt images</strong>: photos or PDFs you upload for
              us to read. These are sent to Google Gemini for extraction and
              are not stored permanently on our servers.
            </li>
            <li>
              <strong>Push notification subscriptions</strong>: if you enable
              notifications, your browser&rsquo;s push endpoint and keys, so
              we can send you alerts. Turn them off any time in Settings.
            </li>
            <li>
              <strong>Split details</strong>: names (and amounts) of people
              you split expenses with, as you type them, and a phone number if you add one. We never
              contact them: reminders are sent by you, from your own apps.
            </li>
            <li>
              <strong>Usage data</strong>: basic interaction logs used to
              operate and improve the service (e.g. error traces).
            </li>
          </ul>
        </Section>

        <Section title="3. How We Use Your Information">
          <ul className="list-disc space-y-2 pl-5">
            <li>To authenticate you and maintain your session.</li>
            <li>To store and display your financial data to you.</li>
            <li>
              To power AI features: typing an expense in your own words and reading receipts
              (via Google Gemini API) and conversational queries over your own
              data.
            </li>
            <li>
              If you connect Gmail, to find transaction emails (card and UPI
              alerts, receipts, subscription renewals) and turn them into
              expense entries.
            </li>
            <li>To calculate spending summaries, budget progress, and trends.</li>
            <li>To improve the reliability and performance of the service.</li>
          </ul>
          <p className="mt-3">
            We do not sell, rent, or share your personal or financial data with
            third parties for advertising or marketing purposes.
          </p>
        </Section>

        <Section title="3a. Gmail Data">
          <p>
            Connecting Gmail is optional. When you connect it, {APP_NAME}{" "}
            requests the read-only <code>gmail.readonly</code> permission and:
          </p>
          <ul className="mt-3 list-disc space-y-2 pl-5">
            <li>
              searches only for emails that look like payments (debit alerts,
              receipts, invoices, renewals) and reads those to extract the
              amount, merchant, date and payment method;
            </li>
            <li>
              may send the text of those emails to the AI provider configured
              for this deployment (Google Gemini) solely to extract that data;
            </li>
            <li>
              stores the resulting transactions plus each processed email&rsquo;s
              sender, subject, date and a short snippet, never full emails or
              attachments;
            </li>
            <li>
              never sends, deletes, or modifies your email, and never uses Gmail
              data for advertising, profiling, or training AI models.
            </li>
          </ul>
          <p className="mt-3">
            {APP_NAME}&rsquo;s use of information received from Google APIs
            adheres to the{" "}
            <a
              href="https://developers.google.com/terms/api-services-user-data-policy"
              target="_blank"
              rel="noopener noreferrer"
              className="text-brand-600 underline dark:text-brand-400"
            >
              Google API Services User Data Policy
            </a>
            , including the Limited Use requirements. You can disconnect Gmail
            in Settings at any time, which revokes access immediately, or at{" "}
            <a
              href="https://myaccount.google.com/permissions"
              target="_blank"
              rel="noopener noreferrer"
              className="text-brand-600 underline dark:text-brand-400"
            >
              myaccount.google.com/permissions
            </a>
            .
          </p>
        </Section>

        <Section title="4. Third-Party Services">
          <p>
            {APP_NAME} integrates with the following third-party services to
            operate:
          </p>
          <ul className="mt-3 list-disc space-y-2 pl-5">
            <li>
              <strong>Google OAuth</strong>: for sign-in. Governed by{" "}
              <a
                href="https://policies.google.com/privacy"
                target="_blank"
                rel="noopener noreferrer"
                className="text-brand-600 underline dark:text-brand-400"
              >
                Google&rsquo;s Privacy Policy
              </a>
              .
            </li>
            <li>
              <strong>Facebook / Meta Login</strong>: for sign-in. Governed
              by{" "}
              <a
                href="https://www.facebook.com/privacy/policy/"
                target="_blank"
                rel="noopener noreferrer"
                className="text-brand-600 underline dark:text-brand-400"
              >
                Meta&rsquo;s Privacy Policy
              </a>
              .
            </li>
            <li>
              <strong>Google Gemini API</strong>: for AI-powered features.
              Receipt images and natural-language text are sent to Gemini for
              processing.
            </li>
            <li>
              <strong>MongoDB Atlas</strong>: cloud database where your data
              is stored securely.
            </li>
            <li>
              <strong>Vercel</strong>: hosting platform.
            </li>
          </ul>
        </Section>

        <Section title="5. Data Retention">
          <p>
            Your data is retained for as long as your account is active. You
            may request deletion of your account and all associated data at any
            time. See the{" "}
            <Link
              href="/data-deletion"
              className="text-brand-600 underline dark:text-brand-400"
            >
              Data Deletion
            </Link>{" "}
            page.
          </p>
        </Section>

        <Section title="6. Security">
          <p>
            We use industry-standard security practices including HTTPS
            encryption in transit, secure OAuth flows, and access controls on
            our database. No method of transmission or storage is 100% secure;
            we cannot guarantee absolute security.
          </p>
        </Section>

        <Section title="7. Children's Privacy">
          <p>
            {APP_NAME} is not directed at children under 13. We do not
            knowingly collect personal information from children.
          </p>
        </Section>

        <Section title="8. Changes to This Policy">
          <p>
            We may update this Privacy Policy from time to time. We will notify
            you of material changes by updating the &ldquo;Last updated&rdquo;
            date at the top of this page.
          </p>
        </Section>

        <Section title="9. Contact">
          <p>
            If you have questions about this policy or your data, contact us
            at{" "}
            <a
              href={`mailto:${CONTACT_EMAIL}`}
              className="text-brand-600 underline dark:text-brand-400"
            >
              {CONTACT_EMAIL}
            </a>
            .
          </p>
        </Section>
      </main>

      <footer className="border-t border-slate-200 px-6 py-6 text-center text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
        &copy; {new Date().getFullYear()} {APP_NAME}. All rights reserved.
        &nbsp;·&nbsp;
        <Link href="/data-deletion" className="underline hover:text-slate-700 dark:hover:text-slate-200">
          Data Deletion
        </Link>
      </footer>
    </div>
  );
}

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="mt-8">
      <h2 className="text-xl font-semibold">{title}</h2>
      <div className="mt-3 space-y-3 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
        {children}
      </div>
    </section>
  );
}

