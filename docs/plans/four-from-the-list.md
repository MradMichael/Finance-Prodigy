# Four from the improvements list

Left on the owner's list since 20 to 26 Dec 2026. Owner, 26 Dec 2026: "Improve". Four pull requests, one behaviour each. Client
only: no server change, no schema change, and nothing already saved is rewritten. The wording is a draft for the owner's word.

## 1. A list of accounts that can't be read is kept

- The device keeps a list of its accounts, with the keys that open each one's data. A list that couldn't be read was taken for an
  empty one, so sign-in said "No account found ... sign up if this is your first time", and that sign-up replaced the list. The
  data was still there, and nothing could open it again (`unreadable-data.md` left this open).
- Whatever adds an account now keeps the old list first, under a key of its own. When it can't be kept, nothing is replaced.
  Changing your name or deleting an account no longer writes an empty list over it.
- One broken row no longer closes the other accounts: they open as before, and the row stays in the list as it is.
- Sign-in and account recovery say the list couldn't be read, in place of "No account found". A sign-up asks first.
- Signing in with a backup still works, and keeps the old list too.
- Delete account removes the kept list once no other account's data is left on the device.

Not covered: opening the old account from the kept list, which needs a list ESSA can read again.

Test: `lib/account-list-kept.test.ts`.
