import { crc32 } from "node:zlib";

// A small ZIP writer: files are stored as they are, without compression. Enough for an export, and no extra package.

export type ZipEntry = { name: string; data: Uint8Array };

const LIMIT = 0xffffffff;
const DOS_1980 = 0x21; // Jan 1, 1980, the earliest date a ZIP can hold. The export's own date is in its name.

/** The parts of a ZIP, one file at a time, so that only one is in memory. Ends early, and unreadable, if `entries` fails. */
export async function* zip(entries: AsyncIterable<ZipEntry>): AsyncGenerator<Uint8Array<ArrayBuffer>> {
  const index: Buffer[] = [];
  const names = new Set<string>();
  let offset = 0;
  // eslint-disable-next-line no-restricted-syntax -- a file, not an answer from the database
  for await (const { name, data } of entries) {
    if (names.has(name)) throw new Error(`Two files are called ${name}`);
    names.add(name);
    const path = Buffer.from(name, "utf8");
    // The part that the file's own header and the index at the end have in common.
    const common = Buffer.alloc(26);
    common.writeUInt16LE(20, 0); // needs ZIP 2.0
    common.writeUInt16LE(0x0800, 2); // the name is UTF-8
    common.writeUInt16LE(0, 4); // stored
    common.writeUInt16LE(0, 6);
    common.writeUInt16LE(DOS_1980, 8);
    common.writeUInt32LE(crc32(data), 10);
    common.writeUInt32LE(data.length, 14);
    common.writeUInt32LE(data.length, 18);
    common.writeUInt16LE(path.length, 22);
    const rest = Buffer.alloc(16);
    // Marked as made on Unix, as a normal file. Otherwise unzip on a Mac garbles accents in names.
    rest.writeUInt32LE((0o100644 << 16) >>> 0, 8);
    rest.writeUInt32LE(offset, 12);
    index.push(Buffer.concat([Buffer.from("PK\x01\x02\x14\x03", "latin1"), common, rest.subarray(2), path]));
    yield Buffer.concat([Buffer.from("PK\x03\x04", "latin1"), common, path, data]);
    offset += 30 + path.length + data.length;
    if (offset > LIMIT || names.size > 0xfffe) throw new Error("Too much for one ZIP file");
  }
  const directory = Buffer.concat(index);
  const end = Buffer.alloc(22);
  end.write("PK\x05\x06", "latin1");
  end.writeUInt16LE(names.size, 8);
  end.writeUInt16LE(names.size, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  yield Buffer.concat([directory, end]);
}

/** A name that every system accepts and that is not taken yet. Upper and lower case count as the same, as on a Mac or Windows. */
export function safeFileName(name: string, ending: string, taken: Set<string>): string {
  const clean = name.normalize("NFC").replace(/[\p{Cc}\p{Cf}\\/:*?"<>|]+/gu, " ").replace(/\s+/g, " ").replace(/^[. ]+|[. ]+$/g, "");
  const base = [...clean].slice(0, 80).join("").trim() || "file";
  for (let n = 1; ; n++) {
    const file = `${base}${n > 1 ? ` (${n})` : ""}.${ending}`;
    if (taken.has(file.toLowerCase())) continue;
    taken.add(file.toLowerCase());
    return file;
  }
}
