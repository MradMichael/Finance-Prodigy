// TODO 137's plan: how large is the upload's body, plain and gzipped (level 6, CompressionStream's default), by number of
// entries? Synthetic accounts only: seed-162's shape, entries with 8-character ids (uid()), varied descriptions, amounts and dates.
const fs = require("fs");
const zlib = require("zlib");
const crypto = require("crypto");
const seed = require("./seeds/seed-162.json");
const base = seed.data || seed;
const WORDS = ("groceries bakery pharmacy taxi bus fuel rent internet phone electricity generator water gym cinema coffee lunch dinner " +
  "books gift clothes shoes repair plumber doctor dentist school tuition stationery charity mosque church parking toll laundry " +
  "haircut barber salon subscription streaming music games hardware software laptop charger cable furniture paint garden cat dog vet " +
  "insurance bank fee transfer cash exchange dollars lira market butcher fish vegetables fruit sweets manakish shawarma falafel " +
  "pizza burger sushi hummus tabbouleh knafeh juice water-bottles gas-cylinder delivery courier toters careem uber hotel flight " +
  "visa passport notary municipality ogero alfa touch generator-subscription dollar-fresh sayrafa").split(" ");
const CATS = ["Groceries", "Transport", "Dining", "Bills", "Health", "Shopping", "Home", "Education", "Gifts", "Travel", "Fees", "Other"];
const PAY = ["card", "cash", "bank"];
const BUCKETS = ["NEEDS", "WANTS", "SAVINGS"];
let r = 12345;
const rnd = () => ((r = (r * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = (a) => a[Math.floor(rnd() * a.length)];
function entry(i) {
  const day = new Date(Date.UTC(2024, 0, 1) + Math.floor(rnd() * 730) * 86400000);
  const made = new Date(day.getTime() + Math.floor(rnd() * 86400000)).toISOString();
  const usd = rnd() < 0.75;
  const words = 1 + Math.floor(rnd() * 4);
  const e = {
    id: Math.floor(rnd() * 2.8e12).toString(36).padStart(8, "0").slice(0, 8), // as lib/localData.ts uid(): 8 base-36 characters
    amount: usd ? Math.round(rnd() * 20000) / 100 : Math.round(rnd() * 5000) * 1000,
    currency: usd ? "USD" : "LBP",
    bucket: pick(BUCKETS),
    paymentMethod: pick(PAY),
    description: Array.from({ length: words }, () => pick(WORDS)).join(" ") + (rnd() < 0.3 ? " " + Math.floor(rnd() * 100) : ""),
    date: day.toISOString().slice(0, 10),
    createdAt: made,
    updatedAt: rnd() < 0.2 ? new Date(Date.parse(made) + Math.floor(rnd() * 9e8)).toISOString() : made,
  };
  if (rnd() < 0.6) e.category = pick(CATS);
  return e;
}
const rows = [];
for (const n of [50, 100, 150, 200, 250, 300, 500, 1000, 1481, 1800, 2000, 2200, 3000, 5000]) {
  const data = { ...base, transactions: Array.from({ length: n }, (_, i) => entry(i)) };
  const body = JSON.stringify({ email: "a@example.invalid", data, token: crypto.randomBytes(32).toString("hex"), baseSyncedAt: new Date().toISOString(), build: "2026-12-09T18:58:00.000Z" });
  const plain = Buffer.byteLength(body);
  const gz = zlib.gzipSync(body, { level: 6 }).length;
  rows.push({ n, plainKB: +(plain / 1024).toFixed(1), gzipKB: +(gz / 1024).toFixed(1), ratio: +(plain / gz).toFixed(1), plainFits: plain <= 60000, gzipFits: gz <= 60000 });
}
console.table(rows);
const out = process.argv[2];
if (out) fs.writeFileSync(out, JSON.stringify(rows, null, 1));
