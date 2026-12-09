// What can't be sold on the Marketplace (Marketplace plan, Global
// Constraints). Data only: rules.ts reads it through Social's word screen.
//
// NOT FINAL: the owner and counsel review this file at gate Z, and a
// Vietnamese speaker reviews the Vietnamese entries.
//
// How the words are matched (packages/core/src/social/screen.ts):
// - Whole words or phrases, any case. An entry never matches inside a longer
//   word, so a plural is its own entry.
// - Look-alike digits are read as letters ("v4pe" is "vape").
// - An entry with no diacritics matches however the text is decorated.
// - An entry WITH diacritics (Vietnamese) matches the same word typed with
//   the same marks, or typed with none. So "thuốc lá điện tử" also catches
//   "thuoc la dien tu", but text typed plain that happens to spell an entry
//   is refused too. Leave out any entry whose plain spelling is everyday
//   talk: "hàng giả" (fake goods) is also "hang gia" in "hàng giá rẻ"
//   (cheap goods); "chó con" (puppy) is also "cho con" (give the child);
//   "vé xem" (ticket) is also "về xem" (come and see); "kệ", "súng" alone.
// - Leave out English words that are also gear: "gun" (massage gun, glue
//   gun), "prescription" (prescription sports glasses), "passport" (a
//   passport holder).
// - Plain words and spaces only (a hyphen or apostrophe splits words); an
//   entry with any other symbol is skipped.
//
// - A phrase in BANNED_EXCEPTIONS is taken out of the text before the words
//   are looked for, so "pistol grip" isn't a pistol. The rest of the text is
//   still checked: "a replica jersey and a replica racquet" is refused.
//
// A listing with any of these words is refused with `banned_item`. Reports
// (`prohibited_item`) and moderators catch what the words miss.

export const BANNED_KINDS = [
  "weapons",
  "drugs",
  "alcohol",
  "tobacco",
  "animals",
  "counterfeit",
  "adult",
  "personal_data",
  "gift_cards",
  "tickets",
] as const;
export type BannedKind = (typeof BANNED_KINDS)[number];

export const BANNED_ITEMS: readonly { kind: BannedKind; words: readonly string[] }[] = [
  {
    kind: "weapons",
    words: [
      "firearm", "firearms", "pistol", "pistols", "rifle", "rifles", "shotgun", "revolver",
      "ammunition", "ammo", "bullets", "taser", "stun gun", "pepper spray", "knuckle duster", "brass knuckles",
      "switchblade", "machete", "crossbow", "airsoft",
      "súng hơi", "súng ngắn", "súng săn", "đạn dược", "dao găm", "mã tấu", "dùi cui điện", "bình xịt hơi cay",
    ],
  },
  {
    kind: "drugs",
    words: [
      "cocaine", "heroin", "meth", "methamphetamine", "mdma", "ecstasy", "lsd", "ketamine", "marijuana", "cannabis",
      "weed", "steroid", "steroids", "anabolic", "testosterone", "hgh", "prescription drugs", "prescription medicine", "viagra", "adderall", "xanax",
      "oxycodone", "tramadol", "codeine", "painkillers", "sarms",
      "ma túy", "ma tuý", "cần sa", "thuốc lắc", "thuốc kê đơn", "thuốc tăng cơ", "thuốc giảm đau",
    ],
  },
  {
    kind: "alcohol",
    words: ["alcohol", "beer", "beers", "wine", "wines", "vodka", "whisky", "whiskey", "rum", "gin", "liquor", "champagne", "soju", "rượu", "rượu vang", "bia hơi", "bia lon"],
  },
  {
    kind: "tobacco",
    words: [
      "tobacco", "cigarette", "cigarettes", "e cigarette", "e cigarettes", "cigar", "cigars", "vape", "vapes", "vaping", "e cig", "e cigs", "ecig", "ecigs",
      "juul", "nicotine", "shisha", "hookah", "snus",
      "thuốc lá", "thuốc lá điện tử", "thuốc lào", "xì gà", "pod vape", "tinh dầu vape",
    ],
  },
  {
    kind: "animals",
    words: ["puppy", "puppies", "kitten", "kittens", "live animal", "live animals", "pet for sale", "pets for sale", "mèo con", "thú cưng", "động vật sống"],
  },
  {
    kind: "counterfeit",
    words: [
      "counterfeit", "replica", "replicas", "knockoff", "knockoffs", "knock off", "super fake", "fake copy", "mirror copy",
      "hàng nhái", "hàng fake", "hàng rep", "hàng giả mạo", "hàng super fake", "hàng copy",
    ],
  },
  {
    kind: "adult",
    words: ["porn", "porno", "pornography", "xxx", "sex toy", "sex toys", "escort", "escorts", "onlyfans", "phim sex", "đồ chơi tình dục", "phim người lớn", "đồ chơi người lớn"],
  },
  {
    kind: "personal_data",
    words: [
      "personal data", "customer list", "customer data", "email list", "phone list", "leaked data",
      "id card", "identity card", "driver licence", "driver license",
      "dữ liệu cá nhân", "danh sách khách hàng", "data khách hàng", "căn cước", "cccd", "cmnd", "bằng lái",
    ],
  },
  {
    kind: "gift_cards",
    words: ["gift card", "gift cards", "giftcard", "voucher", "vouchers", "coupon", "coupons", "promo code", "thẻ quà tặng", "phiếu quà tặng", "mã giảm giá", "thẻ cào", "phiếu mua hàng"],
  },
  {
    // The rule is "tickets above face value". The code can't see a face
    // value, so it refuses tickets; the owner may narrow this at the gate.
    kind: "tickets",
    words: ["ticket", "tickets", "e ticket", "phe vé", "vé vào cửa", "vé concert", "vé ca nhạc", "vé xem phim", "vé máy bay"],
  },
];

/**
 * Gear whose name has a banned word in it. Matched as typed, whole words,
 * any case, a hyphen or spaces between the words. Only the phrase is
 * forgiven: "replica" elsewhere in the same text still counts.
 *
 * - "replica jersey": a licensed fan copy of a team's shirt, not a fake. A
 *   "replica racquet" (or shoe, or bag) is still counterfeit.
 * - "wine red": a colour. "red wine" is still alcohol.
 * - "ID card holder", "ticket holder", "ticket pocket": parts of a bag.
 * - "voucher included", "warranty voucher": paperwork that comes with gear.
 * - "pistol grip": a handle shape.
 */
export const BANNED_EXCEPTIONS: readonly string[] = [
  "replica jersey", "replica jerseys", "replica shirt", "replica shirts", "replica kit", "replica kits",
  "wine red", "wine colour", "wine color", "wine coloured", "wine colored",
  "id card holder", "id card holders", "id card case", "card holder", "card holders",
  "ticket holder", "ticket holders", "ticket pocket", "ticket pockets",
  "voucher included", "vouchers included", "warranty voucher", "warranty vouchers",
  "pistol grip", "pistol grips",
];
