"use client";

import { useRouter } from "next/navigation";
import { useTheme } from "../../contexts/ThemeContext";
import { PRIVACY_UPDATED } from "../../lib/legalDates";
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
export default function PrivacyPage() {
  return <InPickedLanguage page="privacy" updated={PRIVACY_UPDATED}><InEnglish /></InPickedLanguage>;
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
        <span className="text-sm font-medium" style={{ color: T.text }}>Privacy Policy</span>
      </header>

      <div className="max-w-2xl mx-auto px-4 py-10 space-y-8">
        <div>
          <h1 className="text-2xl" style={{ ...SERIF, color: T.text }}>Privacy Policy</h1>
          <p className="text-xs mt-1" style={{ color: T.mute }}>Last updated: {PRIVACY_UPDATED}</p>
        </div>

        <Section title="What this covers">
          <p>This policy explains what ESSA collects, how it&apos;s protected, and what happens to it if you delete your account.</p>
        </Section>

        <Section title="What we collect">
          <p><strong style={{ color: T.text }}>Account info:</strong> your name, email address, and a password hash, never your raw password.
            {" "}To tell you whether an address already has a backup, ESSA sends that address, and nothing else, to our server. It does this
            on the sign-up page as you type, when you finish signing up, when ESSA asks you about backup, and on your overview when this
            device has no record of a backup. Our server only answers yes or no; it doesn&apos;t store the address or write it to its logs.</p>
          <p><strong style={{ color: T.text }}>Financial data:</strong> transactions, goals, debts, recurring payments, trips, foreign cash and the exchange rates you record, and anything else you enter — including any notes you write, such as the explanation required when you mark a balance difference as accounted for. <strong style={{ color: T.text }}>Some entries are written by ESSA rather than typed by you</strong>: when you confirm what your emergency fund or a debt actually holds, or change what a goal has saved, and it differs from ESSA&apos;s own figure, the difference is recorded as a correction in your transaction list — visible and reversible, rather than a number changing silently. ESSA doesn&apos;t fetch exchange rates: the only rates it stores are the ones you enter. This is encrypted (AES-256-GCM) and stored in your own browser&apos;s local storage. It is copied to our servers only if you turn on backup &mdash; see the next paragraph.</p>
          <p><strong style={{ color: T.text }}>Sync backup &mdash; off unless you turn it on.</strong> If you turn on automatic backup (in Profile, or when ESSA first asks you), a copy of your data is sent to our database (currently hosted on Neon/Postgres) a few seconds after each change, so you can sign in and restore it on another device. With backup on, each of your devices also fetches the copy when you open or return to ESSA, and combines it with what it already has. When both of your devices change the same thing before they sync, ESSA keeps a short note of what was kept and what the other device had, for 30 days, in the server copy too if backup is on, so each device can tell you once. With backup off, nothing is uploaded automatically. Turning backup off lets you delete the server copy or keep it. If you delete it, or never had one, you can&apos;t sign in on another device, and your recovery code only works on this device. If you keep it, it stays on our server, this device stops updating it automatically, and you can still sign in on another device with your password. Generating a new recovery code always checks with our server first, even with backup off: that check sends your email address and your password-derived sync token, and uploads no data. Replacing a server copy&apos;s recovery code also sends tokens derived from your current and new recovery codes, never the codes themselves. <strong style={{ color: T.text }}>Until 28 September 2026, backup was automatic for every signed-in account, and earlier versions of this page wrongly said otherwise; accounts already backed up are asked the next time they open ESSA whether to keep it, delete it, or keep the existing copy without updating it.</strong> If you use ESSA on more than one device, turning backup off on one does not yet stop another device where you turned it on; turn it off on each. <strong style={{ color: T.text }}>This server-side copy is encrypted on your device before it is sent</strong>, with a backup key that only your password or your recovery code opens, so our server can&apos;t read it. A copy is encrypted once a device knows both: on an account made before this change, that happens when you sign in with your password and then tap Generate new recovery code in Profile, and until then the copy stays readable, protected by database access controls, TLS in transit and your password-derived sync token. A device that hasn&apos;t signed in since the change stops backing up until you sign in on it again.</p>
        </Section>

        {/* docs/plans/email-code.md; server/email-script/Code.gs and server/src/lib/emailCheck.ts. */}
        <Section title="Confirming your email">
          <p>
            When you sign up, start a backup or ask for it in Profile, ESSA emails you a six-digit code, to check that
            the address is yours. <strong style={{ color: T.text }}>Google sends that email for us</strong>, from a Gmail
            address kept only for ESSA. It gets your email address and the code and, if you use ESSA in French or Arabic,
            which of the two, and nothing else about you. A copy of the message stays in that Gmail account until we
            delete it.
          </p>
          <p>
            To stop anyone flooding an inbox or guessing a code, our database counts the codes sent and the wrong tries.
            Your address and your internet address are stored there only as codes made with a secret key, and the six
            digits not at all. The counts are of no use after two days, and are deleted the next time anyone asks for a
            code. If you have a backup, it also keeps that your address was confirmed, until that backup is deleted.
          </p>
        </Section>

        {/* lib/appStorage.ts, lib/deviceUnlock.ts and lib/phoneReminders.ts; page.phone-app.test.tsx */}
        <Section title="The Android app">
          <p>
            ESSA&apos;s Android app works the same way. Where this page says your browser, it means the app too: your data
            is kept on your phone, encrypted as it is in a browser, and ESSA tells Android to leave it out of the
            phone&apos;s own backups and transfers.
          </p>
          <p>
            <strong style={{ color: T.text }}>Fingerprint or face unlock</strong> is off until you turn it on. Your
            phone then keeps the keys that open your data, with your name and email address, in its own secure storage,
            and gives them to ESSA only after a match. ESSA never sees your fingerprint or face. Turning it off, signing
            out, changing your password or deleting your account on that phone removes what was kept.
          </p>
          <p>
            <strong style={{ color: T.text }}>Reminders</strong> are off until you turn them on. Your phone schedules
            and shows them by itself, and nothing about them is sent to our server. A bill&apos;s reminder shows its
            name on your screen, never its amount.
          </p>
        </Section>

        <Section title="How it's protected">
          <p>Your data-encryption key is random. The exception is the device where an account was made before 4 July 2026: its key was derived from the password, until you tap Replace the key in Profile or reset your password there with your recovery code. The key is locked two ways (once by your password, once by a one-time recovery code shown at sign-up) so either one unlocks it. This protects the copy in your browser; see the sync-backup note above for how the server-side copy is encrypted, if you use it.</p>
          <p><strong style={{ color: T.text }}>There is no email-based password reset.</strong> If you lose both your password and your recovery code, your account&apos;s data cannot be recovered by us or anyone else. That&apos;s a direct consequence of how the encryption works, not a support limitation we can override.</p>
        </Section>

        <Section title="What we don't do">
          <ul className="list-disc ps-5 space-y-1">
            <li>We don&apos;t link to your bank or any third-party financial account.</li>
            <li>We don&apos;t sell your data, or share it beyond the companies that run parts of ESSA for us, such as the ones this page names.</li>
            <li>We don&apos;t run ads or third-party tracking/analytics scripts.</li>
          </ul>
        </Section>

        <Section title="Internal analytics">
          <p>
            Pushing to sync <strong style={{ color: T.text }}>used to</strong> also write a decomposed copy
            (categorized transactions, dates, accounts) into an internal analytics warehouse, intended for future
            features that could query trends across your own data. <strong style={{ color: T.text }}>That stopped in
            September 2026: no decomposed copy is written any more.</strong> The copies were never shared externally and
            nothing in the app ever read them back.
            {/* LB6: replaces the session 42 caveat once LB6's cleanup has run on production. */}
            {" "}We have since removed nearly all of them from our live database, including every copy that deleting an
            account couldn&apos;t reach. The few that remain belong to accounts that still have their sync backup, and
            deleting the account removes them along with it.
            {/* LB6 archive: Neon branch kept 30 days at the owner's choice (12 Dec 2026); delete it on 11 January 2027. */}
            {" "}Just before that removal we kept a one-off archive of our database. Deleting your account doesn&apos;t
            reach it; we keep it until 11 January 2027 and then delete it.
          </p>
          <p>
            Separately, Profile → Help improve ESSA is a toggle, <strong style={{ color: T.text }}>on by default but a real opt-out</strong>,
            that sends anonymous counts for a handful of named product actions (like completing an onboarding step) to
            our own server, no third-party analytics SDK, no identity attached, never your financial data. Turning
            it on or off takes effect immediately.
          </p>
        </Section>

        <Section title="Security reports">
          <p>
            If ESSA&apos;s security policy blocks, or would block, something on a page, your browser may send a short
            report to our own server. The report itself carries nothing that identifies you and never your financial
            data: we log only which ESSA page it was and what was blocked, reduced to the site it came from or a word
            such as &apos;inline&apos;.
          </p>
        </Section>

        {/* INF-02 (owner, session 30): approved in session 31, with the IP sentence the owner added. */}
        <Section title="Error reports">
          <p>
            If something goes wrong in ESSA on your device, your browser may send a short report to our own server so
            we can fix it. It carries nothing that identifies you and never your financial data or your email address:
            we log only which ESSA page it was, the kind of error, and where in ESSA&apos;s code it happened, with
            numbers and addresses removed from its message. ESSA doesn&apos;t record your IP address with it.
          </p>
        </Section>

        {/* docs/plans/arabic.md, part 3b; lib/publishedWords.ts. */}
        <Section title="French and Arabic wording">
          <p>
            When you use ESSA in French or Arabic, it asks our own server now and then for corrections to its wording.
            The request says which language, and nothing about you or your data. In English nothing is asked.
          </p>
        </Section>

        {/* The 7 days is Render's log retention for our plan (render.com/docs/logging). A change of plan or host changes
            it; docs/plans/privacy-and-terms.md has how it was checked. */}
        <Section title="Our server's records, and how long they're kept">
          <p>
            Our server writes a short record when, for example, it refuses a sign-in or a backup, or when a recovery
            code is replaced: the time, what happened, and what your browser or phone says it is. It doesn&apos;t write
            your email address there; at most it writes a code that stands in for it. When something fails on the server
            itself, it writes down the technical error.
          </p>
          <p>
            These records, the security and error reports above and the anonymous counts all go into one log.{" "}
            <strong style={{ color: T.text }}>Render, the company that runs our server, keeps that log for 7 days.</strong>
          </p>
          {/* docs/plans/lock-kept.md; server/src/lib/signInGuard.ts. */}
          <p>
            To stop someone guessing a password, our database also counts wrong tries for an account with a backup, and
            notes which internet addresses signed in to it lately, so that a stranger&apos;s wrong tries don&apos;t keep
            you out. Emails and addresses are stored there only as codes made with a secret key, never as they are. Wrong
            tries are kept for about a day and addresses for about 30 days, and deleting your account removes them.
          </p>
        </Section>

        <Section title="Deleting your data">
          <p>
            Profile → Danger zone → Delete account removes your account and financial data from your browser
            immediately.
          </p>
          <p>
            <strong style={{ color: T.text }}>If backup was ever on for your account</strong>, including automatically before 28 September 2026, deleting your account
            also removes that backup copy (and anything derived from it) from our server automatically, on a
            best-effort basis. If you&apos;re offline at the moment you delete, or the server is unreachable, that
            part won&apos;t complete. Email us and we&apos;ll remove it by hand. The one-off archive described under
            Internal analytics isn&apos;t reached by this; it is deleted on 11 January 2027.
          </p>
          {/* Neon: seven "pre-merge" branches and one snapshot. Deleting any of them, or giving them an end date, is the
              owner's choice, and this paragraph changes with it. */}
          <p>
            <strong style={{ color: T.text }}>Eight more copies of our database aren&apos;t reached either.</strong> We
            made them between 12 and 26 December 2026, before updating ESSA, so we could go back if an update went
            wrong. Each holds the backups that were on our server when it was made, and a backup that wasn&apos;t yet
            encrypted on your device can still be read there. An account made after 26 December 2026 isn&apos;t in any
            of them. We haven&apos;t set the day we&apos;ll delete them; when we do, this page will say it.
          </p>
          <p>
            When you delete an item, or reset all data, ESSA keeps a short record that it was deleted &mdash; its
            internal key (for a custom category, its name in lowercase) and when &mdash; and when you last reset all
            data, so your other devices remove it too. A deleted transaction is kept in full for up to 30 days, so you can restore it under Recently
            deleted, or remove it at once with Delete permanently; after that, the next time ESSA is opened, only its
            date, currency and budget bucket remain with that record. A deleted goal, debt, recurring payment, trip, asset, tracked
            balance or loan is kept in full for up to 30 days in the same place, and nothing of it remains after that but that record. These records are stored
            with the rest of your data, in the server copy too if backup is on, and are kept until you delete your
            account, which removes them.
          </p>
        </Section>

        <Section title="Taking your data with you">
          <p>
            Profile → Download my data exports all your data: transactions, goals, debts, recurring payments,
            settings, as a JSON file, anytime, with no restriction. It leaves out only what you&apos;ve deleted,
            and the small records each device keeps to combine copies and to tell you about a change only once,
            which aren&apos;t your data. Yours to keep, move elsewhere, or back up by hand.
          </p>
        </Section>

        <Section title="Children's privacy">
          <p>ESSA isn&apos;t intended for anyone under 16. We don&apos;t knowingly collect data from children.</p>
        </Section>

        <Section title="Changes to this policy">
          <p>If this policy changes materially, we&apos;ll update the date at the top of this page.</p>
        </Section>

        <Section title="Contact">
          <p>Questions about this policy or a data-deletion request: <a href="mailto:mmrad1998@gmail.com" style={{ color: T.jade, textDecoration: "underline" }}>mmrad1998@gmail.com</a></p>
        </Section>
      </div>
    </div>
  );
}
