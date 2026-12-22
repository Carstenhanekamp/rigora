import type { DataTable } from "@rigora/protocol";
import { expect, it } from "vitest";
import { matchTables, relationsOf } from "./Database.tsx";

const table = (name: string, ...to: string[]): DataTable => ({ name, kind: "table", source: "supabase", file: "x.sql", fields: to.map((t) => ({ name: `${t}_id`, type: "uuid", relationTo: [t] })) });

const all = [table("team_members", "teams", "profiles", "profiles"), table("old_teams"), table("teams", "profiles", "teams", "auth.users"), table("profiles")];

it("puts the best match of a search first", () => {
  expect(matchTables(all, " TEAMS ")).toEqual(["teams", "old_teams"]);
  expect(matchTables(all, "team")).toEqual(["team_members", "teams", "old_teams"]);
  expect(matchTables(all, "")).toEqual([]);
  expect(matchTables(all, "zzz")).toEqual([]);
});

it("names the tables on both ends of a table's relations, once each, without itself and tables it does not know", () => {
  expect(relationsOf(all, "teams")).toEqual({ to: ["profiles"], by: ["team_members"] });
  expect(relationsOf(all, "profiles")).toEqual({ to: [], by: ["team_members", "teams"] });
  expect(relationsOf(all, "old_teams")).toEqual({ to: [], by: [] });
});
