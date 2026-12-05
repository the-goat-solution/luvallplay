// The club admin in Chinese (Simplified), phase Z3. Gathers the four slices (admin-zh-1..4.ts, one per quarter of the English
// file) into one lookup. PARTIAL like the rest of Chinese until ZH_COMPLETE: a key left out reads in English (at() in ./admin.ts).
// A first draft: a fluent Mandarin speaker must review it (docs/i18n/zh-chinese.md, phase Z6).
import type { AdminKey } from "./admin.ts";

export const adminZh: Partial<Record<AdminKey, string>> = {};
