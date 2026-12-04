// Signing in by phone on the sign-in screen (apps/app screens/SignIn.tsx): the switch, the number, the text and what
// the server refuses. Kept apart from the `app` namespace so the first screen everywhere else doesn't carry it: it
// loads with the sign-in screen.
import type { Messages } from "./format.ts";

const en = {
  signin_method_label: "Sign in with",
  signin_method_email: "Email",
  signin_method_phone: "Phone",
  signin_lead_phone: "Enter your mobile number and we'll text you a 6-digit code.",
  signin_phone: "Mobile number",
  signin_phone_hint: "New Zealand mobile, e.g. 21 123 4567",
  signin_send_text: "Text me a code",
  signin_code_title_phone: "Check your messages",
  signin_code_lead_phone: "We texted a 6-digit code to {phone}.",
  signin_resent_phone: "A new code is on its way to {phone}. The earlier one no longer works.",
  signin_change_phone: "Use a different number",
  signin_needs_email: "Number confirmed. Now enter your email: it's where your receipts and club emails go. We'll send a code to confirm it.",
  signin_err_phone: "Please enter a New Zealand mobile number, e.g. 21 123 4567.",
  signin_err_phone_region: "We can only text New Zealand mobile numbers (+64) for now. Please use your email instead.",
  signin_err_phone_limit: "Too many codes sent to this number. Please use email or try again later.",
  signin_err_phone_unavailable: "Text codes aren't available right now. Please use your email instead.",
  signin_err_send_text: "We couldn't send the text. Please try again.",
} as const;

const vi: Messages<keyof typeof en> = {
  signin_method_label: "Đăng nhập bằng",
  signin_method_email: "Email",
  signin_method_phone: "Điện thoại",
  signin_lead_phone: "Nhập số di động của bạn, chúng tôi sẽ nhắn một mã 6 chữ số.",
  signin_phone: "Số di động",
  signin_phone_hint: "Số di động New Zealand, ví dụ 21 123 4567",
  signin_send_text: "Gửi mã qua tin nhắn",
  signin_code_title_phone: "Kiểm tra tin nhắn",
  signin_code_lead_phone: "Chúng tôi đã nhắn một mã 6 chữ số đến {phone}.",
  signin_resent_phone: "Một mã mới đang được gửi đến {phone}. Mã trước đó không còn dùng được.",
  signin_change_phone: "Dùng số khác",
  signin_needs_email: "Đã xác nhận số điện thoại. Giờ hãy nhập email: nơi nhận biên lai và email của câu lạc bộ. Chúng tôi sẽ gửi một mã để xác nhận.",
  signin_err_phone: "Vui lòng nhập số di động New Zealand, ví dụ 21 123 4567.",
  signin_err_phone_region: "Hiện chúng tôi chỉ nhắn tin đến số di động New Zealand (+64). Vui lòng dùng email.",
  signin_err_phone_limit: "Đã gửi quá nhiều mã đến số này. Vui lòng dùng email hoặc thử lại sau.",
  signin_err_phone_unavailable: "Hiện chưa gửi được mã qua tin nhắn. Vui lòng dùng email.",
  signin_err_send_text: "Chúng tôi chưa gửi được tin nhắn. Vui lòng thử lại.",
};

export const signinPhone = { en, vi };
export type SigninPhoneKey = keyof typeof en;
