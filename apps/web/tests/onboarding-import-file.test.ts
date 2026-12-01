// Club onboarding (lane O): reading the club's spreadsheet (CSV and XLSX,
// with its limits) and the AI column mapping with its fallback. The Claude
// API is never called: every test passes its own client, or none.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import ExcelJS from "exceljs";
import { MAPPING_MODEL, suggestMapping, type MappingClient } from "../lib/onboarding/ai-mapping.ts";
import { SPREADSHEET_MAX_BYTES, SpreadsheetError, readSpreadsheet } from "../lib/onboarding/spreadsheet.ts";

const fileOf = (name: string, data: Uint8Array | string) => {
  const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data;
  return { name, size: bytes.length, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer };
};

describe("reading the spreadsheet", () => {
  test("CSV with a semicolon, a BOM and a title line", async () => {
    const sheet = await readSpreadsheet(fileOf("members.csv", "\uFEFFKea members\nName;Email;Phone\nJane Doe;jane@kea.example;021 123 4567\n"));
    assert.deepEqual(sheet, { headers: ["Name", "Email", "Phone"], rows: [["Jane Doe", "jane@kea.example", "021 123 4567"]], firstLine: 3 });
  });

  test("XLSX: the first sheet with data, dates as dates, formulas as their result", async () => {
    const book = new ExcelJS.Workbook();
    book.addWorksheet("Empty");
    const ws = book.addWorksheet("Members");
    ws.addRow(["First name", "Last name", "Email", "Expiry", "Fee"]);
    ws.addRow(["Jane", "Doe", "jane@kea.example", new Date(Date.UTC(2026, 1, 28)), { formula: "10+23", result: 33 }]);
    ws.addRow(["Tom", "Lee", { text: "tom@kea.example", hyperlink: "mailto:tom@kea.example" }, "1/3/2026", 33]);
    const bytes = new Uint8Array(await book.xlsx.writeBuffer());
    const sheet = await readSpreadsheet(fileOf("members.xlsx", bytes));
    assert.deepEqual(sheet.headers, ["First name", "Last name", "Email", "Expiry", "Fee"]);
    assert.deepEqual(sheet.rows, [["Jane", "Doe", "jane@kea.example", "2026-02-28", "33"], ["Tom", "Lee", "tom@kea.example", "1/3/2026", "33"]]);
  });

  test("what is refused, before anything is parsed where it can be", async () => {
    const code = async (f: Parameters<typeof readSpreadsheet>[0]) => {
      try {
        await readSpreadsheet(f);
        return "read";
      } catch (err) {
        assert.ok(err instanceof SpreadsheetError, String(err));
        return err.code;
      }
    };
    assert.equal(await code(fileOf("a.csv", "")), "empty");
    assert.equal(await code({ name: "big.csv", size: SPREADSHEET_MAX_BYTES + 1, arrayBuffer: async () => { throw new Error("must not be read"); } }), "too_big");
    assert.equal(await code(fileOf("old.xls", new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0]))), "old_excel");
    assert.equal(await code(fileOf("broken.xlsx", new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3]))), "unreadable");
    assert.equal(await code(fileOf("photo.png", "x")), "wrong_type");
    assert.equal(await code(fileOf("many.csv", "Name,Email\n" + "a,b@c.de\n".repeat(2001))), "too_many_rows");
    assert.equal(await code(fileOf("wide.csv", Array.from({ length: 61 }, (_, i) => `c${i}`).join(",") + "\n" + "x,".repeat(60) + "x\n")), "too_many_columns");
  });
});

describe("the AI column mapping", () => {
  const sheet = {
    headers: ["Member", "E-mail", "Cell", "Type", "Paid until", "Notes"],
    rows: [
      ["Jane Doe", "jane@kea.example", "021 123 4567", "Monthly", "28/02/2026", "Left-handed"],
      ["Tom Lee", "tom@kea.example", "022 765 4321", "Quarterly", "15/03/2026", ""],
    ],
  };
  type Body = Parameters<MappingClient["messages"]["parse"]>[0];
  const fake = (answer: unknown, opts: { stop?: string; seen?: Body[]; fail?: Error } = {}): MappingClient => ({
    messages: {
      parse: async (body) => {
        opts.seen?.push(body);
        if (opts.fail) throw opts.fail;
        return { stop_reason: opts.stop ?? "end_turn", parsed_output: answer };
      },
    },
  });

  test("no key: the column names answer, and say so", async () => {
    const out = await suggestMapping(sheet, { env: {} });
    assert.equal(out.source, "names");
    assert.equal(out.fallback, "no-key");
    assert.deepEqual(out.mapping, ["full_name", "email", "phone", "membership_plan", "membership_end", null]);
    assert.equal(out.dateOrder, "dmy");
  });

  test("the AI's answer is used, made safe, and sees only masked cells", async () => {
    const seen: Body[] = [];
    const client = fake(
      { columns: [{ index: 0, field: "full_name" }, { index: 1, field: "email" }, { index: 2, field: "phone" }, { index: 3, field: "membership_plan" }, { index: 4, field: "membership_end" }, { index: 5, field: "phone" }, { index: 9, field: "email" }], date_order: "mdy" },
      { seen },
    );
    const out = await suggestMapping(sheet, { client });
    assert.equal(out.source, "ai");
    assert.deepEqual(out.mapping, ["full_name", "email", "phone", "membership_plan", "membership_end", null], "a field twice and a column that isn't there are dropped");
    assert.equal(out.dateOrder, "dmy", "the dates themselves say day first (28 and 15), whatever the AI said");
    assert.equal(seen.length, 1);
    assert.equal(seen[0].model, MAPPING_MODEL);
    const sent = JSON.stringify(seen[0]);
    for (const secret of ["jane@kea.example", "kea.example", "Jane", "Doe", "Tom", "123 4567", "765", "Left-handed"]) assert.ok(!sent.includes(secret), `${secret} was sent`);
    assert.ok(sent.includes("Monthly") && sent.includes("28/02/2026") && sent.includes("Paid until"), "headers, plan words and dates are sent");
  });

  test("the AI names no email column: the matcher's is kept", async () => {
    const out = await suggestMapping(sheet, { client: fake({ columns: [{ index: 0, field: "full_name" }], date_order: "dmy" }) });
    assert.equal(out.source, "ai");
    assert.equal(out.mapping[1], "email");
  });

  test("a refusal, a malformed answer, a timeout or an error: the matcher answers", async () => {
    const cases: [MappingClient, string][] = [
      [fake(null, { stop: "refusal" }), "refusal"],
      [fake({ nonsense: true }), "unparsed"],
      [fake(null, { fail: new Error("socket hang up") }), "error"],
    ];
    for (const [client, why] of cases) {
      const out = await suggestMapping(sheet, { client });
      assert.equal(out.source, "names", why);
      assert.equal(out.fallback, why);
      assert.deepEqual(out.mapping, ["full_name", "email", "phone", "membership_plan", "membership_end", null]);
    }
  });
});
