---
status: accepted
date: 2026-12-22
---

# A large database diagram shows the lines of one table at a time

**Decision.** With more than twelve tables the Database diagram draws only the lines of the table you point at, and a click puts that table in the middle with its neighbours on both sides (plan 0072, steps 7 and 8). Up to twelve tables all lines stay.

**Why.** In a real database of 65 tables there were 127 lines, more than half of them to two tables (users and teams), and two thirds ran further than two rows, so the other end was off screen. Per table it is small: half of the tables have two neighbours or fewer, nine in ten at most six.

**Alternatives.**
- A layout library that orders the tables by relation: a new dependency, and two tables that everything points to still make a knot.
- A colour per relation: as many lines, and colour is only for data and status.
