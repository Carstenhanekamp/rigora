import type { Field } from "@rigora/protocol";

// Field rules of the Content screen (plan 0034). No Node imports: the screen uses these while the user types.

// Field types the form edits (plans 0057, 0058): the simple ones, rich text (as Markdown), an upload or relationship to
// one collection, a group or array whose fields the index knows, and blocks with at least one known block type (plan
// 0061). Json and fields that point to more than one collection are shown read only, to edit in Payload's admin.
const EDITABLE = ["text", "textarea", "number", "checkbox", "select", "date", "email", "richText"];
// shortcut: a select with hasMany is read only; add a multi-select when a project needs it.
// Fields that are read only or hidden in the collection config are never edited here either.
export function editable(f: Field): boolean {
  if (f.readOnly || f.hidden) return false;
  if (f.type === "upload" || f.type === "relationship") return f.relationTo?.length === 1;
  if (f.type === "group" || f.type === "array") return !!f.fields?.some(editable);
  if (f.type === "blocks") return !!f.blocks?.length;
  return EDITABLE.includes(f.type) && !f.list;
}
// The block type of a row of a blocks field; undefined: a type the index does not know (the row stays as it is).
export const blockOf = (f: Field, row: unknown) => f.blocks?.find((b) => !!row && typeof row === "object" && b.slug === (row as { blockType?: unknown }).blockType);
export const UPLOAD_MAX = 10 * 1024 * 1024; // a new photo from the Content screen

// An array whose rows are one photo each: shown as a gallery.
export const gallery = (f: Field) => f.type === "array" && f.fields?.length === 1 && f.fields[0].type === "upload" && !f.fields[0].list;

const SIMPLE = ["text", "email", "number", "select", "date", "checkbox"];

// "vatNumber" → "Vat number", "first_name" → "First name".
export function humanize(name: string): string {
  const s = name
    .replace(/[_-]+/g, " ")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

// A field as the form names it: Payload's label, else its name as words.
export const fieldLabel = (f: { name: string; label?: string }) => f.label ?? humanize(f.name);

// The field shown as a record's name: admin.useAsTitle, else title or name, else the first text field, else the id.
export function titleField(fields: Field[], useAsTitle?: string): string {
  const text = (f: Field) => (f.type === "text" || f.type === "email") && !f.list;
  const f = fields.find((x) => x.name === useAsTitle) ?? fields.find((x) => (x.name === "title" || x.name === "name") && text(x)) ?? fields.find(text);
  return f?.name ?? "id";
}

// Up to three more simple fields as table columns, in the collection's order.
export const columnsOf = (fields: Field[], title: string) => fields.filter((f) => f.name !== title && SIMPLE.includes(f.type) && !f.list).slice(0, 3);

const pad = (n: number) => String(n).padStart(2, "0");
const valid = (v: unknown): v is string => typeof v === "string" && v !== "" && !Number.isNaN(Date.parse(v));

// <input type="date"> works in local days.
export const dateInput = (iso: unknown) => {
  if (!valid(iso)) return "";
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
// A new day keeps the old value's time of day; a first date gets noon, so no time zone moves it to another day.
export function fromDateInput(value: string, old?: unknown): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return null;
  const d = valid(old) ? new Date(old) : new Date(2000, 0, 1, 12);
  d.setFullYear(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return d.toISOString();
}

// One short line per value, for the table and the read-only fields.
export function cellText(f: Field | undefined, v: unknown): string {
  if (v === null || v === undefined || v === "") return "";
  if (f?.type === "checkbox" || typeof v === "boolean") return v ? "Ja" : "Nee";
  if (f?.type === "date" && valid(v)) return new Date(v).toLocaleDateString("nl-NL", { day: "numeric", month: "short", year: "numeric" });
  if (f?.type === "relationship" || f?.type === "upload") {
    const id = (x: unknown) => (x && typeof x === "object" ? ((x as { value?: unknown; id?: unknown }).value ?? (x as { id?: unknown }).id) : x); // depth 0: an id, or { relationTo, value }
    return Array.isArray(v) ? v.map((x) => `#${String(id(x))}`).join(", ") : `#${String(id(v))}`;
  }
  if (Array.isArray(v)) return v.length === 1 ? "1 item" : `${v.length} items`;
  if (typeof v === "object") return f?.type === "richText" ? "Opgemaakte tekst" : "Samengesteld veld";
  return String(v);
}

// "gallery.1.image" → "Gallery 2 › Image", with the labels of the collection file.
export function pathLabel(fields: Field[], path: string): string {
  const out: string[] = [];
  let level: Field[] | undefined = fields;
  for (const part of path.split(".")) {
    if (/^\d+$/.test(part)) {
      out[out.length - 1] += ` ${Number(part) + 1}`;
      continue;
    }
    const f: Field | undefined = level?.find((x) => x.name === part);
    out.push(f ? fieldLabel(f) : humanize(part));
    level = f?.type === "blocks" ? f.blocks?.flatMap((b) => b.fields ?? []) : f?.fields;
  }
  return out.join(" › ");
}
// What Payload would refuse on Opslaan (plan 0059), checked before the save so the form says it at the field.
// Only the editable fields: the rest cannot be fixed here. Payload checks again, and its answer stays the last word.
// shortcut: no custom validate functions, unique values or conditions; Payload's answer covers those.
const empty = (v: unknown) => v == null || v === "" || (Array.isArray(v) && !v.length);
export function problems(fields: Field[], values: Record<string, unknown>, at = ""): { path: string; message: string }[] {
  const out: { path: string; message: string }[] = [];
  for (const f of fields) {
    // A top-level field missing from values was not shown (no read access): Payload keeps it as it is.
    if (!editable(f) || (!at && !(f.name in values))) continue;
    const v = values[f.name];
    const path = at + f.name;
    const add = (message: string) => out.push({ path, message });
    const rows = Array.isArray(v) ? v.length : 0;
    if (f.type === "group") {
      out.push(...problems(f.fields ?? [], (v && typeof v === "object" ? v : {}) as Record<string, unknown>, `${path}.`));
      continue;
    }
    if (f.required && !f.filled && f.type !== "checkbox" && empty(v)) {
      add(f.type === "array" ? "minstens 1 rij" : f.type === "blocks" ? "minstens 1 blok" : "verplicht");
      continue;
    }
    if (empty(v)) continue;
    const unit = f.type === "array" ? "rijen" : f.type === "blocks" ? "blokken" : "keuzes";
    if (f.minRows !== undefined && rows < f.minRows) add(`minstens ${f.minRows} ${unit}`);
    if (f.maxRows !== undefined && rows > f.maxRows) add(`hoogstens ${f.maxRows} ${unit}`);
    if (typeof v === "string" && f.minLength !== undefined && v.length < f.minLength) add(`minstens ${f.minLength} tekens`);
    if (typeof v === "string" && f.maxLength !== undefined && v.length > f.maxLength) add(`hoogstens ${f.maxLength} tekens (nu ${v.length})`);
    if (f.type === "email" && typeof v === "string" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) add("geen geldig e-mailadres");
    if (f.type === "number") {
      const n = Number(String(v).replace(",", ".")); // as cleanValue reads "1,5"
      if (Number.isNaN(n)) add("geen getal");
      else if (f.min !== undefined && n < f.min) add(`minstens ${f.min}`);
      else if (f.max !== undefined && n > f.max) add(`hoogstens ${f.max}`);
    }
    if (f.type === "array" && Array.isArray(v)) v.forEach((row, i) => out.push(...problems(f.fields ?? [], (row && typeof row === "object" ? row : {}) as Record<string, unknown>, `${path}.${i}.`)));
    if (f.type === "blocks" && Array.isArray(v)) v.forEach((row, i) => out.push(...problems(blockOf(f, row)?.fields ?? [], row as Record<string, unknown>, `${path}.${i}.`)));
  }
  return out;
}
