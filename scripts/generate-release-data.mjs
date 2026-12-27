import { readFileSync, writeFileSync } from "node:fs";

const { version } = JSON.parse(readFileSync("package.json", "utf8"));
if (!/^\d+\.\d+\.\d+$/.test(version)) throw Error("Invalid release version");
const changelog = readFileSync("CHANGELOG.md", "utf8");
const source = `// Generated during version preparation.\nexport const releaseVersion = ${JSON.stringify(version)};\nexport const releaseChangelog = ${JSON.stringify(changelog)};\n`;
writeFileSync("src/release-data.ts", source);
