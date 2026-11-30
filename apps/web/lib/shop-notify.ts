import { clubBrand } from "./club";
import { clubDate, clubShortName, currentClubBrand } from "./club-brand";
import { sendAdminAlertEmail, sendPlayerNoticeEmail } from "./player-email";
import { cashOrdersExpiringSoon, markReminderSent, releaseExpiredHolds, type Order } from "./shop-db";
import { getPlayerByEmail } from "./player-db";
import { clubMoney } from "./money";
import { notifyPlayerByEmail, type NotifyKind } from "./notify-player";

// Shop emails. Best effort: a failed email never undoes an order.
// They are in the club's words, locale and currency (lib/club-brand.ts):
// each one first applies the club's brand from its settings, and keeps the
// one already applied when the settings can't be read.

async function applyClubBrandFromSettings(): Promise<void> {
  await clubBrand().catch(() => currentClubBrand());
}

function money(cents: number): string {
  return clubMoney(cents);
}

function clubDay(iso: string | null): string {
  if (!iso) return "";
  return clubDate(iso, { weekday: "short", day: "numeric", month: "short" });
}

type Notice = Parameters<typeof sendPlayerNoticeEmail>[0];

/** The player's own choices: Inbox and push always (per their settings), the email only if they want it. */
async function sendNotice(notice: Notice, kind: NotifyKind): Promise<void> {
  const sent = await notifyPlayerByEmail(notice.to, { kind, clubName: clubShortName(), title: notice.heading, body: notice.lines.join(" ") });
  if (sent.email) await sendPlayerNoticeEmail(notice);
}

async function langFor(email: string): Promise<"en" | "vi"> {
  return (await getPlayerByEmail(email).catch(() => null))?.lang ?? "en";
}

/** `lang` is the player's language when the caller knows it (else it's looked up). */
export async function notifyOrderPlaced(order: Order, lang?: "en" | "vi"): Promise<void> {
  await applyClubBrandFromSettings();
  const items = order.items.map((i) => i.label).join(", ");
  const vi = (lang ?? (await langFor(order.email))) === "vi";
  const cash = order.method === "cash";
  // The player first (their choices are looked up), then the club.
  await Promise.allSettled([
    sendNotice({
      to: order.email,
      subject: vi
        ? cash ? "Đã giữ hàng cho bạn: trả tiền mặt tại buổi chơi" : "Cảm ơn bạn! Đơn hàng đã thanh toán"
        : cash ? "Reserved: bring cash to your next play day" : "Thanks! Your order is paid",
      heading: vi ? (cash ? "Đã giữ hàng" : "Đã thanh toán") : cash ? "Reserved for you" : "Order paid",
      lines: vi
        ? [items, cash ? `Mang ${money(order.totalCents)} tiền mặt đến buổi chơi tiếp theo. Giữ đến ${clubDay(order.holdExpiresAt)}.` : "Nhận hàng tại buổi chơi tiếp theo của bạn."]
        : [items, cash ? `Bring ${money(order.totalCents)} cash to your next play day. Held until ${clubDay(order.holdExpiresAt)}.` : "Collect it at your next play day."],
      cta: { label: vi ? "Xem đơn hàng" : "View my order", path: "/profile#shop" },
    }, "payment"),
  ]);
  await Promise.allSettled([
    sendAdminAlertEmail({
      subject: `Shop ${cash ? "reservation (cash)" : "order (paid)"}: ${order.name || order.email}`,
      heading: cash ? "New cash reservation" : "New paid order",
      lines: [`${order.name || order.email} — ${items} — ${money(order.totalCents)}`, cash ? `Pay at the play day; held until ${clubDay(order.holdExpiresAt)}.` : "Paid by card. Hand it over at the next play day."],
      cta: { label: "Open shop orders", path: "/admin/shop" },
    }),
  ]);
}

export async function notifyOversold(order: Order): Promise<void> {
  await applyClubBrandFromSettings();
  await sendAdminAlertEmail({
    subject: `Shop: paid order #${order.id} but that size is out of stock`,
    heading: "A late payment found the size sold out",
    lines: [
      `${order.name || order.email} paid ${money(order.totalCents)} for ${order.items.map((i) => i.label).join(", ")} after their checkout hold had lapsed, and that size has since sold out.`,
      "Please contact them: swap the size or refund the payment from Stripe.",
    ],
    cta: { label: "Open shop orders", path: "/admin/shop" },
  }).catch((err) => console.error("[shop] oversold alert failed:", err));
}

/** A cash reservation lapsing within a day. */
export function shopReminderEmail(o: Order, vi: boolean): Notice {
  return {
    to: o.email,
    subject: vi ? "Nhắc nhở: hàng bạn giữ sắp hết hạn" : "Reminder: your shop reservation ends soon",
    heading: vi ? "Đừng quên mang tiền mặt" : "Don't forget your cash",
    lines: vi
      ? [`${o.items.map((i) => i.label).join(", ")} — ${money(o.totalCents)}.`, `Hàng được giữ đến ${clubDay(o.holdExpiresAt)}. Sau đó sẽ được trả lại cho người khác.`]
      : [`${o.items.map((i) => i.label).join(", ")} — ${money(o.totalCents)}.`, `It's held until ${clubDay(o.holdExpiresAt)}, then it goes back on the shelf for someone else.`],
    cta: { label: vi ? "Xem đơn hàng" : "View my order", path: "/profile#shop" },
  };
}

/** A cash reservation that lapsed and went back on the shelf. */
export function shopReleasedEmail(o: Order, vi: boolean): Notice {
  return {
    to: o.email,
    subject: vi ? "Hàng giữ đã được trả lại" : "Your shop reservation has ended",
    heading: vi ? "Đã hết thời gian giữ hàng" : "Reservation ended",
    lines: vi
      ? [`${o.items.map((i) => i.label).join(", ")} đã được trả lại kho. Bạn có thể đặt lại trong hồ sơ nếu vẫn còn hàng.`]
      : [`${o.items.map((i) => i.label).join(", ")} went back on the shelf. You can reserve it again from your profile while stock lasts.`],
    cta: { label: vi ? "Mở cửa hàng" : "Open the shop", path: "/profile#shop" },
  };
}

/**
 * Daily (reminders cron): heads-up for cash reservations lapsing within a
 * day, then release anything already lapsed and tell those players.
 */
export async function runShopDailyUpkeep(): Promise<{ reminded: number; released: number }> {
  await applyClubBrandFromSettings();
  let reminded = 0;
  for (const o of await cashOrdersExpiringSoon()) {
    const vi = (await langFor(o.email)) === "vi";
    try {
      await sendNotice(shopReminderEmail(o, vi), "reminder");
      await markReminderSent(o.id);
      reminded++;
    } catch (err) {
      console.error("[shop] reminder failed", o.id, err);
    }
  }
  const released = await releaseExpiredHolds();
  for (const o of released) {
    const vi = (await langFor(o.email)) === "vi";
    await sendNotice(shopReleasedEmail(o, vi), "reminder").catch(() => {});
  }
  return { reminded, released: released.length };
}
