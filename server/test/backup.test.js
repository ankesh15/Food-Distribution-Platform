const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");
const { encrypt, decrypt } = require("../../ops/backup");
test("backup encryption authenticates metadata/ciphertext, rejects wrong keys and never overwrites outputs", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "foodshare-backup-test-"));
  const key = crypto.randomBytes(32);
  try {
    const raw = path.join(dir, "raw"),
      enc = path.join(dir, "enc"),
      plain = path.join(dir, "plain");
    fs.writeFileSync(raw, "controlled fixture private bytes");
    await encrypt(raw, enc, key);
    expect(fs.readFileSync(enc).includes(Buffer.from("private bytes"))).toBe(
      false,
    );
    await decrypt(enc, plain, key);
    expect(fs.readFileSync(plain)).toEqual(fs.readFileSync(raw));
    const truncated = path.join(dir, "truncated");
    const rejectedOutput = path.join(dir, "incomplete");
    fs.writeFileSync(truncated, fs.readFileSync(enc).subarray(0, 20));
    await expect(decrypt(truncated, rejectedOutput, key)).rejects.toThrow("Invalid backup");
    expect(fs.existsSync(rejectedOutput)).toBe(false);
    await expect(decrypt(enc, plain, key)).rejects.toThrow();
    expect(fs.readFileSync(plain)).toEqual(fs.readFileSync(raw));
    await expect(encrypt(raw, enc, key)).rejects.toThrow();
    await expect(
      decrypt(enc, path.join(dir, "wrong"), crypto.randomBytes(32)),
    ).rejects.toThrow("integrity");
    expect(fs.existsSync(path.join(dir, "wrong"))).toBe(false);
    const bytes = fs.readFileSync(enc);
    bytes[bytes.length - 20] ^= 1;
    fs.writeFileSync(enc, bytes);
    await expect(decrypt(enc, path.join(dir, "tampered"), key)).rejects.toThrow(
      "integrity",
    );
    expect(fs.existsSync(path.join(dir, "tampered"))).toBe(false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("authenticated archives still reject traversal and links before extraction or database access", async () => {
  const { execFileSync } = require("node:child_process");
  const { run } = require("../../ops/backup");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "foodshare-archive-test-")),
    key = crypto.randomBytes(32);
  try {
    const keyFile = path.join(dir, "key");
    fs.writeFileSync(keyFile, key.toString("hex"));
    fs.writeFileSync(path.join(dir, "payload"), "fixture");
    const raw = path.join(dir, "traversal.tar"),
      sealed = path.join(dir, "traversal.enc");
    execFileSync("tar", [
      "-cf",
      raw,
      "--transform=s|payload|../escape|",
      "-C",
      dir,
      "payload",
    ]);
    await encrypt(raw, sealed, key);
    await expect(
      run({
        mode: "restore",
        file: sealed,
        keyFile,
        uploads: path.join(dir, "destination"),
      }),
    ).rejects.toThrow("Unsafe archive paths");
    const uploads = path.join(dir, "uploads");
    fs.mkdirSync(uploads);
    fs.symlinkSync("missing-fixture", path.join(uploads, "link"));
    const links = path.join(dir, "links.tar"),
      linkSealed = path.join(dir, "links.enc");
    execFileSync("tar", ["-cf", links, "-C", dir, "uploads"]);
    await encrypt(links, linkSealed, key);
    await expect(
      run({
        mode: "restore",
        file: linkSealed,
        keyFile,
        uploads: path.join(dir, "destination"),
      }),
    ).rejects.toThrow("links are prohibited");
    expect(fs.existsSync(path.join(dir, "escape"))).toBe(false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("restore connection removes the implicit database filter while preserving authentication scope", () => {
  const { restoreConnection } = require("../../ops/backup");
  expect(
    restoreConnection("mongodb://localhost:27017/newdb?replicaSet=rs0"),
  ).toBe("mongodb://localhost:27017/?replicaSet=rs0");
  expect(
    restoreConnection("mongodb+srv://fixture:credential@cluster.invalid/newdb"),
  ).toBe("mongodb+srv://fixture:credential@cluster.invalid/?authSource=newdb");
  expect(restoreConnection("mongodb://a:1,b:2/newdb?authSource=admin")).toBe(
    "mongodb://a:1,b:2/?authSource=admin",
  );
  expect(() => restoreConnection("mongodb://localhost/")).toThrow();
});

test("restore preserves an existing empty upload directory and permissions, and never overwrites files or follows a destination link", async () => {
  const { copyUploads } = require("../../ops/backup");
  const dir = fs.mkdtempSync(
    path.join(os.tmpdir(), "foodshare-upload-restore-"),
  );
  try {
    const source = path.join(dir, "source"),
      destination = path.join(dir, "destination");
    fs.mkdirSync(source);
    fs.mkdirSync(destination, { mode: 0o700 });
    fs.writeFileSync(
      path.join(source, "fixture.webp"),
      "controlled fixture bytes",
    );
    const before = fs.statSync(destination);
    await copyUploads(source, destination, true);
    const after = fs.statSync(destination);
    expect(after.ino).toBe(before.ino);
    expect(after.mode).toBe(before.mode);
    expect(
      fs.readFileSync(path.join(destination, "fixture.webp"), "utf8"),
    ).toBe("controlled fixture bytes");
    await expect(copyUploads(source, destination, true)).rejects.toThrow(
      "Empty upload destination",
    );
    expect(
      fs.readFileSync(path.join(destination, "fixture.webp"), "utf8"),
    ).toBe("controlled fixture bytes");
    const empty = path.join(dir, "empty"),
      link = path.join(dir, "link");
    fs.mkdirSync(empty);
    fs.symlinkSync(empty, link);
    await expect(copyUploads(source, link, true)).rejects.toThrow(
      "Empty upload destination",
    );
    expect(fs.readdirSync(empty)).toHaveLength(0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
