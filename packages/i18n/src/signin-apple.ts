// Sign in with Apple on the sign-in screen (the store app on iPhone and iPad
// only), kept apart from the `app` namespace so the first screen everywhere
// else doesn't carry it: it loads with the button.
//
// "Sign in with Apple" is Apple's own title for the button, in Apple's own
// Vietnamese ("Đăng nhập bằng Apple"); it isn't reworded.
import type { Messages } from "./format.ts";

const en = {
  apple_button: "Sign in with Apple",
  apple_or: "or",
  apple_signing_in: "Signing in with Apple…",
  apple_err_failed: "Sign in with Apple didn't work this time. Please try again, or use your email.",
  apple_err_no_email: "Apple didn't share an email address, and your account needs one. Try again and let Apple share it (hiding it is fine), or use your email.",
  apple_err_other_account: "The account with this email is already linked to a different Apple ID. Please sign in with your email instead.",
  apple_err_unavailable: "Sign in with Apple isn't available right now. Please use your email.",
} as const;

const vi: Messages<keyof typeof en> = {
  apple_button: "Đăng nhập bằng Apple",
  apple_or: "hoặc",
  apple_signing_in: "Đang đăng nhập bằng Apple…",
  apple_err_failed: "Lần này chưa đăng nhập được bằng Apple. Vui lòng thử lại, hoặc dùng email của bạn.",
  apple_err_no_email: "Apple chưa chia sẻ địa chỉ email, mà tài khoản của bạn cần có email. Hãy thử lại và cho phép Apple chia sẻ (ẩn email cũng được), hoặc dùng email của bạn.",
  apple_err_other_account: "Tài khoản có email này đã được liên kết với một Apple ID khác. Vui lòng đăng nhập bằng email.",
  apple_err_unavailable: "Hiện chưa thể đăng nhập bằng Apple. Vui lòng dùng email của bạn.",
};

export const signinApple = { en, vi };
export type SigninAppleKey = keyof typeof en;
