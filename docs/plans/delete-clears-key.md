# Delete account clears the key and sync token, and warns only where a server copy can exist

Found in the live test, 18 Dec 2026 (F3), planned by the laptop's fix plans the same day. Owner's word, same day: "Go
with your picks" (an account that never synced gets no warning at all).

## What was wrong

- `signOut` clears the data key and the sync token before it returns; `deleteAccount` never did, so after a delete
  `essa_ek_v1` and `essa_st_v1` stayed in the tab's sessionStorage until it closed (seen live). The token is still a
  working server credential exactly when the server delete failed.
- Three per-account keys stayed behind: `essa_auto_pull_done_<id>` (seen live), `essa_sync_refused_<id>` and
  `essa_device_unlock_declined_<id>`.
- "Never synced, nothing on the server" was tested by a missing sync token, which the app never has after sign-up
  (sign-up signs in at once, and sign-in makes the token). So with the server out of reach, every account got the
  "a copy may still exist on the server" alert, including one that never had a server copy.

## The change

- `deleteAccount` (`lib/auth.ts`):
  - reads, before removing anything, whether this device ever synced: the account's own sync time, written only after
    a successful exchange with the server;
  - still calls the server delete whenever there's a token (it also removes a copy another device made);
  - clears the data key and the sync token after that call, whatever it returned or threw (they must come after it,
    since it needs the token), and on the path with no stored account too;
  - removes the three leftover keys;
  - returns `{ serverCleanupOk, everSynced }`.
- Profile shows its alert only when the server delete wasn't confirmed and this device had synced.
- Tests first: `lib/auth.delete-clears.test.ts` and `app/profile/page.delete-warning.test.tsx` (red on main). The
  existing never-synced test now also states `everSynced: false`.
- One What's new line, a draft for the owner's word.

No server change, no schema change, no data change.

## Not in this change

- An account synced only from another device, never this one, gets no alert on this device when the server delete
  fails. The server delete is still tried, and this device holds no sign of that copy.
