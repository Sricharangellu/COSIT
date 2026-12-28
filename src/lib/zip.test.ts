import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { safeFileName, zip, type ZipEntry } from "./zip";

async function* list(entries: ZipEntry[]) {
  yield* entries;
}
async function collect(entries: AsyncIterable<ZipEntry>) {
  const parts: Uint8Array[] = [];
  for await (const part of zip(entries)) parts.push(part);
  return Buffer.concat(parts);
}

describe("zip", () => {
  it("is read by the system's unzip, byte for byte", async () => {
    const files = [
      { name: "README.txt", data: Buffer.from("héllo") },
      { name: "empty.csv", data: Buffer.alloc(0) },
      { name: "Résumé Zoë.txt", data: Buffer.from("x") },
      { name: "files/one.bin", data: Buffer.from(Array.from({ length: 70_000 }, (_, i) => (i * 7) % 256)) },
    ];
    const dir = mkdtempSync(join(tmpdir(), "cosit-zip-"));
    try {
      writeFileSync(join(dir, "a.zip"), await collect(list(files)));
      execFileSync("unzip", ["-tq", join(dir, "a.zip")]);
      execFileSync("unzip", ["-q", join(dir, "a.zip"), "-d", join(dir, "out")]);
      for (const f of files) expect(readFileSync(join(dir, "out", f.name)).equals(f.data)).toBe(true);
      expect(readdirSync(join(dir, "out")).map((n) => n.normalize("NFC")).sort()).toEqual(["README.txt", "Résumé Zoë.txt", "empty.csv", "files"]);
    } finally {
      rmSync(dir, { recursive: true });
    }
  });
  it("marks names as UTF-8", async () => {
    const out = await collect(list([{ name: "Résumé.pdf", data: Buffer.from("x") }]));
    expect(out.readUInt16LE(6)).toBe(0x0800);
    expect(out.subarray(30, 30 + 12).toString("utf8")).toBe("Résumé.pdf");
  });
  it("refuses two files with one name", async () => {
    const same = { name: "a", data: Buffer.from("x") };
    await expect(collect(list([same, same]))).rejects.toThrow("Two files");
  });
});

describe("safeFileName", () => {
  it("keeps accents and replaces what a system refuses", () => {
    expect(safeFileName("Résumé: Ann/../x", "pdf", new Set())).toBe("Résumé Ann .. x.pdf");
    expect(safeFileName("../..", "pdf", new Set())).toBe("file.pdf");
    expect(safeFileName("a".repeat(200), "pdf", new Set())).toHaveLength(84);
  });
  it("numbers names that are taken, whatever their case", () => {
    const taken = new Set<string>();
    expect(["Ann", "ann", "ANN"].map((n) => safeFileName(n, "pdf", taken))).toEqual(["Ann.pdf", "ann (2).pdf", "ANN (3).pdf"]);
  });
});
