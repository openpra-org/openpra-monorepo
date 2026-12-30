import { nextWorkbookVersion } from "../WorkbookVersion";

describe("nextWorkbookVersion", () => {
  it.each([
    ["1", "2"],
    ["9", "10"],
    ["1.0", "2"],
    ["", "1"],
  ])("gives %s the next version %s", (version, next) => {
    expect(nextWorkbookVersion(version)).toBe(next);
  });
});
