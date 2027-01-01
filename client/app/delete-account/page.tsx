"use client";
// App plan item 9 (2026-12-12): Google Play asks for a web page where someone can ask to delete their account and
// data without the app. This says how, in the order to try them, and what deleting removes, consistently with the
// Privacy Policy's "Deleting your data" (the contact is the one it gives for deletion requests). It needs no sign-in
// and reads nothing stored. Wording waits for the owner's approval.
import Link from "next/link";
import { useTheme } from "../../contexts/ThemeContext";
import { DELETE_PAGE } from "../../lib/deleteAccountText";
import { backward } from "../../lib/words";
import InPickedLanguage from "../../components/InPickedLanguage";

const SERIF: React.CSSProperties = { fontFamily: "Spectral, Georgia, serif" };
const CONTACT = "mmrad1998@gmail.com"; // the Privacy Policy's contact; page.test.tsx keeps the two the same

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  const T = useTheme();
  return (
    <section>
      <h2 className="text-base font-semibold mb-3" style={{ ...SERIF, color: T.text }}>{title}</h2>
      <div className="text-sm leading-relaxed space-y-3" style={{ color: T.mute }}>{children}</div>
    </section>
  );
}

/** In French and Arabic, its translation (lib/legal/text.ts). */
export default function DeleteAccountPage() {
  return <InPickedLanguage page="deletion"><InEnglish /></InPickedLanguage>;
}

function InEnglish() {
  const T = useTheme();
  const link: React.CSSProperties = { color: T.jade, textDecoration: "underline" };
  return (
    <div className="min-h-screen" style={{ background: T.ink }}>
      <header className="flex items-center gap-3 px-6 py-3 sticky top-0 z-10" style={{ background: T.panel, borderBottom: `1px solid ${T.line}` }}>
        <Link href="/" className="text-sm px-3 py-1.5 rounded-lg transition-opacity" style={{ color: T.mute }}>{backward()} ESSA</Link>
        <span className="text-sm font-medium" style={{ color: T.text }}>Delete your account</span>
      </header>

      <main className="max-w-2xl mx-auto px-4 py-10 space-y-8">
        <div>
          <h1 className="text-2xl" style={{ ...SERIF, color: T.text }}>Delete your ESSA account</h1>
          <p className="text-sm mt-2" style={{ color: T.mute }}>{DELETE_PAGE.intro}</p>
        </div>

        <Section title="In ESSA">
          <p>{DELETE_PAGE.inApp}</p>
        </Section>

        <Section title="Without the app">
          <p>{DELETE_PAGE.website}</p>
        </Section>

        <Section title="By email">
          <p>{DELETE_PAGE.email}</p>
          <p>
            <a href={`mailto:${CONTACT}?subject=${encodeURIComponent("Delete my ESSA account")}`} style={link}>{DELETE_PAGE.emailLink}</a>
          </p>
        </Section>

        <Section title="What is deleted">
          <p>{DELETE_PAGE.removes}</p>
          <p>{DELETE_PAGE.stays} See the <Link href="/privacy" style={link}>Privacy Policy</Link>.</p>
        </Section>
      </main>
    </div>
  );
}
