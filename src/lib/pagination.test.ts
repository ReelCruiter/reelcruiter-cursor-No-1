import { describe, expect, it } from "vitest";
import { hasMorePages, mergeUniqueById } from "./pagination";
describe("pagination", () => {
  it("knows when another page may exist", () => { expect(hasMorePages(50)).toBe(true); expect(hasMorePages(49)).toBe(false); });
  it("merges pages without duplicates", () => { expect(mergeUniqueById([{id:"1"}],[{id:"1"},{id:"2"}]).map(x=>x.id)).toEqual(["1","2"]); });
});
