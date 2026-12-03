// The shop's stock count after a late payment and a refund, and the
// "ends soon" reminder (pre-release review).
//
//  - A card payment that lands after its 15-minute hold lapsed, for a size
//    that has since sold out, marks the order paid WITHOUT taking a unit
//    ("oversold": the admins are told). Refunding that order must not put a
//    unit back on the shelf: none was ever taken, so that was phantom stock
//    someone else could then buy.
//  - A cash reservation whose hold has already lapsed must not get the
//    "ends soon" reminder (the same run then tells them it ended).
//
// Needs Postgres (DATA_GUARD_TEST_URL's server). CI sets
// DATA_GUARD_REQUIRE_DB=1, so it can't be skipped silently.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import pg from "pg";
import { migrate } from "../scripts/db/migrate.mjs";

const BASE_URL = process.env.DATA_GUARD_TEST_URL;
const REQUIRE_DB = process.env.DATA_GUARD_REQUIRE_DB === "1";
const NAME = `shop_oversold_${process.pid}`;

describe("the shop's stock after a late payment", { skip: !BASE_URL && !REQUIRE_DB ? "set DATA_GUARD_TEST_URL" : false }, () => {
  let c: pg.Client;
  let shop: typeof import("../lib/shop-db.ts");
  let database: typeof import("../lib/database.ts");
  const KEYS = ["DATABASE_DRIVER", "POSTGRES_URL", "VERCEL_ENV"] as const;
  const saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));
  const urlFor = (db: string) => {
    const u = new URL(BASE_URL!);
    u.pathname = `/${db}`;
    return u.toString();
  };
  let playerId = 0;
  let n = 0;
  /** A new product with one variant and `stock` units of it. */
  const variantWith = async (stock: number) => {
    const productId = await shop.saveProduct({ nameEn: `Grip ${++n}`, nameVi: "Quấn cán", descEn: "", descVi: "", priceCents: 1500, hasFit: false, hasSizes: false, active: true, sort: n, images: [] });
    const id = (await c.query(`SELECT id FROM shop_variants WHERE product_id = $1`, [productId])).rows[0].id as number;
    await shop.setVariantStock(id, stock);
    return id;
  };
  const shelf = async (variantId: number) => (await c.query(`SELECT stock, reserved, sold FROM shop_variants WHERE id = $1`, [variantId])).rows[0] as { stock: number; reserved: number; sold: number };
  const order = (variantId: number, method: "card" | "cash" = "card") =>
    shop.createOrder({ playerId, email: "buyer@shop.test", name: "Bo Buyer", variantId, method, cashHoldUntil: new Date(Date.now() + 7 * 86_400_000) });
  /** The order's hold lapses and the upkeep releases it. */
  const lapse = async (orderId: number) => {
    await c.query(`UPDATE shop_orders SET hold_expires_at = NOW() - INTERVAL '1 minute' WHERE id = $1`, [orderId]);
    await shop.releaseExpiredHolds();
  };
  const status = async (orderId: number) => (await shop.getOrder(orderId))?.status;

  before(async () => {
    assert.ok(BASE_URL, "DATA_GUARD_TEST_URL must be set (DATA_GUARD_REQUIRE_DB=1)");
    const admin = new pg.Client({ connectionString: urlFor("postgres") });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${NAME} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${NAME}`);
    await admin.end();
    c = new pg.Client({ connectionString: urlFor(NAME) });
    await c.connect();
    await migrate(c, { log: () => {} });
    process.env.DATABASE_DRIVER = "postgres";
    process.env.POSTGRES_URL = urlFor(NAME);
    delete process.env.VERCEL_ENV;
    database = await import("../lib/database.ts");
    shop = await import("../lib/shop-db.ts");
    playerId = (await c.query(`INSERT INTO players (email, first_name, last_name) VALUES ('buyer@shop.test', 'Bo', 'Buyer') RETURNING id`)).rows[0].id as number;
  });
  after(async () => {
    await database?.closeDatabase();
    for (const k of KEYS) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
    await c?.end();
    const admin = new pg.Client({ connectionString: urlFor("postgres") });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${NAME} WITH (FORCE)`);
    await admin.end();
  });

  test("refunding an oversold order puts nothing back on the shelf; refunding a real sale puts its unit back", async () => {
    const v = await variantWith(1);
    const late = await order(v);
    await lapse(late.id);
    // Someone else buys the last one.
    const sale = await order(v);
    assert.equal(await shop.markOrderPaidByCard(sale.id), "paid");
    assert.deepEqual(await shelf(v), { stock: 0, reserved: 0, sold: 1 });
    // The first buyer's payment lands late: paid, but there was no unit to take.
    assert.equal(await shop.markOrderPaidByCard(late.id), "oversold");
    assert.equal(await shop.markOrderPaidByCard(late.id), "already");
    assert.deepEqual(await shelf(v), { stock: 0, reserved: 0, sold: 1 });

    await shop.markRefunded(late.id);
    assert.equal(await status(late.id), "refunded");
    assert.deepEqual(await shelf(v), { stock: 0, reserved: 0, sold: 1 }, "no unit was taken, so none comes back");
    await shop.markRefunded(late.id);
    assert.deepEqual(await shelf(v), { stock: 0, reserved: 0, sold: 1 }, "and a second refund changes nothing");

    await shop.markRefunded(sale.id);
    assert.equal(await status(sale.id), "refunded");
    assert.deepEqual(await shelf(v), { stock: 1, reserved: 0, sold: 0 }, "a real sale's unit goes back, as before");
  });

  test("a late payment that still finds its unit takes it, and its refund puts it back (as before)", async () => {
    const v = await variantWith(1);
    const late = await order(v);
    await lapse(late.id);
    assert.equal(await shop.markOrderPaidByCard(late.id), "paid");
    assert.deepEqual(await shelf(v), { stock: 0, reserved: 0, sold: 1 });
    await shop.markRefunded(late.id);
    assert.deepEqual(await shelf(v), { stock: 1, reserved: 0, sold: 0 });
  });

  test("the 'ends soon' reminder goes to holds that end within a day, never to one that has already ended", async () => {
    const v = await variantWith(3);
    const soon = await order(v, "cash");
    const later = await order(v, "cash");
    const over = await order(v, "cash");
    await c.query(`UPDATE shop_orders SET hold_expires_at = NOW() + INTERVAL '5 hours' WHERE id = $1`, [soon.id]);
    await c.query(`UPDATE shop_orders SET hold_expires_at = NOW() + INTERVAL '5 days' WHERE id = $1`, [later.id]);
    await c.query(`UPDATE shop_orders SET hold_expires_at = NOW() - INTERVAL '5 minutes' WHERE id = $1`, [over.id]);
    assert.deepEqual((await shop.cashOrdersExpiringSoon()).map((o) => o.id), [soon.id]);
  });
});

if (!BASE_URL && REQUIRE_DB) {
  test("the shop stock tests are required in CI", () => assert.fail("DATA_GUARD_REQUIRE_DB=1 but DATA_GUARD_TEST_URL is not set"));
}
