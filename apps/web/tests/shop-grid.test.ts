// The Vietnamese admin still finds a no-sizes product's variant (the key is the stored "One size", not the translated header).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { at } from "@luvallplay/i18n/admin";
import { ONE_SIZE, findVariant, sizeLabel, stockSizes } from "../lib/shop-grid.ts";

test("the one-size variant is found whatever the admin's language, and only its header is translated", () => {
  const variants = [{ fit: "unisex", size: "One size", stock: 3 }];
  for (const lang of ["en", "vi"] as const) {
    const [size] = stockSizes(false, ["S", "M"]);
    assert.equal(findVariant(variants, "unisex", size)?.stock, 3, lang);
    assert.equal(sizeLabel(size, at(lang, "shop_one_size")), at(lang, "shop_one_size"));
  }
  assert.notEqual(at("vi", "shop_one_size"), ONE_SIZE);
  assert.equal(sizeLabel("M", "x"), "M");
});

test("the stored marker is the one lib/shop-db.ts writes", () => {
  assert.match(readFileSync(new URL("../lib/shop-db.ts", import.meta.url), "utf8"), new RegExp(`\\["${ONE_SIZE}"\\]`));
});

test("the shop page keys the grid by the stored size, never by a translated word", () => {
  const page = readFileSync(new URL("../app/admin/(console)/shop/page.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(page, /\[t\("shop_one_size"\)\]/);
  assert.match(page, /stockSizes\(/);
});
