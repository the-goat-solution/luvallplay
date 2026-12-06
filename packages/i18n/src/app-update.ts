// The update nudge and update gate of the store app (apps/app/src/components/UpdateNotice.tsx). Its own namespace, so
// the words load with that lazy component and never weigh on the first screen. English is the source; Vietnamese
// has every key (the type says so); Chinese is partial (./zh-ns-b.ts).
import type { Messages } from "./format.ts";

const en = {
  nudge: "Version {version} of Luvallplay is out.",
  button: "Update",
  later: "Not now",
  block_title: "Update needed",
  block_body: "This version of Luvallplay is too old to keep working. Update it from the store to carry on. Your bookings, ranks and photos are all still there.",
  block_store: "Open the App Store or Google Play and update Luvallplay.",
};

export type AppUpdateKey = keyof typeof en;

const vi: Messages<AppUpdateKey> = {
  nudge: "Luvallplay phiên bản {version} đã có.",
  button: "Cập nhật",
  later: "Để sau",
  block_title: "Cần cập nhật",
  block_body: "Phiên bản Luvallplay này đã quá cũ để tiếp tục hoạt động. Hãy cập nhật từ cửa hàng ứng dụng để tiếp tục. Lịch đặt sân, thứ hạng và ảnh của bạn vẫn còn nguyên.",
  block_store: "Mở App Store hoặc Google Play và cập nhật Luvallplay.",
};

export const appUpdate = { en, vi };
