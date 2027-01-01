"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useTheme } from "../../contexts/ThemeContext";
import { Signet } from "../../components/EssaBrand";
import { THEMES } from "../../lib/theme";
import { backward, t, tn } from "../../lib/words";
import { series } from "../../lib/phrases";
import { tx } from "../../components/words";

const SERIF = { fontFamily: "Spectral, Georgia, serif" };
const OWNER_EMAIL = "mmrad1998@gmail.com";

// ─── FAQ DATA ────────────────────────────────────────────────────────────────
// Session 41 (owner, item B): where data lives, encryption, backup and using
// more than one device are answered by the Privacy Policy and Trust & Security
// pages only (linked above the FAQ). Copies of those answers here had gone
// false ("Nothing is sent anywhere unless you explicitly use 'Push to
// database'"; "encrypted with your password"). Don't add them back here.
const faq = (): { q: string; a: string }[] => [
  {
    q: t("What currencies are supported?"),
    a: t("USD and LBP (Lebanese Pound). Set your LBP rate on the Currency screen and all amounts are converted automatically."),
  },
  {
    q: t("How is the health score calculated?"),
    a: t("It's a weighted score across five dimensions: savings rate (25%), needs discipline (20%), safety net (25%), debt pressure (20%), and goal momentum (10%)."),
  },
  {
    q: t("What does the 50/30/20 rule mean?"),
    a: t("A budgeting guideline: 50% of income on Needs, 30% on Wants, and 20% on Savings/debt. ESSA tracks your actual split and shows how close you are."),
  },
  {
    q: t("How do I record a debt payment?"),
    a: t("Go to Debts and click 'pay' on the debt. Enter the payment amount, and the balance is reduced automatically."),
  },
];

// ─── FEATURES ────────────────────────────────────────────────────────────────
const features = () => [
  { icon: "📊", title: t("Financial health score"), body: t("Track five pillars: savings, needs, safety net, debt, and goals.") },
  { icon: "🎯", title: t("Goal tracking"), body: t("Set goals with target dates and contribute funds over time.") },
  { icon: "🔄", title: t("Recurring payments"), body: t("Model subscriptions, loans, and any periodic expense or income.") },
  { icon: "💳", title: t("Payment methods"), body: t("Track cash vs card (Visa, Mastercard, Amex) per transaction.") },
  { icon: "🌍", title: t("Multi-currency"), body: t("USD + LBP with a configurable exchange rate.") },
  { icon: "☁️", title: t("Database sync"), body: t("Back up to Postgres (Neon) and restore on any device.") },
  // Read from THEMES, so a theme added later can't leave this stale (it said "3 themes" while there were 6).
  { icon: "🎨", title: tn(Object.values(THEMES).length, "{n} theme", "{n} themes"), body: `${series(Object.values(THEMES).map((theme) => theme.name))}.` },
];

// ─── COMPONENT ───────────────────────────────────────────────────────────────
export default function AboutPage() {
  const router = useRouter();
  const T = useTheme();

  const [openFaq, setOpenFaq] = useState<number | null>(null);
  const [suggestion, setSuggestion] = useState("");
  const [rating, setRating] = useState<number | null>(null);
  const [submitted, setSubmitted] = useState(false);

  // Was writing to localStorage.getItem("essa_feedback") -- the SUBMITTING
  // user's own browser storage, never transmitted anywhere. A form that
  // confirms submission and sends nothing is worse than no form: it tells
  // someone their feedback was received when it wasn't. Real server-side
  // transmission would need a new endpoint (the existing /api/events is
  // deliberately allow-list-only, by design, precisely so it can't become
  // an arbitrary free-text sink) plus a real decision about where feedback
  // actually lands so it's readable -- genuine feature work, not a small
  // fix. Falls back to a pre-filled mailto: instead, reusing the same
  // OWNER_EMAIL the Contact section above already uses: this actually
  // reaches the owner today, with the small honest caveat that it opens
  // the user's own email client rather than guaranteeing delivery (no
  // configured mail client is a real, common failure mode) -- the
  // fallback link in the success state below covers that case.
  function handleSubmitFeedback(e: React.FormEvent) {
    e.preventDefault();
    if (!suggestion.trim() && rating === null) return;
    const ratingLine = rating ? t("Rating: {stars} ({n}/5)", { stars: "⭐".repeat(rating), n: rating }) : t("Rating: (none given)");
    const body = `${ratingLine}\n\n${suggestion.trim() || t("(no comment)")}`;
    const mailto = `mailto:${OWNER_EMAIL}?subject=${encodeURIComponent(t("ESSA feedback"))}&body=${encodeURIComponent(body)}`;
    window.location.href = mailto;
    setSubmitted(true);
    setSuggestion("");
    setRating(null);
  }

  return (
    <div className="min-h-screen" style={{ background: T.ink }}>

      {/* Header */}
      <header
        className="flex items-center gap-3 px-6 py-3 sticky top-0 z-10"
        style={{ background: T.panel, borderBottom: `1px solid ${T.line}` }}
      >
        <button
          onClick={() => router.back()}
          className="text-sm px-3 py-1.5 rounded-lg transition-opacity"
          style={{ color: T.mute }}
        >
          {backward()} {t("Back")}
        </button>
        <span className="text-sm font-medium" style={{ color: T.text }}>{t("About ESSA")}</span>
      </header>

      <div className="max-w-2xl mx-auto px-4 py-10 space-y-10">

        {/* Hero */}
        <section className="flex flex-col items-center text-center py-8 gap-4">
          <Signet size={72} />
          <div>
            <h1 className="text-4xl font-medium tracking-tight" style={{ ...SERIF, color: T.text }}>ESSA</h1>
            <p className="text-sm mt-1 tracking-widest uppercase" style={{ color: T.mute }}>
              {t("Earn · Spend · Save · Achieve")}
            </p>
          </div>
          <p className="text-sm max-w-md leading-relaxed" style={{ color: T.mute }}>
            {t("A personal finance companion built for clarity and control. Track every dollar, plan every goal, and understand your financial health, all from your browser, with your data staying yours.")}
          </p>
          <div
            className="inline-flex items-center gap-2 px-4 py-2 rounded-full text-xs"
            style={{ background: T.jade + "18", color: T.jade, border: `1px solid ${T.jade}30` }}
          >
            {/* Session 42 (item F): only the claim that holds for every account; the server copy (backup on) depends on the account (lib/backupWords.ts). */}
            {t("Version 1.0 · encrypted in your browser")}
          </div>
        </section>

        {/* Features */}
        <section>
          <h2 className="text-base font-semibold mb-4" style={{ ...SERIF, color: T.text }}>{t("What ESSA does")}</h2>
          <div className="grid grid-cols-2 gap-3">
            {features().map((f) => (
              <div
                key={f.title}
                className="rounded-2xl p-4"
                style={{ background: T.panel, border: `1px solid ${T.line}` }}
              >
                <div className="text-xl mb-2">{f.icon}</div>
                <p className="text-xs font-semibold mb-1" style={{ color: T.text }}>{f.title}</p>
                <p className="text-[11px] leading-relaxed" style={{ color: T.mute }}>{f.body}</p>
              </div>
            ))}
          </div>
        </section>

        {/* FAQ */}
        <section>
          <h2 className="text-base font-semibold mb-4" style={{ ...SERIF, color: T.text }}>{t("Frequently asked questions")}</h2>
          <p className="text-sm leading-relaxed mb-4" style={{ color: T.mute }}>
            {tx("For where your data is stored, how it's encrypted, backup, and using ESSA on more than one device, see the {privacy} and {security}.", {
              privacy: <Link href="/privacy" className="underline hover:opacity-80" style={{ color: T.text }}>{t("Privacy Policy")}</Link>,
              security: <Link href="/security" className="underline hover:opacity-80" style={{ color: T.text }}>{t("Trust & Security")}</Link>,
            })}
          </p>
          <div className="space-y-2">
            {faq().map((item, i) => (
              <div
                key={i}
                className="rounded-2xl overflow-hidden"
                style={{ background: T.panel, border: `1px solid ${T.line}` }}
              >
                <button
                  className="w-full text-start px-5 py-4 flex items-center justify-between gap-3 text-sm font-medium transition-opacity hover:opacity-80"
                  style={{ color: T.text }}
                  onClick={() => setOpenFaq(openFaq === i ? null : i)}
                >
                  <span>{item.q}</span>
                  <span
                    className="text-lg flex-shrink-0 transition-transform duration-200"
                    style={{ color: T.jade, transform: openFaq === i ? "rotate(45deg)" : "none" }}
                  >
                    +
                  </span>
                </button>
                {openFaq === i && (
                  <div
                    className="px-5 pb-4 text-sm leading-relaxed"
                    style={{ color: T.mute }}
                  >
                    {item.a}
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>

        {/* Contact */}
        <section>
          <h2 className="text-base font-semibold mb-4" style={{ ...SERIF, color: T.text }}>{t("Contact")}</h2>
          <div
            className="rounded-2xl p-6 space-y-3"
            style={{ background: T.panel, border: `1px solid ${T.line}` }}
          >
            <p className="text-sm" style={{ color: T.mute }}>
              {t("ESSA is a personal project. For questions or support, reach out directly:")}
            </p>
            <a
              href={`mailto:${OWNER_EMAIL}`}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold transition-all"
              style={{ background: T.brass + "20", color: T.brass, border: `1px solid ${T.brass}30` }}
            >
              ✉ {OWNER_EMAIL}
            </a>
          </div>
        </section>

        {/* Review & Suggestions */}
        <section>
          <h2 className="text-base font-semibold mb-4" style={{ ...SERIF, color: T.text }}>
            {t("Review & suggestions")}
          </h2>
          <div
            className="rounded-2xl p-6"
            style={{ background: T.panel, border: `1px solid ${T.line}` }}
          >
            {submitted ? (
              <div className="text-center py-8">
                <div className="text-4xl mb-3">🙏</div>
                <p className="text-sm font-semibold" style={{ color: T.text }}>{t("Thanks for your feedback!")}</p>
                <p className="text-xs mt-1" style={{ color: T.mute }}>
                  {tx("Opening your email app to send this to {email}. If nothing opened, your device may not have a default email app set — you can {write} instead.", {
                    email: OWNER_EMAIL,
                    write: <a href={`mailto:${OWNER_EMAIL}`} className="underline" style={{ color: T.brass }}>{t("email {email} directly", { email: OWNER_EMAIL })}</a>,
                  })}
                </p>
                <button
                  className="mt-4 text-xs underline"
                  style={{ color: T.jade }}
                  onClick={() => setSubmitted(false)}
                >
                  {t("Leave another")}
                </button>
              </div>
            ) : (
              <form onSubmit={handleSubmitFeedback} className="space-y-5">
                {/* Star rating */}
                <div>
                  <p className="text-xs uppercase tracking-widest mb-3 font-medium" style={{ color: T.mute }}>
                    {t("How would you rate ESSA?")}
                  </p>
                  <div className="flex gap-2">
                    {[1, 2, 3, 4, 5].map((star) => (
                      <button
                        key={star}
                        type="button"
                        onClick={() => setRating(star)}
                        className="text-2xl transition-transform hover:scale-110 active:scale-95"
                        // TODO 162 (owner, 2026-12-07): an unselected star is outlined and muted (3:1 as non-text), not ⭐ at 30%.
                        style={rating !== null && star > rating ? { color: T.mute } : undefined}
                      >
                        {rating !== null && star > rating ? "☆" : "⭐"}
                      </button>
                    ))}
                  </div>
                  {rating && (
                    <p className="text-xs mt-1.5" style={{ color: T.jade }}>
                      {["", t("Needs work"), t("It's okay"), t("Pretty good"), t("Great!"), t("Outstanding!")][rating]}
                    </p>
                  )}
                </div>

                {/* Suggestion */}
                <div>
                  <label className="block text-xs uppercase tracking-widest mb-2 font-medium" style={{ color: T.mute }}>
                    {t("Suggestions or comments")}
                  </label>
                  <textarea
                    value={suggestion}
                    onChange={(e) => setSuggestion(e.target.value)}
                    placeholder={t("What would make ESSA better for you?")}
                    rows={4}
                    className="w-full rounded-xl px-4 py-3 text-sm resize-none transition-all"
                    style={{
                      background: T.panelSoft,
                      border: `1px solid ${T.line}`,
                      color: T.text,
                      outline: "none",
                      colorScheme: "dark",
                    }}
                    onFocus={(e) => (e.target.style.borderColor = T.jade)}
                    onBlur={(e) => (e.target.style.borderColor = T.line)}
                  />
                </div>

                <button
                  type="submit"
                  disabled={!suggestion.trim() && rating === null}
                  className="px-5 py-2.5 rounded-xl text-sm font-semibold transition-all hover:opacity-90 active:scale-95 disabled:opacity-40"
                  style={{ background: T.jade, color: T.ink }}
                >
                  {t("Submit feedback")}
                </button>
              </form>
            )}
          </div>
        </section>

        {/* Travel map plan, Phase 1b (wording APPROVED, owner 2026-11-05): the map and place data's credit. GeoNames'
            licence, CC BY 4.0, requires it; Natural Earth is public domain, credited as a courtesy. */}
        <section>
          <h2 className="text-base font-semibold mb-4" style={{ ...SERIF, color: T.text }}>{t("Map and place data")}</h2>
          <p className="text-sm leading-relaxed" style={{ color: T.mute }}>
            {tx("Country shapes: Natural Earth (public domain), via world-atlas. City names and locations: GeoNames ({site}), licensed under {licence}.", {
              site: <a href="https://www.geonames.org/" rel="noopener noreferrer" className="underline" style={{ color: T.brass }}>geonames.org</a>,
              licence: <a href="https://creativecommons.org/licenses/by/4.0/" rel="noopener noreferrer" className="underline" style={{ color: T.brass }}>Creative Commons Attribution 4.0</a>,
            })}
          </p>
        </section>

        {/* Footer */}
        <footer className="text-center pt-4 pb-8">
          <p className="text-[11px]" style={{ color: T.mute }}>
            {t("ESSA, built with Next.js, Tailwind, and Recharts.")}
          </p>
          <p className="text-[10px] mt-3">
            <Link href="/terms" className="underline" style={{ color: T.mute }}>{t("Terms of Service")}</Link>
            <span style={{ color: T.mute }}> · </span>
            <Link href="/privacy" className="underline" style={{ color: T.mute }}>{t("Privacy Policy")}</Link>
            <span style={{ color: T.mute }}> · </span>
            <Link href="/security" className="underline" style={{ color: T.mute }}>{t("Trust & Security")}</Link>
          </p>
        </footer>

      </div>
    </div>
  );
}
