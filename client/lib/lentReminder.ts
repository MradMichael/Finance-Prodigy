// A reminder for money you lent (owner, 24 Dec 2026: "Continue the improvement"; feature 6 of the ESSA deep dive; plan
// docs/plans/lent-reminder.md). The words of a friendly reminder, and a WhatsApp link that opens them for you to send
// yourself. Nothing here sends or stores anything. The words are a draft for the owner's word.

export function lentReminderText(p: { person: string; amount: string; owed: string; date: string; partly: boolean }): string {
  const what = p.partly ? `the ${p.owed} still to come of the ${p.amount}` : `the ${p.amount}`;
  return `Hi ${p.person}, just a friendly reminder about ${what} I lent you on ${p.date}. Whenever suits you is fine.`;
}

/** WhatsApp with the words filled in and no number: you pick the chat and press send. */
export function whatsappLink(text: string): string {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}
