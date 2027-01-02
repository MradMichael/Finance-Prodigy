"use client";

import { useRouter } from "next/navigation";
import Link from "next/link";
import { useTheme } from "../../contexts/ThemeContext";
import { backward } from "../../lib/words";
import InPickedLanguage from "../../components/InPickedLanguage";

const SERIF: React.CSSProperties = { fontFamily: "Spectral, Georgia, serif" };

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
export default function SecurityPage() {
  return <InPickedLanguage page="security"><InEnglish /></InPickedLanguage>;
}

function InEnglish() {
  const router = useRouter();
  const T = useTheme();

  return (
    <div className="min-h-screen" style={{ background: T.ink }}>
      <header
        className="flex items-center gap-3 px-6 py-3 sticky top-0 z-10"
        style={{ background: T.panel, borderBottom: `1px solid ${T.line}` }}
      >
        <button onClick={() => router.back()} className="text-sm px-3 py-1.5 rounded-lg transition-opacity" style={{ color: T.mute }}>
          {backward()} Back
        </button>
        <span className="text-sm font-medium" style={{ color: T.text }}>Trust &amp; Security</span>
      </header>

      <div className="max-w-2xl mx-auto px-4 py-10 space-y-8">
        <div>
          <h1 className="text-2xl" style={{ ...SERIF, color: T.text }}>How ESSA actually protects your data</h1>
          <p className="text-sm mt-2" style={{ color: T.mute }}>
            Written plainly, including the parts that are less impressive than &quot;everything is encrypted.&quot; See the{" "}
            <Link href="/privacy" style={{ color: T.jade, textDecoration: "underline" }}>Privacy Policy</Link> for the formal version.
          </p>
        </div>

        <Section title="Local storage: encrypted, and here's how">
          <p>
            A random 256-bit encryption key (the DEK) protects your data on each device. On the device where an account is created, one DEK is generated and
            locked two separate ways: once under a key derived from your password (PBKDF2, 600,000 rounds), once
            under a key derived from a one-time recovery code shown at sign-up (PBKDF2, 120,000 rounds; the code
            is random, so it needs fewer) &mdash; either secret unlocks that device&apos;s key. On an account made
            before this change, the password&apos;s lock takes 600,000 rounds from the next time you sign in with
            your password on that device. A second device that joins by pulling your data generates its
            own independent key the same way, rather than reusing the first device&apos;s. Your financial data
            itself is encrypted with the active device&apos;s key using AES-256-GCM before it&apos;s written to
            your browser&apos;s local storage.
          </p>
          <p>
            Accounts made before 4 July 2026 started differently. On the device where such an account was made, the
            DEK was derived from the password (PBKDF2, 120,000 rounds), and changing the password didn&apos;t change
            it. ESSA replaces it with a random one when you tap Replace the key in Profile, or when you reset your
            password there with your recovery code. Until then, someone who copied that device&apos;s storage could
            try passwords, old ones included, on the data itself.
          </p>
          <p>
            This is why the recovery code exists: forgetting your password doesn&apos;t mean losing your data, as
            long as you saved the code. With backup on, it works from any device, not just the one you set it up
            on; with backup off, it works only on this device, because your data exists nowhere else. But it
            also means there&apos;s no back door: <strong style={{ color: T.text }}>
            if you lose access to both your password and your recovery code, nobody, including us, can recover
            that account&apos;s data.</strong> That&apos;s the tradeoff real encryption requires, not a support
            policy we chose.
          </p>
        </Section>

        <Section title="Sync backup: encrypted before it leaves your device">
          <p>
            If you turn on automatic backup, a copy of your data is uploaded to our server so you can restore it
            on another device. <strong style={{ color: T.text }}>That copy is encrypted on your device before it
            is sent</strong> (AES-256-GCM), with a backup key of its own. The backup key is locked twice, once
            under your password and once under your recovery code, each stretched with 600,000 rounds of PBKDF2,
            so either one opens it on a new device. Our server stores the encrypted copy as it arrives and
            can&apos;t read it.
          </p>
          <p>
            Two limits are worth knowing. A copy is encrypted only once a device knows both your password and
            your recovery code: on an account made before this change, that happens when you sign in with your
            password and then tap Generate new recovery code in Profile, and until then the copy stays readable as
            before. And a device that hasn&apos;t signed
            in since the change stops backing up until you sign in on it again, so it can&apos;t replace the
            encrypted copy with a readable one. Reading the copy back still also needs a token derived from your
            password or recovery code, and all traffic runs over TLS. We never receive your password or your
            recovery code themselves.
          </p>
        </Section>

        <Section title="What we don't do">
          <ul className="list-disc ps-5 space-y-1">
            <li>No linking to your bank or any third-party financial account: nothing to be breached on that front, because it doesn&apos;t exist.</li>
            <li>No ads, no third-party analytics or tracking scripts.</li>
            <li>No selling your data, and no sharing it beyond the companies that run parts of ESSA for us.</li>
          </ul>
        </Section>

        <Section title="The admin panel isn't a backdoor into your account">
          <p>
            An internal diagnostics panel exists at <code className="px-1 py-0.5 rounded text-xs" style={{ background: T.panelSoft }}>/admin</code>, reachable by any signed-in
            user &mdash; it isn&apos;t excluded from the production build, so restricting it to one account would
            only ever have been a check in this same public source, not a real barrier. It couldn&apos;t show your
            financial data even so: it only ever sees account metadata (email, sign-up date) from the browser
            it&apos;s opened in, never the encrypted contents of your local storage, and nothing it shows is
            specific to another user.
          </p>
        </Section>

        <Section title="Questions">
          <p>
            Something here doesn&apos;t add up, or you want more detail before trusting us with real financial
            data, ask: <a href="mailto:mmrad1998@gmail.com" style={{ color: T.jade, textDecoration: "underline" }}>mmrad1998@gmail.com</a>.
            See also the <Link href="/privacy" style={{ color: T.jade, textDecoration: "underline" }}>Privacy Policy</Link> and{" "}
            <Link href="/terms" style={{ color: T.jade, textDecoration: "underline" }}>Terms of Service</Link>.
          </p>
        </Section>
      </div>
    </div>
  );
}
