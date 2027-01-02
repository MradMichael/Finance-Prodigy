// What's new (owner's ask, 17 Dec 2026: "whenever a new version is out you should tell the user what was updated";
// plan docs/plans/whats-new.md). After an update, Home shows a short card, once, with what changed for the person
// using ESSA. Each PR that changes what a person sees adds its line to the newest release here, in the same PR; a PR
// with nothing a person would notice adds none. Every line is a draft for the owner's word.
import { t } from "./words";

export type Release = { id: string; lines: readonly string[] };

/** Releases, newest first. The id is the date the notes were written (YYYY-MM-DD); later ids sort later. */
export const RELEASES: readonly Release[] = [
  {
    id: "2027-04-20",
    get lines() { return [t("New in the menu: Year plan. Your next 12 pay cycles, and when each goal and debt is done."), t("Keep or save a Year plan, and Payday plan, Day by day and Can I afford it? follow it."), t("Projections now counts the minimum payments on your debts while your safety net fills."), t("With a Year plan, Projections shows its dates beside its own.")]; },
  },
  {
    id: "2027-04-06",
    lines: [
      "Backup on? You can confirm your email in Profile, with a code we send. Your sign-in stays the same.",
    ],
  },
  {
    id: "2027-04-05",
    lines: [
      "Your salary, rates, APR, dates and card digits can be typed in Arabic digits too.",
    ],
  },
  {
    id: "2027-04-04",
    lines: [
      "Amounts typed in Arabic digits are read correctly, so ١٢٫٥٠ is 12.50.",
    ],
  },
  {
    id: "2027-04-02",
    lines: [
      "Logging a saving now says what your target is made of, gifts and past cycles included.",
    ],
  },
  {
    id: "2027-04-01",
    lines: [
      "Home's savings line now counts each saving once, plus the savings still due in Recurring.",
    ],
  },
  {
    id: "2027-03-31",
    lines: [
      "The budget warning on Home now counts debt payments still due, as it does your bills.",
    ],
  },
  {
    id: "2027-03-29",
    lines: [
      "Account from before July 2026? Profile can now give your data on this device a stronger lock.",
    ],
  },
  {
    id: "2027-03-28",
    lines: [
      "A gift or bonus logged as Income now raises Left per day too, as it does in the Payday plan.",
    ],
  },
  {
    id: "2027-03-27",
    lines: [
      "Day by day's Left per day now takes off bills still due and debt payments, like the Payday plan.",
    ],
  },
  {
    id: "2027-03-26",
    lines: [
      "Paying rent early no longer warns that you'll go over budget. Bills count once, not every day.",
    ],
  },
  {
    id: "2027-03-25",
    lines: [
      "Changing or resetting your password now signs out your other devices. Their data stays.",
    ],
  },
  {
    id: "2027-03-24",
    lines: [
      "You can change your password in Profile, without your recovery code.",
    ],
  },
  {
    id: "2027-03-23",
    lines: [
      "Your password is now much harder to guess. Sign in with it once to update this device too.",
    ],
  },
  {
    id: "2027-03-22",
    lines: [
      "Paying from a safety net kept outside your tracked balances now comes off net worth once, not twice.",
    ],
  },
  {
    id: "2027-03-21",
    lines: [
      "Savings kept in a tracked balance? Say so in Setup or Edit goal, and net worth counts them once.",
    ],
  },
  {
    id: "2027-03-20",
    lines: [
      "Payday plan and Can I afford it? now count every month a bill is unpaid, not only the first.",
    ],
  },
  {
    id: "2027-03-19",
    lines: [
      "Paying off a card? Pick that when you log its bill, so the same spending isn't counted twice.",
      "Statistics' net worth forecast now goes by your usual month, so it no longer jumps after payday.",
      "A one-time bonus no longer raises your safety net target.",
      "Deleted a goal, debt, bill or trip? For 30 days, put it back from Recently deleted, in Transactions.",
    ],
  },
  {
    id: "2027-03-18",
    lines: [
      "The Privacy Policy now covers the Android app and says how long our server keeps its records.",
    ],
  },
  {
    id: "2027-03-16",
    lines: [
      "Paid early twice in a row? I got paid today now goes back to your usual payday, not the last one.",
    ],
  },
  {
    id: "2027-03-15",
    lines: [
      "A payday change that's waiting for your next cycle can now start from this one, in Setup.",
      "Salary came early? Setup can now start your new cycle on the day it came.",
      "Paid in the last days of the month? I got paid today now ends the old cycle there, not a month late.",
    ],
  },
  {
    id: "2027-03-14",
    lines: [
      "Budget now says what's left once past cycles count too, so it agrees with Home's warnings.",
      "A Needs or Wants warning on Home now says what past cycles left over or overspent.",
    ],
  },
  {
    id: "2027-03-13",
    lines: [
      "If a device's list of accounts can't be read, ESSA now says so and keeps it when you sign up.",
    ],
  },
  {
    id: "2027-03-12",
    lines: [
      "With several cards saved, ESSA now asks which one you paid with before it saves an entry.",
    ],
  },
  {
    id: "2027-03-11",
    lines: [
      "A new amount on an old recurring bill now tells you if it changed a cycle you've closed.",
    ],
  },
  {
    id: "2027-03-10",
    lines: [
      "Money you lent and Can I afford it? now take every currency you've added, like euros.",
    ],
  },
  {
    id: "2027-03-09",
    lines: [
      "Setup now tells you when a payday change would make one very long cycle, before you save it.",
    ],
  },
  {
    id: "2027-03-08",
    lines: [
      "On a computer, the menu now shows every screen without scrolling, even in a short window.",
    ],
  },
  {
    id: "2027-03-07",
    lines: [
      "If ESSA can't read your data, Profile now opens straight on the way to restore your backup.",
    ],
  },
  {
    id: "2027-03-06",
    lines: [
      "My Finances and Budget now say this cycle, and a chart names all its cycles the same way.",
    ],
  },
  {
    id: "2027-03-05",
    lines: [
      "Log an entry now tells you when the entry isn't dated today, with a tap back to today.",
    ],
  },
  {
    id: "2027-03-04",
    lines: [
      "If your cash comes out below zero, Home now tells you it's worth a recount.",
    ],
  },
  {
    id: "2027-03-03",
    lines: [
      "Closing a cycle now shows a lira or euro account's expected amount in its own currency.",
    ],
  },
  {
    id: "2027-03-02",
    lines: [
      "Profile now says whether your backup is encrypted, and how to encrypt it if it isn't yet.",
    ],
  },
  {
    id: "2027-03-01",
    lines: [
      "Before an import replaces your data, ESSA now shows how recent the file is.",
    ],
  },
  {
    id: "2027-02-28",
    lines: [
      "A new lira rate no longer changes the figures of cycles from before you set your first one.",
    ],
  },
  {
    id: "2027-02-27",
    lines: [
      "With one card saved, choosing Card now picks it, so the payment counts in its balance.",
    ],
  },
  {
    id: "2027-02-26",
    lines: [
      "On a phone, a card at the bottom of the screen no longer covers the More menu.",
    ],
  },
  {
    id: "2027-02-25",
    lines: [
      "With backup on, importing a file now replaces your backup too, and says first what goes.",
    ],
  },
  {
    id: "2027-02-24",
    lines: [
      "Restoring your data now keeps your backup choice.",
    ],
  },
  {
    id: "2027-02-23",
    lines: [
      "If your backup is damaged, ESSA now says so instead of blaming your password.",
    ],
  },
  {
    id: "2027-02-22",
    lines: [
      "ESSA no longer uploads over a backup it can't read. It tells you, and you choose.",
    ],
  },
  {
    id: "2027-02-21",
    lines: [
      "Changing an entry in a cycle you've closed now tells you its totals changed.",
    ],
  },
  {
    id: "2027-02-20",
    lines: [
      "The Payday plan now sets a recurring savings bill aside once, not twice.",
    ],
  },
  {
    id: "2027-02-19",
    lines: [
      "Importing a statement now tells you first when it would change a cycle you've closed.",
    ],
  },
  {
    id: "2027-02-18",
    lines: [
      "The Payday plan no longer counts money you've already saved as left to spend.",
    ],
  },
  {
    id: "2027-02-17",
    lines: [
      "My Finances now says your data is backed up only when it is, and tells you when it isn't yet.",
    ],
  },
  {
    id: "2027-02-16",
    lines: [
      "The Payday plan and Can I afford it? now set aside your minimum debt payments.",
    ],
  },
  {
    id: "2027-02-15",
    lines: [
      "Importing an older statement no longer changes a balance you've checked or closed since.",
    ],
  },
  {
    id: "2027-02-14",
    lines: [
      "On iPhone, iPad and Mac, ESSA now warns if the browser may delete your data after 7 days away.",
    ],
  },
  {
    id: "2027-02-13",
    lines: [
      "A bill you confirm now comes off what you paid it with. ESSA asks once per bill and remembers.",
    ],
  },
  {
    id: "2027-02-12",
    lines: [
      "If ESSA ever can't read your saved data, it now says so and never saves over it.",
    ],
  },
  {
    id: "2027-02-11",
    lines: [
      "The Payday plan names a weekly bill once, with how many times it's still due.",
      "Home's Budget card now says when your savings target includes amounts carried over.",
      "After a rate change, Home's expected balances now use the new rate, as Net worth does.",
      "Money you lent: Copy on a reminder now says when it has copied.",
    ],
  },
  {
    id: "2027-02-10",
    lines: [
      "Every screen now opens at its top, not part-way down.",
    ],
  },
  {
    id: "2027-02-09",
    lines: [
      "On a phone, wishlist names and Money you lent's date box no longer overlap what's next to them.",
    ],
  },
  {
    id: "2027-02-08",
    lines: [
      "Old-rate warnings now stay on Home when bills are due, and you can open the lines left out.",
    ],
  },
  {
    id: "2027-02-07",
    lines: [
      "Fixed: \"+ Log cash\" on Home now always picks Cash, even when you last paid by card.",
    ],
  },
  {
    id: "2027-02-06",
    lines: [
      "Home now warns when less than half of what you own is in dollars.",
    ],
  },
  {
    id: "2027-02-05",
    lines: [
      "Net worth now says what rate changes since payday did to what you hold in lira.",
    ],
  },
  {
    id: "2027-02-04",
    lines: [
      "Money you lent: tap Remind for a friendly message to copy or send on WhatsApp yourself.",
    ],
  },
  {
    id: "2027-02-03",
    lines: [
      "The Payday plan now says how many dollars to change into lira for your lira bills.",
    ],
  },
  {
    id: "2027-02-02",
    lines: [
      "Took cash from the ATM? In Transfer, tap Cash out from your card and type the amount.",
    ],
  },
  {
    id: "2027-02-01",
    lines: [
      "On payday, Home suggests counting your cash, so a missed entry shows up early.",
    ],
  },
  {
    id: "2027-01-31",
    lines: [
      "Cash that comes out below zero is no longer counted as money you owe; Home asks for a recount.",
    ],
  },
  {
    id: "2027-01-30",
    lines: [
      "On payday, Home asks whether each of your rates is still right: keep it or change it.",
    ],
  },
  {
    id: "2027-01-29",
    lines: [
      "Home now warns when a currency you added hasn't had its rate checked in 14 days.",
    ],
  },
  {
    id: "2027-01-28",
    lines: [
      "Can I afford it? now counts the months to save from what you're short by, not the whole price.",
    ],
  },
  {
    id: "2027-01-27",
    lines: [
      "The Payday plan and Can I afford it? no longer count a bill twice when you logged it by hand.",
    ],
  },
  {
    id: "2027-01-26",
    lines: [
      "Your backup on our server is now encrypted on your device first, so only you can read it.",
      "Account made before today? Sign in with your password, then tap Generate new recovery code.",
    ],
  },
  {
    id: "2027-01-25",
    lines: [
      "New: \"+ Log cash\" on Home opens a cash entry for today in one tap.",
      "In the phone app, an evening nudge at 8 PM can remind you to log cash.",
    ],
  },
  {
    id: "2027-01-24",
    lines: [
      "The Payday plan and Can I afford it? now count every bill before payday, not only the next 7 days.",
    ],
  },
  {
    id: "2027-01-23",
    lines: [
      "Statistics now shows how your usual spending has changed over the year.",
    ],
  },
  {
    id: "2027-01-22",
    lines: [
      "Day by day now counts your no-spend days.",
    ],
  },
  {
    id: "2027-01-21",
    lines: [
      "New: a Last week card on Home compares last week's spending with your usual week.",
    ],
  },
  {
    id: "2027-01-20",
    lines: [
      "The Recurring screen now says when a bill cost more than the time before.",
    ],
  },
  {
    id: "2027-01-19",
    lines: [
      "Each wishlist item now has a Can I afford it? button.",
    ],
  },
  {
    id: "2027-01-18",
    lines: [
      "New: on payday, Home shows a Payday plan: bills, savings and what's left to spend each day.",
    ],
  },
  {
    id: "2027-01-17",
    lines: [
      "New: Money you lent keeps track of who owes you, and what they've paid back.",
    ],
  },
  {
    id: "2027-01-16",
    lines: [
      "New: Yearly costs spreads bills that come every few months into a monthly amount to put aside.",
    ],
  },
  {
    id: "2027-01-15",
    lines: [
      "New: Can I afford it? Type a price and see what it does to your month.",
    ],
  },
  {
    id: "2027-01-14",
    lines: [
      "The Currency screen now shows rate history and a stress test for each currency you've added.",
    ],
  },
  {
    id: "2027-01-13",
    lines: [
      "Transfers and the wishlist now take any currency you've added, not only dollars and lira.",
    ],
  },
  {
    id: "2027-01-12",
    lines: [
      "Setup can now change the day your last cycle started, up to 14 days either way.",
    ],
  },
  {
    id: "2027-01-11",
    lines: [
      "Cash in dollars and cash in lira no longer both drop when you log a cash entry.",
    ],
  },
  {
    id: "2027-01-09",
    lines: [
      "Net worth's lists now have a line between rows, so each amount reads beside its name.",
    ],
  },
  {
    id: "2027-01-08",
    lines: [
      "Moving your payday later now ends the cycle you're in the day before the new payday.",
    ],
  },
  {
    id: "2027-01-07",
    lines: [
      '"My salary came early" is now in Setup too, beside your payday.',
    ],
  },
  {
    id: "2027-01-06",
    lines: [
      'Paid a few days ago? "I got paid today" lets you pick the day your salary came.',
    ],
  },
  {
    id: "2027-01-05",
    lines: [
      '"I got paid today" can be a one-off, so your payday goes back to its usual day next month.',
    ],
  },
  {
    id: "2027-01-04",
    lines: [
      "Two open ESSA tabs no longer undo each other's changes: each keeps what the other saved.",
    ],
  },
  {
    id: "2027-01-03",
    lines: [
      "A new account's first payday applies at once, so its first cycle runs a normal length.",
    ],
  },
  {
    id: "2027-01-01",
    lines: [
      "Deleting an account that was never backed up no longer warns about a server copy it never had.",
    ],
  },
  {
    id: "2026-12-31",
    lines: [
      "The PDF report's Spent and Saved now match Home: money you save no longer counts as spending.",
    ],
  },
  {
    id: "2026-12-30",
    lines: [
      "Home says when an amount in another currency isn't counted because that currency has no rate yet.",
    ],
  },
  {
    id: "2026-12-28",
    lines: [
      "Balance Check now closes the cycle that just ended, so spending you log afterwards always counts.",
    ],
  },
  {
    id: "2026-12-27",
    lines: [
      "What you paid toward goals this period counts each payment at the rate on the day you paid it.",
    ],
  },
  {
    id: "2026-12-25",
    lines: [
      "A balance you keep in lira adds up in lira, so a change in the rate no longer shifts it.",
    ],
  },
  {
    id: "2026-12-24",
    lines: [
      "Recovering with a wrong code no longer empties an account that was never backed up.",
    ],
  },
  {
    id: "2026-12-23",
    lines: [
      "Amounts and rates typed with a comma, like 12,50, now save as 12.50.",
    ],
  },
  {
    id: "2026-12-22",
    lines: [
      'The health score\'s savings line is now called "Savings against target", which is what it scores.',
    ],
  },
  {
    id: "2026-12-21",
    lines: [
      "Home's saving tip uses your own target, and doesn't cheer when you spend past your income.",
    ],
  },
  {
    id: "2026-12-20",
    lines: [
      "Home shows what's left after spending and saving, and by how much spending passed your income.",
    ],
  },
  {
    id: "2026-12-19",
    lines: [
      "The savings score counts only what your income covered, so spending past it shows.",
    ],
  },
  {
    id: "2026-12-18",
    lines: [
      "The debt-free date stays the same all month, instead of moving each time you spend.",
      "A bill with a set total asks for its last, smaller payment, not another full one.",
      "Income history in Setup shows each past cycle with its own dates after you change your payday.",
    ],
  },
  {
    id: "2026-12-17",
    lines: [
      'Salary came early? Tap "My salary came early" when you log it, and it counts from payday.',
      "Move your payday to a day that has passed, and the cycle you're in runs on to it.",
      "Setup can start the cycle you're in on your new payday.",
      '"I got paid today" in Setup starts this month\'s cycle on the day your salary comes.',
    ],
  },
];

export const WHATS_NEW = { get title() { return t("What's new"); }, get ok() { return t("Got it"); } };

/** The newest note this device showed. Beside the data, not in it, like the theme; "essa_" so the phone app keeps it. */
export const SEEN_KEY = "essa_whats_new_seen";
/** Longest line: two lines on a phone. */
export const MAX_LINE = 100;
/** At most this many unseen releases show at once, newest first. */
export const MAX_SHOWN = 3;

/**
 * What to show, given the newest note this device showed (`seen`, null before the first time) and whether the
 * account holds anything. `seen` in the answer is what Got it stores; `markNow` says to store it straight away,
 * when nothing shows: a new account, or newer releases that have no lines.
 */
export function notesToShow(
  releases: readonly Release[],
  seen: string | null,
  hasData: boolean,
): { show: Release[]; seen: string | null; markNow: boolean } {
  if (releases.length === 0) return { show: [], seen: null, markNow: false };
  const newest = releases[0].id;
  if (seen === null && !hasData) return { show: [], seen: newest, markNow: true };
  const unseen = seen === null ? [releases[0]] : releases.filter((r) => r.id > seen).slice(0, MAX_SHOWN);
  const show = unseen.filter((r) => r.lines.length > 0);
  return { show, seen: newest, markNow: unseen.length > 0 && show.length === 0 };
}

export function readSeen(): string | null {
  try { return localStorage.getItem(SEEN_KEY); } catch { return null; }
}

export function storeSeen(id: string): void {
  try { localStorage.setItem(SEEN_KEY, id); } catch { /* storage full or blocked: it shows again next time */ }
}
