const fields = [
  "provider",
  "email",
  "password",
  "region",
  "status",
  "balance",
  "currency",
  "registeredAt",
  "note",
  "recovery",
  "phone",
  "twoFactor",
  "cost",
  "costCurrency",
  "source",
  "purchasedAt",
];
export function downloadCsv(name: string, rows: string[][]) {
  const link = document.createElement("a");
  const csv = rows
    .map((row) =>
      row.map((v) => '"' + (/^[\s]*[=+@-]/.test(v) ? "'" : "") + v.replaceAll('"', '""') + '"').join(","),
    )
    .join("\r\n");
  link.href = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }));
  link.download = name + ".csv";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
export function template() {
  downloadCsv("store-template", [fields]);
}

export function csvRows(text: string) {
  const rows: string[][] = [];
  let row: string[] = [],
    value = "",
    quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      if (quoted && text[i + 1] === '"') {
        value += '"';
        i++;
      } else quoted = !quoted;
    } else if (!quoted && (c === "," || c === "\n" || c === "\r")) {
      row.push(value);
      value = "";
      if (row.length > fields.length) throw Error();
      if (c !== ",") {
        rows.push(row);
        row = [];
        if (c === "\r" && text[i + 1] === "\n") i++;
      }
    } else value += c;
  }
  if (quoted) throw Error();
  if (value || row.length) rows.push([...row, value]);
  return rows;
}

// Read only the two XML parts needed for a single-sheet text template.
// Bound decompressed bytes and reject formulas rather than importing cached values.
async function workbook(file: File) {
  const bytes = await file.arrayBuffer(),
    view = new DataView(bytes);
  const u16 = (p: number) => view.getUint16(p, true),
    u32 = (p: number) => view.getUint32(p, true);
  const utf = new TextDecoder("utf-8", { fatal: true });
  let end = bytes.byteLength - 22;
  while (end >= 0 && u32(end) !== 0x06054b50) end--;
  if (end < 0 || u16(end + 10) > 512) throw Error();
  const parts = new Map<string, Document>();
  let offset = u32(end + 16);
  for (let i = 0; i < u16(end + 10); i++) {
    const p = offset;
    if (u32(p) !== 0x02014b50) throw Error();
    const path = utf.decode(bytes.slice(p + 46, p + 46 + u16(p + 28)));
    offset += 46 + u16(p + 28) + u16(p + 30) + u16(p + 32);
    if (!["xl/worksheets/sheet1.xml", "xl/sharedStrings.xml"].includes(path)) continue;
    if (parts.has(path) || u32(p + 24) > 2097152) throw Error();
    const local = u32(p + 42),
      start = local + 30 + u16(local + 26) + u16(local + 28);
    const blob = file.slice(start, start + u32(p + 20));
    const stream =
      u16(p + 10) === 0 ? blob.stream() : blob.stream().pipeThrough(new DecompressionStream("deflate-raw"));
    const reader = stream.getReader();
    let xml = "";
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      xml += utf.decode(chunk.value, { stream: true });
      if (xml.length > 2097152) {
        await reader.cancel();
        throw Error();
      }
    }
    xml += utf.decode();
    if (/<!DOCTYPE/i.test(xml)) throw Error();
    const doc = new DOMParser().parseFromString(xml, "application/xml");
    if (doc.querySelector("parsererror,f")) throw Error();
    parts.set(path, doc);
  }
  const strings = Array.from(
    parts.get("xl/sharedStrings.xml")?.querySelectorAll("si") ?? [],
    (s) => s.textContent ?? "",
  );
  const sheet = parts.get("xl/worksheets/sheet1.xml");
  if (!sheet) throw Error();
  return Array.from(sheet.querySelectorAll("row"), (row) => {
    const result: string[] = [];
    for (const cell of row.querySelectorAll("c")) {
      const ref = cell.getAttribute("r") ?? "";
      if (!/^[A-P]\d+$/.test(ref)) throw Error();
      const raw = cell.querySelector("v")?.textContent ?? cell.querySelector("is")?.textContent ?? "";
      result[ref.charCodeAt(0) - 65] = cell.getAttribute("t") === "s" ? strings[Number(raw)] : raw;
    }
    return result;
  });
}
export async function importRows(file: File) {
  if (file.size > 1048576) throw Error();
  const [header, ...rows] = (
    /\.xlsx$/i.test(file.name) ? await workbook(file) : csvRows(await file.text())
  ).filter((row) => row.some(Boolean));
  if (!header || header.join() !== fields.join() || !rows.length || rows.length > 100) throw Error();
  return rows.map((row) =>
    Object.fromEntries(
      fields.map((key, i) => {
        const raw = row[i] ?? "";
        return [
          key,
          key === "password" ? raw : raw.trim() || (["status", "twoFactor"].includes(key) ? "UNKNOWN" : null),
        ];
      }),
    ),
  );
}
