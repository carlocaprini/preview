import { describe, expect, it } from "vitest";
import { productNotes } from "../src/ui/pages.ts";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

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

  it("generates version data from the new changelog when preparing a release", () => {
    const dir = mkdtempSync(join(tmpdir(), "preview-notes-"));
    try {
      mkdirSync(join(dir, "src"));
      writeFileSync(join(dir, "package.json"), '{"version":"1.2.0"}');
      writeFileSync(join(dir, "CHANGELOG.md"), changelog);
      execFileSync(process.execPath, [resolve("scripts/generate-release-data.mjs")], {cwd:dir});
      const generated = readFileSync(join(dir, "src/release-data.ts"), "utf8");
      expect(generated).toContain('releaseVersion = "1.2.0"');
      expect(generated).toContain("Share a document with a new link.");
    } finally {
      rmSync(dir, {recursive:true, force:true});
    }
  });
});
