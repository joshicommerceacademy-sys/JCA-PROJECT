// Raises the app version (client/package.json) - run it before every upload:
//   npm run version:bump            -> 1.1.0 -> 1.1.1   (small fix)
//   npm run version:bump -- minor   -> 1.1.1 -> 1.2.0   (new feature)
//   npm run version:bump -- major   -> 1.2.0 -> 2.0.0
// After the new build is deployed, everyone who has the site open sees an "Update" button.
import fs from "fs"
import path from "path"
import { fileURLToPath } from "url"

const file = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "package.json")
const text = fs.readFileSync(file, "utf8")
const pkg = JSON.parse(text)
const [major, minor, patch] = String(pkg.version).split(".").map((n) => Number(n) || 0)
const kind = process.argv[2] || "patch"
const next = kind === "major" ? [major + 1, 0, 0] : kind === "minor" ? [major, minor + 1, 0] : [major, minor, patch + 1]
pkg.version = next.join(".")
fs.writeFileSync(file, JSON.stringify(pkg, null, 2) + (text.endsWith("\n") ? "\n" : ""))
console.log(`Version: ${[major, minor, patch].join(".")} -> ${pkg.version}`)
