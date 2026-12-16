import { describe, expect, it } from "vitest";
import { DEFAULTS, parseSettings, resolveMotion, resolveTheme } from "./appSettings.ts";

describe("parseSettings", () => {
  it("falls back to the defaults for missing, broken or wrong values", () => {
    expect(parseSettings(null)).toEqual(DEFAULTS);
    expect(parseSettings("{nope")).toEqual(DEFAULTS);
    expect(parseSettings('"text"')).toEqual(DEFAULTS);
    expect(parseSettings('{"theme":"blue","profile":"x","openLast":"yes","projectsDir":"","reduceMotion":1,"model":"opus; rm","effort":9,"review":"no","resume":"mail","aiLimit":-5}')).toEqual(DEFAULTS);
  });
  it("keeps valid values", () => {
    const s = { theme: "system", reduceMotion: false, projectsDir: "/Users/me/Sites", openLast: false, profile: "ship", model: "sonnet", effort: "max", review: false, resume: "cli", aiLimit: 0 };
    expect(parseSettings(JSON.stringify(s))).toEqual(s);
  });
});

describe("appearance", () => {
  it("follows the OS only for Systeem", () => {
    expect(resolveTheme("system", true)).toBe("dark");
    expect(resolveTheme("system", false)).toBe("light");
    expect(resolveTheme("light", true)).toBe("light");
    expect(resolveTheme("dark", false)).toBe("dark");
  });
  it("follows the OS for motion until the user chose", () => {
    expect(resolveMotion(undefined, true)).toBe(true);
    expect(resolveMotion(false, true)).toBe(false);
    expect(resolveMotion(true, false)).toBe(true);
  });
});
