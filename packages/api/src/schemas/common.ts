// Shapes every module of the players' app API shares.
import { z } from "zod";

/** The languages every released client knows and the server writes in: English and Vietnamese. Responses use this, so an old app never meets a value it can't read. */
export const langSchema = z.enum(["en", "vi"]);

/**
 * The languages an ACCOUNT can have (players.lang is plain text: no database constraint): the two above, plus Chinese
 * ("zh", Simplified script; docs/i18n/zh-chinese.md), which a person may save so their choice follows them. Only
 * requests accept it, and responses carry it in their own new field (`uiLang`), never in `lang`: a new value in `lang`
 * would break the apps already released (the contract test says so). Te reo Maori is never here: it is one device's
 * choice. Server-sent text (emails, notices, the admin) is English for "zh" (docs/NOTIFICATIONS.md); in `lang` an
 * account that chose zh reads "en".
 */
export const accountLangSchema = z.enum(["en", "vi", "zh"]);

/** Every error answer: a stable code the app switches on, and sometimes a sentence for logs. */
export const errorSchema = z.object({
  error: z.string(),
  message: z.string().optional(),
});
export type ApiErrorBody = z.infer<typeof errorSchema>;

/** The answer when there's nothing to say but "done". */
export const okResponse = z.object({ ok: z.literal(true) });
/** The body of a POST that takes no fields. */
export const emptyRequest = z.object({});
