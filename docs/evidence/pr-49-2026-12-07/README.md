# PR #49: the 80% and 90% hover fades (TODO 160, 2026-12-07)

- **before, 1280:** main's build. Every control that fades on hover was hovered in three themes (Ivory, Aurora, Ledger), to measure the surface it sits on.
  - Its states after Profile stopped: the account button opens Profile. The after runs fixed that.
- **after, 1280:** this branch. Every remaining fade was hovered in six themes, with its ratio and axe's result in place, and axe ran at rest on each state.
  - Where the mouse's hover didn't take, the class's own fade was set, marked "(set)".
  - Profile's theme cards read about 1:1 in the in-page ratio, because their text sits in children drawn in each theme's own colours. axe, which reads the children, passes them.
- **after, 390:** this branch. Nothing hovers on a phone; axe ran at rest in six themes.
  - The "account button" state stopped: on a phone it opens a menu, not Profile. Profile is covered by the next state.
