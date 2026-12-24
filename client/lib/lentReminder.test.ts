// A reminder for money you lent (owner, 24 Dec 2026: "Continue the improvement"; feature 6 of the ESSA deep dive;
// plan docs/plans/lent-reminder.md). A friendly message you can edit, copy or open in WhatsApp and send yourself.
// ESSA sends nothing.
import { describe, it, expect } from "vitest";
import { lentReminderText, whatsappLink } from "./lentReminder";

describe("the reminder's words", () => {
  it("names the amount and the day, kindly", () => {
    expect(lentReminderText({ person: "Rami", amount: "$200", owed: "$200", date: "01/12/2026", partly: false }))
      .toBe("Hi Rami, just a friendly reminder about the $200 I lent you on 01/12/2026. Whenever suits you is fine.");
  });

  it("after part was paid back, names what's still owed", () => {
    expect(lentReminderText({ person: "Rami", amount: "$200", owed: "$150", date: "01/12/2026", partly: true }))
      .toBe("Hi Rami, just a friendly reminder about the $150 still to come of the $200 I lent you on 01/12/2026. Whenever suits you is fine.");
  });
});

describe("the WhatsApp link", () => {
  it("opens WhatsApp with the words filled in and no number, so you pick the chat", () => {
    expect(whatsappLink("Hi Rami, 50% & more?")).toBe("https://wa.me/?text=Hi%20Rami%2C%2050%25%20%26%20more%3F");
  });
});
