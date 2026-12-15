# 0063 Menu bar on macOS only; the menu owns the shortcuts there

Date: 2026-12-15

## Choice
The native menu bar (board MacMenubalk, plan 0040) is built only on macOS, behind `#[cfg(target_os = "macos")]`. Windows and Linux keep the window without a menu bar and the JS shortcuts from decision 0042.

Menu clicks send one `menu` event with the item's id; App.tsx runs the same code as the shortcut or button, so there is one code path per action. On macOS the JS keydown handler is off: ⌘K, ⌘P, ⌘, and ⇧⌘C are menu accelerators, so a key press fires once. A new shortcut that should work on every system goes in `SHORTCUTS` and in `menu.rs`.

The frontend tells Rust when the project changes (`menu_state`), which greys out the project items and fills Recente projecten. No new capabilities: listening to events is in `core:default`, and app commands need no permission.

## Why
macOS draws the bar and expects one; Windows and Linux put a menu bar inside the window, which the design does not have. Turning off the JS handler on macOS instead of dropping the accelerators keeps the keys visible in the menu, as on the board.
