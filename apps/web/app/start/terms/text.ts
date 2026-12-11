import type { Lang } from "@luvallplay/i18n";

type Terms = { title: string; draft: string; back: string; sections: [string, string][] };

// Plain-language draft of the club terms (version in lib/onboarding/start.ts TERMS_VERSION). Needs a lawyer's review and a native Vietnamese read before it is final.
export const TERMS: Record<Lang, Terms> = {
  en: {
    title: "Luvallplay club terms",
    draft: "Plain-language draft, pending legal review. Version",
    back: "Back to your application",
    sections: [
      ["Who may apply", "You may apply if you run, or are authorised to set up, the club you describe. You must give true details and a working email address."],
      ["Review, not instant creation", "Sending the form is an application. Luvallplay staff review it and may approve or decline it, with a reason. Nothing is created, and no web address is reserved, until it is approved."],
      ["Your club and your members", "Once approved, you run the club and are the person who decides how it treats its members. You are responsible for what you and your club's staff post, charge and send, for following the laws where you operate, and for having your members' permission to use their details."],
      ["Payments", "Money for memberships, bookings and shop sales goes to the club's own payment account. Luvallplay does not hold it. The club is responsible for its prices, refunds and taxes."],
      ["Fair use", "Luvallplay may limit or suspend a club that is used to harm others, break the law, send spam, or put the service at risk. Limits on size and use may apply and may change; we tell you before they affect you."],
      ["Your data", "Your application details are used only to review it and to set up and run your club. If you delete your account, your open or declined applications are deleted with it. Members' data stays with the club as set out in the Luvallplay privacy policy."],
      ["Ending", "You can stop at any time. Luvallplay may end a club that breaks these terms. On request we help you take the club's data with you."],
      ["Changes", "If these terms change, we ask you to agree again before the change applies to a club you have not yet set up."],
    ],
  },
  vi: {
    title: "Điều khoản câu lạc bộ Luvallplay",
    draft: "Bản nháp dễ hiểu, chờ rà soát pháp lý. Phiên bản",
    back: "Quay lại đơn đăng ký của bạn",
    sections: [
      ["Ai được đăng ký", "Bạn có thể đăng ký nếu bạn đang điều hành, hoặc được phép lập, câu lạc bộ mà bạn mô tả. Bạn cần cung cấp thông tin đúng và một địa chỉ email dùng được."],
      ["Xét duyệt, không tạo ngay", "Gửi biểu mẫu là gửi một đơn đăng ký. Đội ngũ Luvallplay sẽ xem xét và có thể chấp thuận hoặc từ chối kèm lý do. Chưa có gì được tạo và chưa có địa chỉ web nào được giữ cho đến khi đơn được chấp thuận."],
      ["Câu lạc bộ và thành viên của bạn", "Sau khi được chấp thuận, bạn điều hành câu lạc bộ và quyết định cách câu lạc bộ đối xử với thành viên. Bạn chịu trách nhiệm về những gì bạn và nhân sự câu lạc bộ đăng, thu và gửi, về việc tuân thủ luật nơi bạn hoạt động, và về việc có sự đồng ý của thành viên khi dùng thông tin của họ."],
      ["Thanh toán", "Tiền hội viên, đặt sân và bán hàng đi vào tài khoản thanh toán riêng của câu lạc bộ. Luvallplay không giữ số tiền đó. Câu lạc bộ tự chịu trách nhiệm về giá, hoàn tiền và thuế."],
      ["Sử dụng hợp lý", "Luvallplay có thể giới hạn hoặc tạm ngừng câu lạc bộ bị dùng để gây hại cho người khác, vi phạm pháp luật, gửi thư rác hoặc gây rủi ro cho dịch vụ. Có thể có giới hạn về quy mô và mức sử dụng và có thể thay đổi; chúng tôi báo trước khi chúng ảnh hưởng đến bạn."],
      ["Dữ liệu của bạn", "Thông tin trong đơn chỉ được dùng để xét duyệt, lập và vận hành câu lạc bộ của bạn. Nếu bạn xóa tài khoản, các đơn đang mở hoặc bị từ chối của bạn cũng bị xóa. Dữ liệu thành viên thuộc về câu lạc bộ theo chính sách quyền riêng tư của Luvallplay."],
      ["Chấm dứt", "Bạn có thể dừng bất cứ lúc nào. Luvallplay có thể chấm dứt câu lạc bộ vi phạm các điều khoản này. Khi bạn yêu cầu, chúng tôi hỗ trợ bạn mang dữ liệu câu lạc bộ đi."],
      ["Thay đổi", "Nếu điều khoản thay đổi, chúng tôi sẽ hỏi bạn đồng ý lại trước khi thay đổi áp dụng cho câu lạc bộ mà bạn chưa lập."],
    ],
  },
};
