// Card confirmation outcomes (lib/payment.ts): a dropped connection must never read as a plain decline.
import assert from "node:assert/strict";
import test from "node:test";
import { afterAmbiguous, classifyConfirmError, settleConfirm, type Confirmed } from "../src/lib/payment.ts";

test("a card's own refusal is a card error; anything else is ambiguous", () => {
  assert.equal(classifyConfirmError({ type: "card_error", decline_code: "insufficient_funds" }), "card");
  assert.equal(classifyConfirmError({ type: "validation_error" }), "card");
  assert.equal(classifyConfirmError({ decline_code: "generic_decline" }), "card");
  assert.equal(classifyConfirmError({ type: "api_connection_error" }), "network");
  assert.equal(classifyConfirmError({ type: "api_error" }), "network");
  assert.equal(classifyConfirmError({ type: "invalid_request_error" }), "network");
  assert.equal(classifyConfirmError({}), "network");
});

test("after an ambiguous failure: succeeded or processing is done, the rest retries; a saved card needs succeeded", () => {
  assert.equal(afterAmbiguous("succeeded", "payment"), "done");
  assert.equal(afterAmbiguous("processing", "payment"), "done");
  assert.equal(afterAmbiguous("requires_payment_method", "payment"), "retry");
  assert.equal(afterAmbiguous(undefined, "payment"), "retry");
  assert.equal(afterAmbiguous("succeeded", "setup"), "done");
  assert.equal(afterAmbiguous("processing", "setup"), "retry");
});

const never = () => Promise.reject(new Error("not called"));
const ok = (status: string): Confirmed => ({ paymentIntent: { id: "pi_1", status } });

test("success passes the intent id on; a decline keeps Stripe's words and does not look again", async () => {
  assert.deepEqual(await settleConfirm("payment", async () => ok("succeeded"), never), { kind: "done", id: "pi_1" });
  assert.deepEqual(await settleConfirm("payment", async () => ({ error: { type: "card_error", decline_code: "x", message: "Declined." } }), never), { kind: "card", message: "Declined." });
});

test("a connection error that resolves, with the charge made anyway: done", async () => {
  const r = await settleConfirm("payment", async () => ({ error: { type: "api_connection_error" } }), async () => ({ paymentIntent: { id: "pi_9", status: "succeeded" } }));
  assert.deepEqual(r, { kind: "done", id: "pi_9" });
  const processing = await settleConfirm("payment", async () => ({ error: { type: "api_connection_error" } }), async () => ({ paymentIntent: { id: "pi_9", status: "processing" } }));
  assert.equal(processing.kind, "done");
});

test("a connection error and the intent still unpaid: the network case, so try again", async () => {
  const r = await settleConfirm("payment", async () => ({ error: { type: "api_connection_error" } }), async () => ({ paymentIntent: { id: "pi_9", status: "requires_payment_method" } }));
  assert.equal(r.kind, "network");
});

test("a rejection is the same case, and a failed look is too (nothing throws)", async () => {
  assert.deepEqual(await settleConfirm("payment", () => Promise.reject(new TypeError("Failed to fetch")), async () => ({ paymentIntent: { id: "p", status: "succeeded" } })), { kind: "done", id: "p" });
  assert.equal((await settleConfirm("payment", () => Promise.reject(new TypeError("Failed to fetch")), () => Promise.reject(new TypeError("offline")))).kind, "network");
  assert.equal((await settleConfirm("payment", async () => ({ error: { type: "api_connection_error" } }), async () => ({ error: { type: "api_connection_error" } }))).kind, "network");
});

test("setup: a saved card comes back as the setup intent", async () => {
  const r = await settleConfirm("setup", () => Promise.reject(new Error("x")), async () => ({ setupIntent: { id: "seti_7", status: "succeeded" } }));
  assert.deepEqual(r, { kind: "done", id: "seti_7" });
});
