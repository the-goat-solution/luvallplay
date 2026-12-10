// The two emails the cutover job sends members (the sunset plan §7; the
// owner's D5: sent automatically, replies to the club's Gmail):
//
//   invite      at stage 1: the club is moving into the Luvallplay app, how to
//               get it and sign in.
//   pages_move  2 to 3 days before stage 2: from <day>, My profile opens the app.
//
// English and Vietnamese, by the member's language. Vietnamese is read by a
// native speaker before CUTOVER_EMAILS=send (docs/i18n/vi-review-launch.md).
//
// Who it comes from. Resend sends only from a domain whose DNS we control,
// and Gmail's DMARC policy makes every receiving server reject mail that
// claims to be from an @gmail.com address it didn't send. So the email comes
// FROM this deployment's verified EMAIL_FROM address under the club's name
// ("Three Wolves Badminton"), and its Reply-To is the club's Gmail
// (CUTOVER_REPLY_TO; for Three Wolves threewolvesbadminton@gmail.com by
// default): a member who presses Reply writes to the club's inbox.
import { playerAppUrl } from "./app-cutover.ts";
import { BUILT_IN_BRAND, clubContactEmail, clubLocale, clubName, clubShortName } from "./club-brand.ts";
import { BUILT_IN_CLUB } from "./tenant-settings.ts";
import type { CutoverEmailKind, DateKey } from "./cutover-engine.ts";
import { getResend } from "./email.ts";
import { ctaButton, escapeHtml, getSiteUrl, heading, paragraph, renderEmailLayout } from "./email-layout.ts";
import { storeLinks } from "./store-links.ts";
import { visionName } from "./club-terms.ts";
import { defaultTenantSlug } from "./tenant-members.ts";

// Three Wolves' own (the owner's D5), for Three Wolves' deployment only.
const THREE_WOLVES = { slug: BUILT_IN_CLUB, name: "Three Wolves Badminton", replyTo: BUILT_IN_BRAND.contactEmail };
const ADDRESS = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;

/**
 * The address replies go to: CUTOVER_REPLY_TO, else the club's Gmail for
 * Three Wolves, else the club's inbox. Null when none is a real address.
 * Another club's replies never go to Three Wolves' Gmail, even when
 * CUTOVER_REPLY_TO names it (a copied environment): its own inbox instead.
 */
export function cutoverReplyTo(env: Record<string, string | undefined> = process.env, slug = defaultTenantSlug()): string | null {
  const builtIn = slug === THREE_WOLVES.slug;
  const own = (v: string | undefined) => (v && (builtIn || v.toLowerCase() !== THREE_WOLVES.replyTo) ? v : "");
  const v = own(env.CUTOVER_REPLY_TO?.trim()) || (builtIn ? THREE_WOLVES.replyTo : own(clubContactEmail()));
  return v && ADDRESS.test(v) ? v : null;
}

/** "Three Wolves Badminton <noreply@…>": the deployment's sending address (EMAIL_FROM, with or without a name) under the club's name. */
export function cutoverFrom(env: Record<string, string | undefined> = process.env, slug = defaultTenantSlug()): string {
  const raw = env.EMAIL_FROM?.trim();
  if (!raw) throw new Error("EMAIL_FROM is not configured");
  const address = /<([^>]+)>/.exec(raw)?.[1]?.trim() ?? raw;
  const name = slug === THREE_WOLVES.slug ? THREE_WOLVES.name : clubName();
  return `${name.replace(/[<>"]/g, "")} <${address}>`;
}

/** "Tuesday 5 January" / "thứ Ba, ngày 5 tháng 1": the day as a sentence names it. */
export function cutoverDay(day: DateKey, lang: "en" | "vi"): string {
  const d = new Date(`${day}T00:00:00Z`);
  const part = (locale: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(locale, { ...o, timeZone: "UTC" }).format(d);
  if (lang === "vi") {
    const w = part("vi-VN", { weekday: "long" });
    return `${w.replace(/^Thứ/, "thứ")}, ngày ${d.getUTCDate()} tháng ${d.getUTCMonth() + 1}`;
  }
  const locale = clubLocale().startsWith("en") ? clubLocale() : "en";
  return `${part(locale, { weekday: "long" })} ${d.getUTCDate()} ${part(locale, { month: "long" })}`;
}

const host = (url: string | null) => (url ? new URL(url).host.replace(/^www\./, "") : "");

type Words = { subject: string; heading: string; paragraphs: string[]; button: string | null };
type Values = { firstName: string; club: string; site: string; app: string; date: DateKey | null; vision: string };

function words(kind: CutoverEmailKind, lang: "en" | "vi", v: Values): Words {
  const name = v.firstName.trim();
  const day = v.date ? cutoverDay(v.date, lang) : "";
  if (lang === "vi") {
    const hi = name ? `Chào ${name},` : "Chào bạn,";
    const sign = `Ban điều hành ${v.club}`;
    if (kind === "invite") {
      return {
        subject: `${v.club} chuyển sang ứng dụng Luvallplay`,
        heading: `${v.club} chuyển sang ứng dụng Luvallplay`,
        paragraphs: [
          hi,
          `Thẻ thành viên, lịch đặt chỗ, Arena, ${v.vision} và tin nhắn của bạn ở ${v.club} giờ đã có trong <strong>Luvallplay</strong>, ứng dụng mới của câu lạc bộ. Vẫn tài khoản cũ, vẫn email cũ, không phải trả tiền hay thiết lập lại gì.`,
          "{stores}",
          `Hãy đăng nhập bằng <strong>chính địa chỉ email này</strong> và mã 6 số chúng tôi gửi cho bạn. Nếu chọn "Đăng nhập bằng Apple", hãy chọn <strong>Chia sẻ email của tôi</strong> (Share My Email); "Ẩn email của tôi" (Hide My Email) sẽ tạo một tài khoản mới, trống, không thấy được thẻ thành viên của bạn.`,
          `Bạn đang đăng nhập trên trang web của câu lạc bộ? Bấm <strong>Mở trong ứng dụng</strong> ở mục Hồ sơ của tôi, bạn sẽ vào thẳng ứng dụng mà không cần đăng nhập lại.`,
          `Hiện tại, mục Hồ sơ của tôi trên ${v.site} vẫn dùng được như cũ. Vài tuần nữa, mục này sẽ mở ứng dụng, và chúng tôi sẽ email cho bạn vài ngày trước đó. Trang web câu lạc bộ, đăng ký và lịch chơi vẫn ở chỗ cũ.`,
          "Có thắc mắc? Chỉ cần trả lời email này, hoặc hỏi chúng tôi ở buổi chơi tới.",
          sign,
        ],
        button: "Mở Luvallplay",
      };
    }
    return {
      subject: `Từ ${day}, mục Hồ sơ của tôi sẽ mở ứng dụng Luvallplay`,
      heading: `Từ ${day}, Hồ sơ của tôi sẽ mở ứng dụng`,
      paragraphs: [
        hi,
        `Xin nhắc lại: từ <strong>${day}</strong>, mục "Hồ sơ của tôi" trên ${v.site} sẽ mở ứng dụng Luvallplay. Thẻ thành viên và lịch đặt chỗ của bạn đã có sẵn trong đó.`,
        `Tải ứng dụng trên App Store hoặc Google Play, hoặc dùng ${v.app}. Nếu bạn đã thêm trang web của chúng tôi vào màn hình chính, bạn có thể xoá biểu tượng đó và thêm ứng dụng thay thế.`,
        "{stores}",
        "Có thắc mắc? Chỉ cần trả lời email này.",
        sign,
      ],
      button: "Mở Luvallplay",
    };
  }
  const hi = name ? `Hi ${name},` : "Hi there,";
  const sign = `The ${v.club} committee`;
  if (kind === "invite") {
    return {
      subject: `${v.club} is moving into the Luvallplay app`,
      heading: `${v.club} is moving into the Luvallplay app`,
      paragraphs: [
        hi,
        `Your ${v.club} membership, bookings, Arena, ${v.vision} and messages are now in <strong>Luvallplay</strong>, the club's new app. Same account, same email, nothing to pay or set up again.`,
        "{stores}",
        `Sign in with <strong>this email address</strong> and the 6-digit code we send you. If you choose "Sign in with Apple", pick <strong>Share My Email</strong>: "Hide My Email" makes a new, empty account that can't see your membership.`,
        `Signed in on our website already? Tap <strong>Open in the app</strong> on My profile and you'll arrive signed in.`,
        `For now, My profile on ${v.site} works as before. In a few weeks it will open the app instead, and we'll email you a few days before. The club website, sign-ups and the schedule stay where they are.`,
        "Questions? Just reply to this email, or ask any of us at the next session.",
        sign,
      ],
      button: "Open Luvallplay",
    };
  }
  return {
    subject: `From ${day}, My profile opens in the Luvallplay app`,
    heading: `From ${day}, My profile opens the app`,
    paragraphs: [
      hi,
      `A short reminder: from <strong>${day}</strong>, "My profile" on ${v.site} opens the Luvallplay app. Your membership and bookings are already there.`,
      `Get it from the App Store or Google Play, or use ${v.app}. If you added our website to your home screen, you can delete that icon and add the app instead.`,
      "{stores}",
      "Questions? Just reply to this email.",
      sign,
    ],
    button: "Open Luvallplay",
  };
}

/** Resend says "not now" (too many requests, or the day's or month's quota): stop for today, try again tomorrow. */
export class CutoverEmailRateLimited extends Error {
  readonly rateLimited = true;
}
const RATE_LIMITED = new Set(["rate_limit_exceeded", "daily_quota_exceeded", "monthly_quota_exceeded"]);

/** Is this Resend error a "not now" (429, or a quota reached) rather than a refusal of this email? */
export function resendSaysNotNow(error: { name?: string; statusCode?: number | null }): boolean {
  return error.statusCode === 429 || RATE_LIMITED.has(error.name ?? "");
}

/** Resend refused this member's address (a 422 about the `to` field): a try that counts against the member. */
export class CutoverEmailRecipientError extends Error {
  readonly recipientProblem = true;
}

/**
 * What a Resend error means for the run: "not_now" (try again tomorrow),
 * "recipient" (this member's address: counts as a failed try), or "service"
 * (our side or theirs: a key, a sender, an outage; stops the day's sends and
 * counts against nobody).
 */
export function classifyResendError(error: { name?: string; statusCode?: number | null; message?: string }): "not_now" | "recipient" | "service" {
  if (resendSaysNotNow(error)) return "not_now";
  const aboutTo = /`to`|"to"|'to'|\bto field\b|recipient/i.test(error.message ?? "");
  if ((error.statusCode === 422 || error.name === "validation_error") && aboutTo) return "recipient";
  return "service";
}

export type CutoverEmail = { from: string; replyTo: string | null; to: string; subject: string; html: string; text: string };

/** The email as it would be sent (the dry run logs its subject; tests read all of it). */
export function renderCutoverEmail(input: { kind: CutoverEmailKind; to: string; firstName: string; lang: "en" | "vi"; pagesMoveDate: DateKey | null }): CutoverEmail {
  const app = playerAppUrl();
  const { appStore, playStore } = storeLinks();
  const w = words(input.kind, input.lang, {
    firstName: escapeHtml(input.firstName),
    club: escapeHtml(clubShortName()),
    site: escapeHtml(host(getSiteUrl())),
    app: escapeHtml(host(app)),
    date: input.pagesMoveDate,
    vision: escapeHtml(visionName(input.lang)),
  });
  const anyDevice = input.lang === "vi" ? "Điện thoại hoặc máy tính bất kỳ" : "Any phone or computer";
  const storeItems = [
    appStore && [input.lang === "vi" ? "iPhone hoặc iPad" : "iPhone or iPad", "App Store", appStore],
    playStore && ["Android", "Google Play", playStore],
    app && [anyDevice, host(app), app],
  ].filter(Boolean) as [string, string, string][];
  const storesHtml = `<ul style="margin:0 0 16px;padding-left:20px">${storeItems.map(([who, label, href]) => `<li>${escapeHtml(who)}: <a href="${escapeHtml(href)}">${escapeHtml(label)}</a></li>`).join("")}</ul>`;
  const storesText = storeItems.map(([who, label, href]) => `- ${who}: ${label === host(app) ? href : `${label} ${href}`}`).join("\n");
  const button = w.button && app ? ctaButton(w.button, `${app}/signin`) : "";
  const plain = (s: string) => s.replace(/<[^>]+>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
  const bodyHtml = [heading(plain(w.heading)), ...w.paragraphs.map((p) => (p === "{stores}" ? storesHtml : paragraph(p))), button].join("\n");
  const text = [...w.paragraphs.map((p) => (p === "{stores}" ? storesText : plain(p))), app && w.button ? `${w.button}: ${app}/signin` : ""].filter(Boolean).join("\n\n");
  return {
    from: cutoverFrom(),
    replyTo: cutoverReplyTo(),
    to: input.to,
    subject: plain(w.subject),
    html: renderEmailLayout({ title: plain(w.heading), bodyHtml }),
    text,
  };
}

/**
 * Sends it through Resend (captured, never sent, outside production). Throws
 * when Resend refuses it. `idempotencyKey`: Resend sends one email for every
 * request with the same key, so a try repeated after a lost answer isn't a
 * second email.
 */
export async function sendCutoverEmail(email: CutoverEmail, opts: { idempotencyKey?: string } = {}): Promise<void> {
  const res = (await getResend().emails.send(
    {
      from: email.from,
      to: email.to,
      subject: email.subject,
      html: email.html,
      text: email.text,
      ...(email.replyTo ? { replyTo: email.replyTo } : {}),
    },
    opts.idempotencyKey ? { idempotencyKey: opts.idempotencyKey } : undefined,
  )) as { error?: { message?: string; name?: string; statusCode?: number | null } | null } | undefined;
  if (res?.error) {
    const message = `Resend refused the email: ${res.error.message ?? "unknown error"}`;
    const kind = classifyResendError(res.error);
    if (kind === "not_now") throw new CutoverEmailRateLimited(message);
    if (kind === "recipient") throw new CutoverEmailRecipientError(message);
    throw new Error(message);
  }
}
