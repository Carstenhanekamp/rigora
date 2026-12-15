import { expect, it } from "vitest";
import { changeText } from "./activity.ts";

it("compares the commits with the period before", () => {
  expect(changeText(59, 50)).toBe("↑ 18%");
  expect(changeText(10, 40)).toBe("↓ 75%");
  expect(changeText(7, 7)).toBe("0%");
  expect(changeText(0, 3)).toBe("↓ 100%");
  expect(changeText(5, 0)).toBeUndefined();
});
