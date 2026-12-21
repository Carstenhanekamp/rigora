import type { Issue } from "@rigora/protocol";

// What an issue means, for someone who does not read code (plan 0068). Fixed text per kind of issue, so opening a row costs nothing.
export interface Explained {
  what: string;
  risk: string;
  sure: string; // and what Rigora did not check
  claude?: string; // none: Claude cannot solve this one
  you?: string[]; // what only the user can do
  learn?: string; // one rule for next time, for AGENTS.md
}

const CODE = "Sure: Rigora read this in the code. Not checked: whether something outside the code protects your site.";
const SITE = "Sure about the last time Rigora read your site. Not checked: changes you put live after that.";
const LOOKALIKE = "A scanner matched a known pattern. It can be a false alarm; Claude looks at the code around it first.";

const PAYLOAD: Record<string, Explained> = {
  "open-write": {
    what: "The rule that decides who may change this data always says yes, also to people who are not signed in.",
    risk: "A stranger can change or delete it.",
    sure: CODE,
    claude: "Allow changes and deletes only for people who are signed in and may do that. Reading stays as it is.",
    learn: 'Every collection gets an access rule. "Always yes" is only for reading public content.',
  },
  "open-create": {
    what: "Anyone can add new items here, also without signing in.",
    risk: "For a contact form this is right. For anything else, strangers can fill your database.",
    sure: "Sure about the rule. Rigora cannot tell whether you meant it, for example for a form.",
    claude: "Look at how it is used. A public form stays open; anything else needs an account.",
    learn: "Creating items without an account is only allowed for public forms.",
  },
  secret: {
    what: "The password that protects sign-ins is written in the code, or has a fixed text to fall back on.",
    risk: "Whoever reads the code can pretend to be any user, also an admin.",
    sure: CODE,
    claude: "Read the secret only from your private settings, and stop with a clear error when it is missing.",
    you: ["Set PAYLOAD_SECRET to a new long random text at your host before this goes live. Everyone has to sign in again after that."],
    learn: "Secrets come only from environment variables, never with a fallback in the code.",
  },
  "upload-alt": {
    what: "Images can be uploaded without a description.",
    risk: "People who use a screen reader miss what is on the image, and search engines do not understand it.",
    sure: CODE,
    claude: "Add a field for the description and ask for it with every new image.",
    learn: "Every upload collection has a required alt text field.",
  },
  "no-drafts": {
    what: "This content has no drafts: every save is online at once.",
    risk: "Half-finished text can be seen by visitors.",
    sure: CODE,
    claude: "Switch on drafts, so you can save first and publish later. This can need a database change; the pull request then says so.",
    learn: "Collections with public pages have drafts switched on.",
  },
};

const DOMAIN: Record<string, Explained> = {
  dns: {
    what: "This address does not lead to a server.",
    risk: "Visitors who type it see an error instead of your site.",
    sure: "Sure at the time of the check. A change of an address can take some hours to be seen everywhere.",
    you: ["Sign in where you bought the domain.", "Point the domain to your host. Hosting shows which record it needs.", "Come back and choose Check again on Domains."],
  },
  ssl: {
    what: "The certificate that makes the connection safe is missing, wrong or about to end.",
    risk: "Browsers show a warning in front of your site, and most visitors leave.",
    sure: "Sure: Rigora connected to the site and read the certificate.",
    you: ["Most hosts renew this by themselves. Open your host and look at the domain or certificate page.", "Renew the certificate there, or add the domain again if that is not possible."],
  },
  registration: {
    what: "The registration of this domain has ended or ends soon.",
    risk: "Your site and mail stop, and someone else can buy the domain.",
    sure: "Sure: the date comes from the public registry.",
    you: ["Sign in where you bought the domain.", "Renew it, and switch on automatic renewal."],
  },
  mail: {
    what: "Your domain does not say who may send mail in its name.",
    risk: "Others can send mail that looks like yours, and your own mail lands in spam more often.",
    sure: "Sure: Rigora read the public records of the domain.",
    you: ["Sign in where you manage the records of the domain (DNS).", "Add the record below. Do not remove other records.", "Come back and choose Check again on Domains."],
  },
  dkim: {
    what: "No signature for your mail was found.",
    risk: "Your mail can land in spam.",
    sure: "Not sure: a signature can have a name Rigora does not know.",
    you: ["Look in the settings of your mail provider for DKIM and follow the steps there."],
  },
};

const PAGE: Record<string, [what: string, risk: string, claude: string]> = {
  "title-missing": ["These pages have no title.", "Search engines make one up, and the browser tab is empty.", "Write a title for each page from what is on it."],
  "title-long": ["The title is too long for a search result.", "Google cuts it off, so the end is lost.", "Make it shorter, with the most important words first."],
  "title-short": ["The title is very short.", "It says little about the page, so fewer people click on it.", "Make it say what the page is about."],
  "description-missing": ["These pages have no short description.", "Search engines pick a piece of text themselves, often not the best one.", "Write a description of one or two sentences for each page."],
  "description-long": ["The description is too long for a search result.", "The end is cut off.", "Make it shorter."],
  "description-short": ["The description is very short.", "You leave room unused that could bring a visitor to the page.", "Say in one or two sentences what someone finds here."],
  h1: ["A page needs exactly one main heading. These have none, or more than one.", "Search engines and screen readers do not know what the page is about.", "Keep one main heading per page and make the others a smaller heading. It looks the same."],
  alt: ["Some images have no description.", "People who use a screen reader miss them, and they are not found in image search.", "Write a short description for each image."],
  status: ["These pages give an error when someone opens them.", "Visitors get stuck, and search engines remove the page.", "Find out why the page fails and repair it, or remove the links to it."],
  "canonical-missing": ["The pages do not say what their main address is.", "The same page at two addresses can compete with itself in Google.", "Add the main address to each page."],
  "canonical-other": ["These pages say that another page is the real one.", "Google then leaves this page out.", "Let each page name its own address, unless it really is a copy."],
  sitemap: ["The list of pages for search engines is missing or incomplete.", "New pages are found later, or not at all.", "Make the list from your own pages, so it stays complete."],
  blocked: ["These pages tell search engines to stay away.", "They do not show up in Google.", "Allow the pages that should be found. Private pages stay closed."],
  "robots-missing": ["Your site has no robots.txt, the file that tells search engines where they may look.", "They look everywhere, and they do not learn where your list of pages is.", "Add a robots.txt that lets search engines in and names your list of pages."],
  "robots-sitemap": ["Your robots.txt does not say where the list of your pages is.", "Search engines find new pages later.", "Add the address of sitemap.xml to robots.txt."],
  "sitemap-missing": ["Your site has no list of pages for search engines.", "New pages are found later or not at all.", "Add a sitemap.xml that is made from the pages of your site."],
  "sitemap-host": ["The list of pages names another domain than the one Rigora looked at.", "Search engines do not trust it for this site.", "Let the list use the real address of your site. If the other domain is right on purpose, it says so."],
  https: ["Your site opens over an unsafe connection.", "Browsers warn your visitors, and anyone on the same network can read along.", "Look for a setting in the project that causes this. HTTPS itself is switched on at your host."],
  "http-redirect": ["The unsafe address of your site does not send visitors on to the safe one.", "Someone who types the address without https stays on an unsafe page.", "Send every http address on to https, or say which setting at your host does this."],
  "ai-bots": ["Your robots.txt keeps out crawlers of AI search engines.", "ChatGPT, Claude or Perplexity cannot name your site as a source.", "Let these crawlers in. Ignore this one if you keep them out on purpose."],
  speed: ["Your homepage is slow, jumps while it loads, or reacts late.", "Visitors leave earlier, and Google counts it.", "Find what makes the homepage slow and solve the biggest cause first."],
  redirect: ["An address sends visitors on more than once.", "The page opens slower, and search engines can give up.", "Send visitors straight to the last address."],
  viewport: ["The page does not tell a phone how wide it is.", "On a phone the text is tiny.", "Add the setting that makes the page fit a phone."],
  mixed: ["The page is safe, but loads something over an unsafe connection.", "Browsers block it, so images or scripts can be missing.", "Load everything over a safe connection."],
  "ai-faq": ["This page has questions and answers, but does not mark them as such.", "Search engines and AI assistants do not see that these are answers.", "Add the mark-up for questions and answers. Nothing changes for visitors."],
  "ai-author": ["An article misses its author or date.", "Readers and search engines cannot tell who wrote it and whether it is still true.", "Show the author and date that your content already has."],
  "schema-modified": ["An article does not say when it was last changed.", "It can look older than it is.", "Add the date of the last change."],
  "ai-org": ["Your homepage does not say which organisation is behind it, in a form machines can read.", "Search engines and AI assistants know less about you.", "Add your name, address of the site and logo as mark-up. Nothing changes for visitors."],
  "ai-article": ["Your articles are not marked as articles.", "Search engines show them with less detail.", "Add the mark-up for articles. Nothing changes for visitors."],
};

export const explain = (i: Issue): Explained => {
  const [source, kind] = i.key.split(":");
  if (source === "payload" && PAYLOAD[kind]) return PAYLOAD[kind];
  if (source === "domain" && DOMAIN[kind]) return DOMAIN[kind];
  if (source === "findability") {
    const rule = i.key.split(":").at(-2)!; // the host stands before it when there are more sites
    const [what, risk, claude] = PAGE[rule] ?? ["Something on these pages can be better for search engines.", "The pages are harder to find.", "Change the pages so that Rigora no longer finds this."];
    return { what, risk, sure: SITE, claude };
  }
  if (source === "index")
    return {
      what: "Two components look almost the same, and this one is used less.",
      risk: "Nothing breaks. But a change to one is easily forgotten in the other, and they slowly start to differ.",
      sure: "Rigora compared the parts and settings of both. Not checked: whether they are different on purpose.",
      claude: "Let the places that use this one use the other, and remove the copy. If they differ on purpose, it says why.",
      learn: "Look for an existing component before making a new one.",
    };
  if (source === "git")
    return {
      what: "GitHub tried to build and test this branch, and that failed.",
      risk: "On your main branch, new work cannot go live. On another branch, it cannot be merged safely.",
      sure: "Sure: this comes from GitHub.",
      claude: "Read the log of the failed run, repair the cause and run the checks again.",
    };
  if (source === "memory")
    return {
      what: "A decision was written down without the reason.",
      risk: "Later nobody, also not Claude, knows why it was decided, so it can be turned back by mistake.",
      sure: "Sure: the reason in this file is still empty.",
      claude: "Look in the code and history for the reason and write it down. Where it cannot find one, it says so.",
    };
  if (kind === "gitleaks")
    return {
      what: "A key or password is saved in your project's history.",
      risk: "Everyone who has a copy of the project can read it. Removing it from the code does not remove it from the history, so the key itself must be replaced.",
      sure: "The text looks like a real key. Not checked: whether it still works. Rigora never tries it.",
      claude: "Take the key out of the code, and let the code read it from your private settings.",
      you: ["Make a new key at the service it belongs to.", "Put the new key in your private settings, here and at your host.", "Switch the old key off at that service."],
      learn: "Keys and passwords come only from environment variables, never from the code.",
    };
  if (kind === "osv")
    return {
      what: "A package your project uses has a weak spot that is publicly known.",
      risk: "Attackers know how it works. Whether your site can be attacked depends on how the package is used.",
      sure: "Sure about the version. Not checked: whether your code uses the weak part.",
      claude: "Update the package to a version without the leak, together with the packages that belong to it, and run all checks.",
    };
  if (kind === "semgrep") return { what: i.detail ?? "A piece of code looks like a known mistake.", risk: "Depending on where the data comes from, someone could misuse it.", sure: LOOKALIKE, claude: "Read the code around it. If it is a real problem it repairs it; if not, it says why." };
  return { what: i.detail ?? "An AI review marked this as a security problem.", risk: "See the finding for what someone could do with it.", sure: "An AI read your code and reported this. It can be a false alarm.", claude: "Check the finding first, and repair it if it is real." };
};

// Only what a pull request can change goes to Claude in a batch: a leaked key or a domain needs the user first.
export const needsYou = (i: Issue) => i.key.startsWith("domain:") || i.key.startsWith("scanner:gitleaks:");

// The code of these can have a key or password in it, so it never goes on the screen. Semgrep and the AI reviews name such a rule in
// the key or title; one too many hidden costs nothing.
export const hidesCode = (i: Issue) => /^(scanner:gitleaks|payload:secret):/.test(i.key) || (i.key.startsWith("scanner:") && /secret|passw|credential|token|hard-?_?coded|(api|private|access)[-_ ]?key/i.test(`${i.key} ${i.title}`));
