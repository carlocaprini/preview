import { describe, expect, it } from "vitest";
import { productNotes } from "../src/ui/pages.ts";

describe("product release notes", () => {
  const changelog = `# Changelog
## 1.2.0
- <!-- novita -->Share a document with a new link.<!-- /novita -->
  The deployment uses a changed binding.
## 1.1.0
- <!-- novita -->Find older notes.<!-- /novita -->`;

  it("selects only the marked notes for the installed version", () => {
    expect(productNotes(changelog, "1.2.0")).toEqual(["Share a document with a new link."]);
    expect(productNotes(changelog, "1.1.0")).toEqual(["Find older notes."]);
  });

  it("does not fall back to technical notes for a missing or ambiguous version", () => {
    expect(productNotes(changelog, "2.0.0")).toEqual([]);
    expect(productNotes(`${changelog}\n## 1.2.0\nTechnical detail`, "1.2.0")).toEqual([]);
  });
});
