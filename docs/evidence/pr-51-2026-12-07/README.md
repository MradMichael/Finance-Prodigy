# PR #51: states shown by a chip or the muted colour; the glyph buttons' hover tint (TODO 162, 2026-12-07)

- **after2, 1280: the result.** Six themes on every screen, My Finances' sections, the sheets, Profile, About after a rating, and Setup with no income. The seed adds a deleted entry, a purged one, an ended recurring payment and a bought wishlist item.
  - All 498 glyph-button hovers show the tint, at 4.80:1 or more on it.
  - No enabled control is dimmed at rest; axe at rest finds nothing.
  - Profile's theme cards read about 1:1 in the in-page ratio, because their text sits in children drawn in each theme's own colours. axe passes them.
- **after, 390: the result.** The same states at rest. No enabled control dimmed; axe at rest none.
  - The "account button" state stopped: on a phone it opens a menu, not Profile. Profile is covered by the next state.
- **after, 1280: kept as evidence of a fault in the test script.** 41 of 498 hovers read no tint, always the first glyph on a screen. The script had just clicked the sidebar, or parked the mouse on it at (2,2). The sidebar widens while the mouse is on it and narrows when it leaves, moving the page 80 px, so the hover landed beside the button.
- **probe, probe2, probe3:** the runs that found that cause.
  - probe2 recorded the real mouse position, 80 px right of each button.
  - probe3 moved the mouse off the sidebar first: each button matched `:hover` and showed the tint.
