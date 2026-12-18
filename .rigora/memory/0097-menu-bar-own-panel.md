# 0097 Menu bar activity: our own panel, not a native menu

Date: 2026-12-18

## Choice
The menu bar item (plan 0066) opens a small window of our own with React content, not a native macOS menu. The
window is created hidden at startup and only shown and hidden after that.

## Why
The maintainer compared both on the canvas and preferred the panel, as long as it is not slower. A native menu opens
instantly but holds only text: no coloured ring, no progress bars, no step list as on Overview. A panel that is
created on each click would take a moment to open; created once and kept hidden it opens at once, for the cost of
one more webview in memory. Native menu keyboard and VoiceOver support is the thing we give up, so the panel must use
real buttons and close on Escape.
