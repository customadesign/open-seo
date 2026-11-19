const UNIT_MARKERS = new Set([
  "apt",
  "apartment",
  "bldg",
  "building",
  "floor",
  "fl",
  "room",
  "rm",
  "ste",
  "suite",
  "unit",
]);

const STREET_SUFFIXES: Record<string, string> = {
  avenue: "ave",
  boulevard: "blvd",
  circle: "cir",
  court: "ct",
  drive: "dr",
  expressway: "expy",
  highway: "hwy",
  lane: "ln",
  parkway: "pkwy",
  place: "pl",
  road: "rd",
  square: "sq",
  street: "st",
  terrace: "ter",
  trail: "trl",
};

const DIRECTIONS: Record<string, string> = {
  east: "e",
  north: "n",
  northeast: "ne",
  northwest: "nw",
  south: "s",
  southeast: "se",
  southwest: "sw",
  west: "w",
};

function fold(value: string) {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function alphanumericTokens(value: string) {
  return fold(value)
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

export function normalizeBusinessName(value: string) {
  const ignored = new Set([
    "co",
    "company",
    "corp",
    "corporation",
    "inc",
    "incorporated",
    "limited",
    "llc",
    "ltd",
  ]);
  return alphanumericTokens(value)
    .filter((token) => !ignored.has(token))
    .join(" ");
}

const US_REGIONS: Record<string, string> = {
  alabama: "al",
  alaska: "ak",
  arizona: "az",
  arkansas: "ar",
  california: "ca",
  colorado: "co",
  connecticut: "ct",
  delaware: "de",
  "district of columbia": "dc",
  florida: "fl",
  georgia: "ga",
  hawaii: "hi",
  idaho: "id",
  illinois: "il",
  indiana: "in",
  iowa: "ia",
  kansas: "ks",
  kentucky: "ky",
  louisiana: "la",
  maine: "me",
  maryland: "md",
  massachusetts: "ma",
  michigan: "mi",
  minnesota: "mn",
  mississippi: "ms",
  missouri: "mo",
  montana: "mt",
  nebraska: "ne",
  nevada: "nv",
  "new hampshire": "nh",
  "new jersey": "nj",
  "new mexico": "nm",
  "new york": "ny",
  "north carolina": "nc",
  "north dakota": "nd",
  ohio: "oh",
  oklahoma: "ok",
  oregon: "or",
  pennsylvania: "pa",
  "rhode island": "ri",
  "south carolina": "sc",
  "south dakota": "sd",
  tennessee: "tn",
  texas: "tx",
  utah: "ut",
  vermont: "vt",
  virginia: "va",
  washington: "wa",
  "west virginia": "wv",
  wisconsin: "wi",
  wyoming: "wy",
  "puerto rico": "pr",
  guam: "gu",
  "american samoa": "as",
  "virgin islands": "vi",
  "northern mariana islands": "mp",
};

const stateBeforeZip = new RegExp(
  `\\b(${Object.keys(US_REGIONS).join("|")}) (?=\\d{5}$)`,
);

export function normalizeAddress(value: string, countryCode = "US") {
  let address = fold(value).replace(/#\s*[a-z0-9-]+/g, " ");
  if (countryCode.toUpperCase() === "US") {
    address = address
      .replace(
        /(?:[,\s]+)(?:united states(?: of america)?|u\.?s\.?(?:a\.?)?)\s*$/i,
        "",
      )
      .replace(/\b(\d{5})-\d{4}\s*$/, "$1");
    address = alphanumericTokens(address)
      .join(" ")
      .replace(stateBeforeZip, (state) => US_REGIONS[state.trim()] + " ");
  }
  const tokens = alphanumericTokens(address);
  const normalized: string[] = [];
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (!token) continue;
    if (UNIT_MARKERS.has(token)) {
      // Unit labels and the immediately following identifier are omitted;
      // directories routinely reorder or omit suite data.
      index += 1;
      continue;
    }
    normalized.push(STREET_SUFFIXES[token] ?? DIRECTIONS[token] ?? token);
  }
  return normalized.join(" ");
}

export function normalizePhone(value: string) {
  const digits = value.replace(/\D/g, "");
  if (digits.length === 11 && digits.startsWith("1")) return digits.slice(1);
  return digits;
}

export function normalizeWebsite(value: string) {
  try {
    const candidate = /^https?:\/\//i.test(value) ? value : `https://${value}`;
    const url = new URL(candidate);
    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    const path = url.pathname.replace(/\/+$/, "");
    return `${host}${path === "/" ? "" : path}`;
  } catch {
    return fold(value)
      .replace(/^https?:\/\//, "")
      .replace(/^www\./, "")
      .replace(/\/+$/, "");
  }
}
