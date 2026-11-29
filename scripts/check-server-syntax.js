const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
function filesUnder(folder) {
  return fs.readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(folder, entry.name);
    if (entry.isDirectory())
      return entry.name === "uploads" ? [] : filesUnder(file);
    return entry.isFile() && entry.name.endsWith(".js") ? [file] : [];
  });
}
function check(files, stdio = "inherit") {
  let passed = true;
  for (const file of files) {
    const result = spawnSync(process.execPath, ["--check", file], { stdio });
    if (result.status !== 0) passed = false;
  }
  return passed;
}
if (require.main === module) {
  const root = path.resolve(__dirname, "..");
  const files = ["server", "scripts", "ops"].flatMap((folder) =>
    filesUnder(path.join(root, folder)),
  );
  process.exitCode = check(files) ? 0 : 1;
}
module.exports = { filesUnder, check };
