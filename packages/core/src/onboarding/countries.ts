// The countries a new club can be started in from the platform console, with
// what each one sets by itself (build plan §7.2 step ②: "country sets region,
// currency, payment flow"). Pure data.
//
// Worldwide: every country and territory with an ISO 3166-1 code, and any IANA
// time zone. Every club's data lives in one region (§6.9) and Sydney is the
// only one running, so every country is placed there until another region
// runs; a club's country and time zone never move its data by themselves.

export type OnboardingCountry = {
  /** ISO 3166-1 alpha-2. */
  code: string;
  /** The region the club's data lives in. */
  region: string;
  /** The usual time zone (IANA); any other zone can be picked instead. */
  timezone: string;
  /** ISO 4217. */
  currency: string;
  /** Telephone country code, for numbers written the local way (021…, 0412…). */
  callingCode: string;
  /** The club's first language. */
  language: "en" | "vi";
};

/** code, currency, calling code, usual time zone: one country a line. */
const WORLD = `
  AD EUR 376 Europe/Andorra
  AE AED 971 Asia/Dubai
  AF AFN 93 Asia/Kabul
  AG XCD 1 America/Antigua
  AI XCD 1 America/Anguilla
  AL ALL 355 Europe/Tirane
  AM AMD 374 Asia/Yerevan
  AO AOA 244 Africa/Luanda
  AQ USD 672 Antarctica/McMurdo
  AR ARS 54 America/Argentina/Buenos_Aires
  AS USD 1 Pacific/Pago_Pago
  AT EUR 43 Europe/Vienna
  AU AUD 61 Australia/Sydney
  AW AWG 297 America/Aruba
  AX EUR 358 Europe/Mariehamn
  AZ AZN 994 Asia/Baku
  BA BAM 387 Europe/Sarajevo
  BB BBD 1 America/Barbados
  BD BDT 880 Asia/Dhaka
  BE EUR 32 Europe/Brussels
  BF XOF 226 Africa/Ouagadougou
  BG BGN 359 Europe/Sofia
  BH BHD 973 Asia/Bahrain
  BI BIF 257 Africa/Bujumbura
  BJ XOF 229 Africa/Porto-Novo
  BL EUR 590 America/St_Barthelemy
  BM BMD 1 Atlantic/Bermuda
  BN BND 673 Asia/Brunei
  BO BOB 591 America/La_Paz
  BQ USD 599 America/Kralendijk
  BR BRL 55 America/Sao_Paulo
  BS BSD 1 America/Nassau
  BT BTN 975 Asia/Thimphu
  BV NOK 47 Europe/Oslo
  BW BWP 267 Africa/Gaborone
  BY BYN 375 Europe/Minsk
  BZ BZD 501 America/Belize
  CA CAD 1 America/Toronto
  CC AUD 61 Indian/Cocos
  CD CDF 243 Africa/Kinshasa
  CF XAF 236 Africa/Bangui
  CG XAF 242 Africa/Brazzaville
  CH CHF 41 Europe/Zurich
  CI XOF 225 Africa/Abidjan
  CK NZD 682 Pacific/Rarotonga
  CL CLP 56 America/Santiago
  CM XAF 237 Africa/Douala
  CN CNY 86 Asia/Shanghai
  CO COP 57 America/Bogota
  CR CRC 506 America/Costa_Rica
  CU CUP 53 America/Havana
  CV CVE 238 Atlantic/Cape_Verde
  CW ANG 599 America/Curacao
  CX AUD 61 Indian/Christmas
  CY EUR 357 Asia/Nicosia
  CZ CZK 420 Europe/Prague
  DE EUR 49 Europe/Berlin
  DJ DJF 253 Africa/Djibouti
  DK DKK 45 Europe/Copenhagen
  DM XCD 1 America/Dominica
  DO DOP 1 America/Santo_Domingo
  DZ DZD 213 Africa/Algiers
  EC USD 593 America/Guayaquil
  EE EUR 372 Europe/Tallinn
  EG EGP 20 Africa/Cairo
  EH MAD 212 Africa/El_Aaiun
  ER ERN 291 Africa/Asmara
  ES EUR 34 Europe/Madrid
  ET ETB 251 Africa/Addis_Ababa
  FI EUR 358 Europe/Helsinki
  FJ FJD 679 Pacific/Fiji
  FK FKP 500 Atlantic/Stanley
  FM USD 691 Pacific/Pohnpei
  FO DKK 298 Atlantic/Faroe
  FR EUR 33 Europe/Paris
  GA XAF 241 Africa/Libreville
  GB GBP 44 Europe/London
  GD XCD 1 America/Grenada
  GE GEL 995 Asia/Tbilisi
  GF EUR 594 America/Cayenne
  GG GBP 44 Europe/Guernsey
  GH GHS 233 Africa/Accra
  GI GIP 350 Europe/Gibraltar
  GL DKK 299 America/Nuuk
  GM GMD 220 Africa/Banjul
  GN GNF 224 Africa/Conakry
  GP EUR 590 America/Guadeloupe
  GQ XAF 240 Africa/Malabo
  GR EUR 30 Europe/Athens
  GS GBP 500 Atlantic/South_Georgia
  GT GTQ 502 America/Guatemala
  GU USD 1 Pacific/Guam
  GW XOF 245 Africa/Bissau
  GY GYD 592 America/Guyana
  HK HKD 852 Asia/Hong_Kong
  HM AUD 672 Indian/Kerguelen
  HN HNL 504 America/Tegucigalpa
  HR EUR 385 Europe/Zagreb
  HT HTG 509 America/Port-au-Prince
  HU HUF 36 Europe/Budapest
  ID IDR 62 Asia/Jakarta
  IE EUR 353 Europe/Dublin
  IL ILS 972 Asia/Jerusalem
  IM GBP 44 Europe/Isle_of_Man
  IN INR 91 Asia/Kolkata
  IO USD 246 Indian/Chagos
  IQ IQD 964 Asia/Baghdad
  IR IRR 98 Asia/Tehran
  IS ISK 354 Atlantic/Reykjavik
  IT EUR 39 Europe/Rome
  JE GBP 44 Europe/Jersey
  JM JMD 1 America/Jamaica
  JO JOD 962 Asia/Amman
  JP JPY 81 Asia/Tokyo
  KE KES 254 Africa/Nairobi
  KG KGS 996 Asia/Bishkek
  KH KHR 855 Asia/Phnom_Penh
  KI AUD 686 Pacific/Tarawa
  KM KMF 269 Indian/Comoro
  KN XCD 1 America/St_Kitts
  KP KPW 850 Asia/Pyongyang
  KR KRW 82 Asia/Seoul
  KW KWD 965 Asia/Kuwait
  KY KYD 1 America/Cayman
  KZ KZT 7 Asia/Almaty
  LA LAK 856 Asia/Vientiane
  LB LBP 961 Asia/Beirut
  LC XCD 1 America/St_Lucia
  LI CHF 423 Europe/Vaduz
  LK LKR 94 Asia/Colombo
  LR LRD 231 Africa/Monrovia
  LS LSL 266 Africa/Maseru
  LT EUR 370 Europe/Vilnius
  LU EUR 352 Europe/Luxembourg
  LV EUR 371 Europe/Riga
  LY LYD 218 Africa/Tripoli
  MA MAD 212 Africa/Casablanca
  MC EUR 377 Europe/Monaco
  MD MDL 373 Europe/Chisinau
  ME EUR 382 Europe/Podgorica
  MF EUR 590 America/Marigot
  MG MGA 261 Indian/Antananarivo
  MH USD 692 Pacific/Majuro
  MK MKD 389 Europe/Skopje
  ML XOF 223 Africa/Bamako
  MM MMK 95 Asia/Yangon
  MN MNT 976 Asia/Ulaanbaatar
  MO MOP 853 Asia/Macau
  MP USD 1 Pacific/Saipan
  MQ EUR 596 America/Martinique
  MR MRU 222 Africa/Nouakchott
  MS XCD 1 America/Montserrat
  MT EUR 356 Europe/Malta
  MU MUR 230 Indian/Mauritius
  MV MVR 960 Indian/Maldives
  MW MWK 265 Africa/Blantyre
  MX MXN 52 America/Mexico_City
  MY MYR 60 Asia/Kuala_Lumpur
  MZ MZN 258 Africa/Maputo
  NA NAD 264 Africa/Windhoek
  NC XPF 687 Pacific/Noumea
  NE XOF 227 Africa/Niamey
  NF AUD 672 Pacific/Norfolk
  NG NGN 234 Africa/Lagos
  NI NIO 505 America/Managua
  NL EUR 31 Europe/Amsterdam
  NO NOK 47 Europe/Oslo
  NP NPR 977 Asia/Kathmandu
  NR AUD 674 Pacific/Nauru
  NU NZD 683 Pacific/Niue
  NZ NZD 64 Pacific/Auckland
  OM OMR 968 Asia/Muscat
  PA PAB 507 America/Panama
  PE PEN 51 America/Lima
  PF XPF 689 Pacific/Tahiti
  PG PGK 675 Pacific/Port_Moresby
  PH PHP 63 Asia/Manila
  PK PKR 92 Asia/Karachi
  PL PLN 48 Europe/Warsaw
  PM EUR 508 America/Miquelon
  PN NZD 64 Pacific/Pitcairn
  PR USD 1 America/Puerto_Rico
  PS ILS 970 Asia/Gaza
  PT EUR 351 Europe/Lisbon
  PW USD 680 Pacific/Palau
  PY PYG 595 America/Asuncion
  QA QAR 974 Asia/Qatar
  RE EUR 262 Indian/Reunion
  RO RON 40 Europe/Bucharest
  RS RSD 381 Europe/Belgrade
  RU RUB 7 Europe/Moscow
  RW RWF 250 Africa/Kigali
  SA SAR 966 Asia/Riyadh
  SB SBD 677 Pacific/Guadalcanal
  SC SCR 248 Indian/Mahe
  SD SDG 249 Africa/Khartoum
  SE SEK 46 Europe/Stockholm
  SG SGD 65 Asia/Singapore
  SH SHP 290 Atlantic/St_Helena
  SI EUR 386 Europe/Ljubljana
  SJ NOK 47 Arctic/Longyearbyen
  SK EUR 421 Europe/Bratislava
  SL SLE 232 Africa/Freetown
  SM EUR 378 Europe/San_Marino
  SN XOF 221 Africa/Dakar
  SO SOS 252 Africa/Mogadishu
  SR SRD 597 America/Paramaribo
  SS SSP 211 Africa/Juba
  ST STN 239 Africa/Sao_Tome
  SV USD 503 America/El_Salvador
  SX ANG 1 America/Lower_Princes
  SY SYP 963 Asia/Damascus
  SZ SZL 268 Africa/Mbabane
  TC USD 1 America/Grand_Turk
  TD XAF 235 Africa/Ndjamena
  TF EUR 262 Indian/Kerguelen
  TG XOF 228 Africa/Lome
  TH THB 66 Asia/Bangkok
  TJ TJS 992 Asia/Dushanbe
  TK NZD 690 Pacific/Fakaofo
  TL USD 670 Asia/Dili
  TM TMT 993 Asia/Ashgabat
  TN TND 216 Africa/Tunis
  TO TOP 676 Pacific/Tongatapu
  TR TRY 90 Europe/Istanbul
  TT TTD 1 America/Port_of_Spain
  TV AUD 688 Pacific/Funafuti
  TW TWD 886 Asia/Taipei
  TZ TZS 255 Africa/Dar_es_Salaam
  UA UAH 380 Europe/Kyiv
  UG UGX 256 Africa/Kampala
  UM USD 1 Pacific/Wake
  US USD 1 America/New_York
  UY UYU 598 America/Montevideo
  UZ UZS 998 Asia/Tashkent
  VA EUR 39 Europe/Vatican
  VC XCD 1 America/St_Vincent
  VE VES 58 America/Caracas
  VG USD 1 America/Tortola
  VI USD 1 America/St_Thomas
  VN VND 84 Asia/Ho_Chi_Minh
  VU VUV 678 Pacific/Efate
  WF XPF 681 Pacific/Wallis
  WS WST 685 Pacific/Apia
  XK EUR 383 Europe/Belgrade
  YE YER 967 Asia/Aden
  YT EUR 262 Indian/Mayotte
  ZA ZAR 27 Africa/Johannesburg
  ZM ZMW 260 Africa/Lusaka
  ZW ZWL 263 Africa/Harare
`;

export const ONBOARDING_COUNTRIES: readonly OnboardingCountry[] = WORLD.trim()
  .split("\n")
  .map((line) => {
    const [code, currency, callingCode, timezone] = line.trim().split(" ");
    return { code, region: "syd", timezone, currency, callingCode, language: code === "VN" ? ("vi" as const) : ("en" as const) };
  });

/** Where a new draft starts (the first club is in New Zealand). */
export const DEFAULT_COUNTRY: OnboardingCountry = ONBOARDING_COUNTRIES.find((c) => c.code === "NZ")!;

export function countryOf(code: string | null | undefined): OnboardingCountry | null {
  return ONBOARDING_COUNTRIES.find((c) => c.code === code) ?? null;
}

/** Whether the runtime knows the IANA time zone (what tenants.timezone must hold to format dates). */
export function isTimeZone(zone: string): boolean {
  if (!/^[A-Za-z][A-Za-z0-9_+\-]*(\/[A-Za-z0-9_+\-]+){0,2}$/.test(zone)) return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

/** Every time zone the runtime offers, for the picker (the country's usual one is listed first by the screen). */
export function allTimeZones(): string[] {
  const list = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.("timeZone") ?? [];
  return list.length ? list : ONBOARDING_COUNTRIES.map((c) => c.timezone);
}

/** Sports a club can say it plays (tenants.sports). The Arena's scoring is badminton's. */
export const ONBOARDING_SPORTS = ["badminton", "pickleball", "tennis", "table-tennis", "squash", "volleyball"] as const;
export type OnboardingSport = (typeof ONBOARDING_SPORTS)[number];

/** Weekdays, in the words the database stores (memberships.days, play-day templates). */
export const WEEKDAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"] as const;
export type Weekday = (typeof WEEKDAYS)[number];
