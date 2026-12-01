import { appRoute } from "@/lib/app-api";
import { marketAsk, marketGate, marketQuestions } from "@/lib/marketplace/app-market";

// A listing's public questions and answers; asking one.
const list = appRoute("market.questions", ({ player, params }) => marketQuestions(player, params.id), { access: marketGate });
const ask = appRoute("market.ask", ({ player, params, body }) => marketAsk(player, params.id, body.body), { access: marketGate, status: 201 });

export const GET = list.handle;
export const POST = ask.handle;
export const OPTIONS = list.preflight;
