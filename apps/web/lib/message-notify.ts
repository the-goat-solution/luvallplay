import { sendAdminAlertEmail, sendPlayerNoticeEmail } from "./player-email";
import { clubShortName } from "./club-brand";
import { notifyPlayerByEmail } from "./notify-player";

// Email nudges for new messages. Best effort: a failed email never loses the
// message itself, which is already saved.

export async function notifyAdminsOfPlayerMessage(input: {
  threadId: number;
  playerName: string;
  playerEmail: string;
  subject: string;
  body: string;
}): Promise<void> {
  try {
    await sendAdminAlertEmail({
      subject: `Message from ${input.playerName}: ${input.subject}`,
      heading: `${input.playerName} sent a message`,
      lines: [`${input.subject}`, input.body.slice(0, 1500), `From ${input.playerEmail}`],
      cta: { label: "Reply in the inbox", path: `/admin/inbox/${input.threadId}` },
    });
  } catch (err) {
    console.error("[messages] admin email failed:", err);
  }
}

export async function notifyPlayerOfReply(input: {
  to: string;
  lang: string;
  threadId: number;
  subject: string;
  body: string;
}): Promise<void> {
  const vi = input.lang === "vi";
  try {
    // The reply is already in their Inbox: push (if they asked), and email unless they turned it off.
    const notice = await notifyPlayerByEmail(input.to, {
      kind: "message",
      clubName: clubShortName(),
      title: vi ? "Bạn có tin nhắn mới" : "You have a new message",
      body: input.body,
      path: `/inbox/${input.threadId}`,
    });
    if (!notice.email) return;
    await sendPlayerNoticeEmail({
      to: input.to,
      subject: vi ? `${clubShortName()} đã trả lời: ${input.subject}` : `${clubShortName()} replied: ${input.subject}`,
      heading: vi ? "Bạn có tin nhắn mới" : "You have a new message",
      lines: [input.body.slice(0, 1500)],
      cta: { label: vi ? "Mở tin nhắn" : "Open the conversation", path: `/profile?thread=${input.threadId}`, appPath: `/inbox/${input.threadId}` },
    });
  } catch (err) {
    console.error("[messages] player email failed:", err);
  }
}
