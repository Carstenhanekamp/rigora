---
status: accepted
date: 2026-12-14
---

# 0028: Focus keywords live in config.json and only touch the scores

**Decision.** A page's focus keyword is saved in `.rigora/config.json` under `findability.keywords`, per site origin and page path. Its rules (keyword in the title, in the meta description) are added when a report is read, so they count in the page's SEO score and the health, but they are not issues on the Issues page.

**Why.** A keyword is an editorial choice the team shares, like the site list (decision 0027), and must survive a new crawl, so it cannot live in the cached report. Keeping it out of the Issues page avoids a wave of new issues for every page someone gives a keyword.

**Alternatives.** Store it in the CMS or the page's metadata: Rigora does not write to the site. Count a missing keyword as a warning, as the board's mock-up does: it would drop every page's score by 7 the day this ships.
