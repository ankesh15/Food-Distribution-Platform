// Offline snapshot tool. No saved .env import; operators supply explicit URI/key files.
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const crypto = require("node:crypto");
const { spawn } = require("node:child_process");
const { pipeline } = require("node:stream/promises");
const { MongoClient } = require("mongoose").mongo;
const magic = Buffer.from("FOODSHARE-BACKUP-1\n");
async function command(program, args) {
  await new Promise((resolve, reject) => {
    const child = spawn(program, args, { stdio: "ignore" });
    child.once("error", () => reject(new Error(`${program} unavailable`)));
    child.once("exit", (code) =>
      code === 0 ? resolve() : reject(new Error(`${program} failed`)),
    );
  });
}
function readKey(file) {
  const text = fs.readFileSync(file, "utf8").trim();
  if (!/^[a-f0-9]{64}$/i.test(text))
    throw new Error("Backup key must be 32 random bytes encoded as hex");
  return Buffer.from(text, "hex");
}
async function encrypt(input, output, key) {
  const nonce = crypto.randomBytes(12),
    cipher = crypto.createCipheriv("aes-256-gcm", key, nonce);
  const head = Buffer.concat([magic, nonce]);
  cipher.setAAD(head);
  const file = fs.createWriteStream(output, { flags: "wx", mode: 0o600 });
  file.write(head);
  await pipeline(fs.createReadStream(input), cipher, file);
  fs.appendFileSync(output, cipher.getAuthTag());
}
async function decrypt(input, output, key) {
  const handle = await fs.promises.open(input, "r");
  try {
    const { size } = await handle.stat();
    const headerLength = magic.length + 12;
    if (size <= headerLength + 16) throw new Error("Invalid backup");
    const head = Buffer.alloc(headerLength);
    const tag = Buffer.alloc(16);
    if ((await handle.read(head, 0, head.length, 0)).bytesRead !== head.length ||
        (await handle.read(tag, 0, tag.length, size - tag.length)).bytesRead !== tag.length ||
        !head.subarray(0, magic.length).equals(magic)) {
      throw new Error("Invalid backup version");
    }
    const cipher = crypto.createDecipheriv("aes-256-gcm", key, head.subarray(magic.length));
    cipher.setAAD(head);
    cipher.setAuthTag(tag);
    const outputHandle = fs.openSync(output, "wx", 0o600);
    try {
      await pipeline(
        handle.createReadStream({ start: headerLength, end: size - tag.length - 1, autoClose: false }),
        cipher,
        fs.createWriteStream(output, { fd: outputHandle }),
      );
    } catch {
      fs.rmSync(output, { force: true });
      throw new Error("Backup integrity verification failed");
    }
  } finally {
    await handle.close();
  }
}
async function withDatabase(file, action) {
  const uri = fs.readFileSync(file, "utf8").trim();
  if (
    !/^mongodb(\+srv)?:\/\//.test(uri) ||
    !/\/[A-Za-z0-9_-]+(?:\?|$)/.test(uri)
  )
    throw new Error("Explicit MongoDB URI file required");
  const client = await new MongoClient(uri, {
    serverSelectionTimeoutMS: 5000,
  }).connect();
  try {
    const db = client.db();
    if (
      !/^[A-Za-z0-9_-]{1,63}$/.test(db.databaseName) ||
      ["admin", "local", "config"].includes(db.databaseName)
    )
      throw new Error("Explicit application database required");
    return await action(db, uri);
  } finally {
    await client.close();
  }
}
function restoreConnection(uri) {
  const match =
    /^(mongodb(?:\+srv)?:\/\/[^/]+)\/([A-Za-z0-9_-]+)(?:\?(.*))?$/.exec(uri);
  if (!match) throw new Error("Explicit application database required");
  const parameters = new URLSearchParams(match[3] || "");
  // Removing the tool's db filter must preserve the original authentication database.
  if (match[1].includes("@") && !parameters.has("authSource"))
    parameters.set("authSource", match[2]);
  return match[1] + "/" + (parameters.size ? "?" + parameters : "");
}
async function collectionCounts(db) {
  const collections = await db
    .listCollections({ type: "collection" }, { nameOnly: true })
    .toArray();
  if (
    collections.length > 1000 ||
    collections.some((item) => !/^[A-Za-z0-9_]{1,120}$/.test(item.name))
  )
    throw new Error("Unsupported snapshot collection");
  return Promise.all(
    collections.map(async (item) => ({
      name: item.name,
      count: await db
        .collection(item.name)
        .countDocuments({}, { hint: "_id_", maxTimeMS: 30000 }),
    })),
  );
}

async function copyUploads(source, destination, allowExistingEmpty = false) {
  if (fs.existsSync(destination)) {
    const stat = fs.lstatSync(destination);
    if (
      !allowExistingEmpty ||
      !stat.isDirectory() ||
      stat.isSymbolicLink() ||
      fs.readdirSync(destination).length
    )
      throw new Error("Empty upload destination required");
  } else fs.mkdirSync(destination);
  for (const item of fs.readdirSync(source, { withFileTypes: true })) {
    if (
      !item.isFile() ||
      !/^[A-Za-z0-9_.-]+$/.test(item.name) ||
      item.name.startsWith(".")
    )
      throw new Error("Unsafe upload entry");
    fs.copyFileSync(
      path.join(source, item.name),
      path.join(destination, item.name),
      fs.constants.COPYFILE_EXCL,
    );
  }
}
async function run({ mode, file, uriFile, keyFile, uploads, apply = false }) {
  if (!["backup", "restore"].includes(mode) || !file || !keyFile || !uploads)
    throw new Error(
      "Usage: backup.js backup|restore FILE; set FOODSHARE_BACKUP_URI_FILE, FOODSHARE_BACKUP_KEY_FILE, UPLOAD_DIR. Restore is dry-run unless --apply.",
    );
  const key = readKey(keyFile),
    temp = fs.mkdtempSync(path.join(os.tmpdir(), "foodshare-backup-"));
  fs.chmodSync(temp, 0o700);
  try {
    const archive = path.join(temp, "snapshot.tar"),
      bundle = path.join(temp, "bundle");
    if (mode === "backup") {
      fs.mkdirSync(bundle);
      await copyUploads(uploads, path.join(bundle, "uploads"));
      await withDatabase(uriFile, async (db, uri) => {
        const config = path.join(temp, "mongo.yml");
        fs.writeFileSync(config, `uri: ${JSON.stringify(uri)}\n`, {
          mode: 0o600,
        });
        await command("mongodump", [
          "--config",
          config,
          "--archive=" + path.join(bundle, "database.archive"),
          "--gzip",
        ]);
        fs.writeFileSync(
          path.join(bundle, "manifest.json"),
          JSON.stringify({
            version: 1,
            database: db.databaseName,
            collections: await collectionCounts(db),
            createdAt: new Date().toISOString(),
            consistency:
              "quiesce all writers for a consistent cross-collection snapshot",
          }),
        );
      });
      await command("tar", [
        "-cf",
        archive,
        "-C",
        bundle,
        "manifest.json",
        "database.archive",
        "uploads",
      ]);
      await encrypt(archive, file, key);
      return { status: "encrypted", bytes: fs.statSync(file).size };
    }
    await decrypt(file, archive, key); // Authenticate before extracting anything or connecting a database.
    // The authenticated archive was created by this tool. Still reject paths, links and unexpected entries.
    const { execFileSync } = require("node:child_process");
    const names = execFileSync("tar", ["-tf", archive], {
      encoding: "utf8",
      maxBuffer: 16 * 1024 * 1024,
    })
      .trim()
      .split("\n");
    if (
      names.some(
        (name) =>
          !/^(manifest\.json|database\.archive|uploads\/|uploads\/[A-Za-z0-9_][A-Za-z0-9_.-]*)$/.test(
            name,
          ),
      )
    )
      throw new Error("Unsafe archive paths");
    const listing = execFileSync("tar", ["-tvf", archive], {
      encoding: "utf8",
      maxBuffer: 16 * 1024 * 1024,
    });
    if (
      listing
        .split("\n")
        .filter(Boolean)
        .some((line) => !["-", "d"].includes(line[0]))
    )
      throw new Error("Archive links are prohibited");
    fs.mkdirSync(bundle);
    await command("tar", [
      "-xf",
      archive,
      "-C",
      bundle,
      "--no-same-owner",
      "--no-same-permissions",
    ]);
    const manifest = JSON.parse(
      fs.readFileSync(path.join(bundle, "manifest.json")),
    );
    if (
      manifest.version !== 1 ||
      !/^[A-Za-z0-9_-]{1,63}$/.test(manifest.database) ||
      !Array.isArray(manifest.collections) ||
      manifest.collections.length > 1000 ||
      manifest.collections.some(
        (item) =>
          !/^[A-Za-z0-9_]{1,120}$/.test(item.name) ||
          !Number.isSafeInteger(item.count) ||
          item.count < 0,
      )
    )
      throw new Error("Invalid manifest");
    if (!apply)
      return {
        status: "verified-dry-run",
        files: names.length,
        createdAt: manifest.createdAt,
      };
    if (fs.existsSync(uploads) && fs.readdirSync(uploads).length)
      throw new Error("Restore requires an empty upload destination");
    await withDatabase(uriFile, async (db, uri) => {
      if ((await db.listCollections().toArray()).length)
        throw new Error(
          "Restore requires a new empty database; existing data is never overwritten",
        );
      const config = path.join(temp, "mongo.yml");
      fs.writeFileSync(
        config,
        `uri: ${JSON.stringify(restoreConnection(uri))}\n`,
        {
          mode: 0o600,
        },
      );
      await command("mongorestore", [
        "--config",
        config,
        "--archive=" + path.join(bundle, "database.archive"),
        "--gzip",
        "--nsInclude=" + manifest.database + ".*",
        "--nsFrom=" + manifest.database + ".*",
        "--nsTo=" + db.databaseName + ".*",
        "--stopOnError",
      ]);
      const restored = new Map(
        (await collectionCounts(db)).map((item) => [item.name, item.count]),
      );
      if (
        manifest.collections.some(
          (item) => restored.get(item.name) !== item.count,
        )
      )
        throw new Error("Restored counts differ from snapshot");
    });
    await copyUploads(path.join(bundle, "uploads"), uploads, true);
    return { status: "restored-to-empty-target", files: names.length };
  } finally {
    key.fill(0);
    fs.rmSync(temp, { recursive: true, force: true });
  }
}
if (require.main === module)
  run({
    mode: process.argv[2],
    file: process.argv[3],
    uriFile: process.env.FOODSHARE_BACKUP_URI_FILE,
    keyFile: process.env.FOODSHARE_BACKUP_KEY_FILE,
    uploads: process.env.UPLOAD_DIR,
    apply: process.argv.includes("--apply"),
  })
    .then((value) => console.log(JSON.stringify(value)))
    .catch((error) => {
      console.error(
        "Backup operation failed; verify tools, secret files, archive integrity and empty restore destination.",
      );
      process.exitCode = 1;
    });
module.exports = {
  encrypt,
  decrypt,
  readKey,
  run,
  restoreConnection,
  copyUploads,
};
