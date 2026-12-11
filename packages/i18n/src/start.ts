// The public "Start your club" pages (/start on the platform host; onboarding
// plan O-4, part 2): signing in, the two steps, review and the application's
// status. Its own namespace ("@luvallplay/i18n/start"), so no other bundle
// carries it. The club's fields, presets, colours and their problems use the
// onboarding namespace's words (./onboarding.ts), as the console's wizard does.
// English is the source; Vietnamese must have every key (the type says so).
// The Vietnamese is a first draft and needs a native review before launch.
import { format, type Lang, type Messages, type Vars } from "./format.ts";

const en = {
  meta_title: "Start your club on Luvallplay",
  brand: "Luvallplay",
  lang_label: "Language",

  closed_title: "Starting a club isn't open yet",
  closed_body: "We're getting Luvallplay ready for new clubs. Please check back soon.",

  intro_title: "Start your club",
  intro_lead: "Tell us about your club in two short steps. We review every application and email you when your club is ready.",
  intro_free: "Free to apply. Nothing is created until we approve it.",

  signin_title: "Sign in to start",
  signin_lead: "We'll email you a 6-digit code. The email you sign in with becomes your club's owner account.",
  f_email: "Email",
  send_code: "Email me a code",
  code_title: "Check your email",
  code_lead: "We sent a 6-digit code to {email}. It works for 10 minutes.",
  f_code: "6-digit code",
  verify: "Sign in",
  change_email: "Use a different email",
  signed_in_as: "Signed in as {email}",
  sign_out: "Sign out",
  start_button: "Start my application",

  steps_label: "Steps",
  step_club: "Club",
  step_look: "Look & play",
  step_review: "Send",
  step_of: "Step {n} of 3",
  owner_email_label: "Owner's email",
  owner_email_note: "The email you signed in with. To use another, sign out and sign in with that one.",
  look_lead: "Your logo, play days and card payments are added later, from your club's own admin.",

  review_title: "Check and send",
  review_lead: "We'll review your application and email {email} with the answer.",
  r_name: "Club",
  r_address: "Web address",
  r_sport: "Sport",
  r_place: "Where",
  r_timezone: "Time zone",
  r_languages: "Languages",
  r_colours: "Colours",
  r_preset: "Start with",
  r_payment: "Members pay",
  r_owner: "Owner",
  edit: "Edit",
  terms_label: "I agree to the Luvallplay club terms and privacy policy, and I'm allowed to set up this club.",
  terms_read: "Read the terms",
  submit: "Send my application",
  submitting: "Sending…",
  fix_first: "Fix these first:",

  submitted_title: "We'll review your application",
  submitted_body: "Thanks! {club} is waiting for review. We'll email {email} when it's approved, or if we need anything.",
  submitted_when: "Sent {date}.",
  declined_title: "Your application wasn't approved",
  declined_reason: "Our reason:",
  declined_again: "Start a new application",
  created_title: "Your club is approved",
  created_body: "{club} is being set up. We've emailed {email} a link to your club's admin.",
  created_open: "Open your club",

  saved: "Saved.",
  err_closed: "Starting a club isn't open yet.",
  err_too_many: "Too many tries. Please try again later.",
  err_unavailable: "This isn't available right now. Please try again in a few minutes.",
  err_email: "Please enter a valid email address.",
  err_code_invalid: "That code isn't right. Check it and try again.",
  err_code_expired: "That code has expired. Send a new one.",
  err_code_attempts: "Too many wrong codes. Send a new one.",
  err_send: "We couldn't send the email. Please try again.",
  err_signin: "Please sign in first.",
  err_terms: "Tick the box to agree to the terms.",
  err_captcha: "Please complete the check that you're not a robot, then try again.",
  err_not_draft: "This application has already been sent.",
  err_no_application: "Start an application first.",
  err_generic: "That didn't work, and nothing was changed. Please try again.",

  email_subject: "Your Luvallplay code: {code}",
  email_body: "Your code to start a club on Luvallplay is {code}. It works once, for 10 minutes. If you didn't ask for it, ignore this email.",
} as const;

const vi: Messages<keyof typeof en> = {
  meta_title: "Mở câu lạc bộ của bạn trên Luvallplay",
  brand: "Luvallplay",
  lang_label: "Ngôn ngữ",

  closed_title: "Chưa mở đăng ký câu lạc bộ mới",
  closed_body: "Chúng tôi đang chuẩn bị Luvallplay cho các câu lạc bộ mới. Vui lòng quay lại sau.",

  intro_title: "Mở câu lạc bộ của bạn",
  intro_lead: "Cho chúng tôi biết về câu lạc bộ qua hai bước ngắn. Chúng tôi xem xét mọi đơn và sẽ email cho bạn khi câu lạc bộ sẵn sàng.",
  intro_free: "Gửi đơn miễn phí. Chưa có gì được tạo cho đến khi chúng tôi duyệt.",

  signin_title: "Đăng nhập để bắt đầu",
  signin_lead: "Chúng tôi sẽ email cho bạn một mã 6 chữ số. Email bạn dùng để đăng nhập sẽ là tài khoản chủ câu lạc bộ.",
  f_email: "Email",
  send_code: "Gửi mã qua email",
  code_title: "Kiểm tra email",
  code_lead: "Chúng tôi đã gửi một mã 6 chữ số đến {email}. Mã dùng được trong 10 phút.",
  f_code: "Mã 6 chữ số",
  verify: "Đăng nhập",
  change_email: "Dùng email khác",
  signed_in_as: "Đã đăng nhập: {email}",
  sign_out: "Đăng xuất",
  start_button: "Bắt đầu đơn đăng ký",

  steps_label: "Các bước",
  step_club: "Câu lạc bộ",
  step_look: "Giao diện & cách chơi",
  step_review: "Gửi",
  step_of: "Bước {n}/3",
  owner_email_label: "Email của chủ câu lạc bộ",
  owner_email_note: "Email bạn đã dùng để đăng nhập. Muốn dùng email khác, hãy đăng xuất rồi đăng nhập bằng email đó.",
  look_lead: "Logo, ngày chơi và thanh toán bằng thẻ sẽ được thêm sau, trong trang quản trị của câu lạc bộ.",

  review_title: "Kiểm tra và gửi",
  review_lead: "Chúng tôi sẽ xem xét đơn và email kết quả đến {email}.",
  r_name: "Câu lạc bộ",
  r_address: "Địa chỉ web",
  r_sport: "Môn thể thao",
  r_place: "Địa điểm",
  r_timezone: "Múi giờ",
  r_languages: "Ngôn ngữ",
  r_colours: "Màu sắc",
  r_preset: "Bắt đầu với",
  r_payment: "Thành viên trả phí",
  r_owner: "Chủ câu lạc bộ",
  edit: "Sửa",
  terms_label: "Tôi đồng ý với điều khoản câu lạc bộ và chính sách quyền riêng tư của Luvallplay, và tôi được phép lập câu lạc bộ này.",
  terms_read: "Đọc điều khoản",
  submit: "Gửi đơn đăng ký",
  submitting: "Đang gửi…",
  fix_first: "Hãy sửa những điều sau trước:",

  submitted_title: "Chúng tôi sẽ xem xét đơn của bạn",
  submitted_body: "Cảm ơn bạn! {club} đang chờ xem xét. Chúng tôi sẽ email đến {email} khi đơn được duyệt hoặc khi cần thêm thông tin.",
  submitted_when: "Đã gửi {date}.",
  declined_title: "Đơn của bạn chưa được duyệt",
  declined_reason: "Lý do của chúng tôi:",
  declined_again: "Bắt đầu đơn mới",
  created_title: "Câu lạc bộ của bạn đã được duyệt",
  created_body: "{club} đang được thiết lập. Chúng tôi đã email đến {email} đường dẫn vào trang quản trị câu lạc bộ.",
  created_open: "Mở câu lạc bộ",

  saved: "Đã lưu.",
  err_closed: "Chưa mở đăng ký câu lạc bộ mới.",
  err_too_many: "Bạn đã thử quá nhiều lần. Vui lòng thử lại sau.",
  err_unavailable: "Hiện chưa dùng được. Vui lòng thử lại sau vài phút.",
  err_email: "Vui lòng nhập địa chỉ email hợp lệ.",
  err_code_invalid: "Mã chưa đúng. Hãy kiểm tra và thử lại.",
  err_code_expired: "Mã đã hết hạn. Hãy gửi mã mới.",
  err_code_attempts: "Nhập sai mã quá nhiều lần. Hãy gửi mã mới.",
  err_send: "Không gửi được email. Vui lòng thử lại.",
  err_signin: "Vui lòng đăng nhập trước.",
  err_terms: "Hãy đánh dấu ô đồng ý với điều khoản.",
  err_captcha: "Vui lòng hoàn tất bước kiểm tra bạn không phải người máy, rồi thử lại.",
  err_not_draft: "Đơn này đã được gửi.",
  err_no_application: "Hãy bắt đầu một đơn đăng ký trước.",
  err_generic: "Chưa thực hiện được và không có gì thay đổi. Vui lòng thử lại.",

  email_subject: "Mã Luvallplay của bạn: {code}",
  email_body: "Mã để mở câu lạc bộ trên Luvallplay của bạn là {code}. Mã chỉ dùng một lần, trong 10 phút. Nếu bạn không yêu cầu, hãy bỏ qua email này.",
};

export type StartKey = keyof typeof en;
export const start = { en, vi };

/** A message in `lang`, falling back to English. */
export function st(lang: Lang, key: StartKey, vars?: Vars): string {
  return format(start[lang]?.[key] ?? en[key], vars, lang);
}

/** Whether a string is one of this namespace's keys (a message code in the address, say). */
export function isStartKey(key: string): key is StartKey {
  return Object.prototype.hasOwnProperty.call(en, key);
}
