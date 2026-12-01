const PREFIX_REGEX =
  /^(?:professor|prof|dr|mr|mrs|ms|miss|sir)\.?(?=\s|$)/i;

// Matches emojis, pictographs, miscellaneous symbols, variation selectors, ZWJ
const EMOJI_AND_SYMBOL_REGEX =
  /[\p{Extended_Pictographic}\p{So}\u200D\uFE0E\uFE0F\u20E3]/gu;

/**
 * Clean a lead's first name:
 * 1. Strip honorific prefixes (Dr, Prof, Professor, Mr, Mrs, Ms, Miss, Sir; optional period, case-insensitive)
 * 2. Strip emojis and decorative symbols
 * 3. If a prefix or symbol was removed and >1 word remains, keep only the first word (e.g. "Dr. Mary Ann" -> "Mary")
 * 4. Otherwise leave as-is (e.g. "Jane Smith" stays "Jane Smith")
 */
export function cleanFirstName(raw: string | null | undefined): string {
  if (!raw) return "";
  let value = raw.trim();
  if (!value) return "";

  let modified = false;

  // Strip emojis and symbols
  const withoutSymbols = value.replace(EMOJI_AND_SYMBOL_REGEX, " ");
  if (withoutSymbols !== value) {
    modified = true;
    value = withoutSymbols;
  }

  value = value.replace(/\s+/g, " ").trim();

  // Strip one or more leading honorific prefixes
  while (true) {
    const match = value.match(PREFIX_REGEX);
    if (!match) break;
    modified = true;
    value = value.slice(match[0].length).replace(/^[.,\s]+/, "").trim();
  }

  value = value.replace(/\s+/g, " ").trim();
  if (!value) return "";

  const words = value.split(" ").filter(Boolean);
  if (modified && words.length > 1) {
    return words[0];
  }

  return words.join(" ");
}

// Multi-word and single-word legal entity suffixes (ordered longest-first where relevant)
const COMPANY_SUFFIXES = [
  "private limited",
  "public limited company",
  "incorporated",
  "corporation",
  "pte\\.?\\s+ltd\\.?",
  "pty\\.?\\s+ltd\\.?",
  "pvt\\.?\\s+ltd\\.?",
  "co\\.?,?\\s+ltd\\.?",
  "s\\.a\\.r\\.l\\.?",
  "s\\.a\\.",
  "s\\.l\\.",
  "b\\.v\\.",
  "n\\.v\\.",
  "gmbh",
  "sarl",
  "corp\\.?",
  "inc\\.?",
  "ltd\\.?",
  "llc\\.?",
  "llp\\.?",
  "plc\\.?",
  "lp\\.?",
  "co\\.?",
  "limited",
  "ag",
  "bv",
  "nv",
  "sa",
  "sl",
  "oy",
  "ab",
  "as",
];

const TRAILING_SUFFIX_REGEX = new RegExp(
  `(?:,\\s*|\\s+)(?:${COMPANY_SUFFIXES.join("|")})\\s*$`,
  "i"
);

// Trailing taglines/headlines separated by spaced hyphens, pipes, en/em-dashes, or colons
const TAGLINE_SEPARATOR_REGEX = /\s+(?:\||-|–|—|:)\s+.*$/;

const COUNTRY_OR_TAG_PARENS = new Set([
  "us",
  "usa",
  "uk",
  "gb",
  "ca",
  "au",
  "in",
  "eu",
  "de",
  "fr",
  "sg",
  "global",
  "emea",
  "apac",
  "latam",
  "hq",
]);

function stripCompanySuffixes(name: string): string {
  let result = name.trim();
  // Loop in case of stacked suffixes like "Example Co., Ltd." or "Acme, Inc., LLC"
  for (let i = 0; i < 4; i++) {
    const next = result.replace(TRAILING_SUFFIX_REGEX, "").replace(/[,.\s]+$/, "").trim();
    if (next === result) break;
    result = next;
  }
  return result;
}

function isShortAbbreviation(text: string): boolean {
  const lettersOnly = text.replace(/[^a-zA-Z0-9]/g, "");
  if (!lettersOnly) return false;
  // Single token up to 6 chars (e.g. TFWW, IBM, GE, A.B.C.) and not a normal lowercase word > 4 chars
  const hasSpaces = /\s/.test(text.trim());
  if (hasSpaces) return false;
  if (lettersOnly.length <= 6 && text === text.toUpperCase()) return true;
  if (lettersOnly.length <= 4) return true;
  return false;
}

/**
 * Clean a company name:
 * 1. Strip trailing headlines/taglines after separators like " - ", " | ", " – "
 * 2. Handle parentheticals: if main part is a short abbreviation + suffix and a parenthetical exists
 *    (e.g. "TFWW, Inc (TForce Worldwide)"), prefer the parenthetical ("TForce Worldwide")
 * 3. Strip corporate suffixes (Ltd, Pte Ltd, Co Ltd, Inc, LLC, LLP, etc.) with optional commas/periods
 */
export function cleanCompanyName(raw: string | null | undefined): string {
  if (!raw) return "";
  let value = raw.replace(/\s+/g, " ").trim();
  if (!value) return "";

  // Check for parenthetical before stripping taglines outside it, or strip trailing tagline first
  // Only strip tagline if it appears outside parentheses
  const parenMatch = value.match(/^(.+?)\s*\(([^()]+)\)\s*(.*)$/);
  if (parenMatch) {
    const beforeParen = parenMatch[1].trim();
    const insideParen = parenMatch[2].trim();
    const afterParen = parenMatch[3].trim();

    const cleanedBefore = stripCompanySuffixes(beforeParen);
    const insideLower = insideParen.toLowerCase();

    if (
      insideParen.length > cleanedBefore.length &&
      !COUNTRY_OR_TAG_PARENS.has(insideLower) &&
      isShortAbbreviation(cleanedBefore)
    ) {
      const cleanedInside = stripCompanySuffixes(
        insideParen.replace(TAGLINE_SEPARATOR_REGEX, "").trim()
      );
      if (cleanedInside) return cleanedInside;
    }

    // If afterParen starts with a tagline separator, drop it
    if (afterParen && /^\s*(?:\||-|–|—|:)/.test(` ${afterParen}`)) {
      value = `${beforeParen} (${insideParen})`.trim();
    }
  }

  // Strip trailing headlines/taglines
  value = value.replace(TAGLINE_SEPARATOR_REGEX, "").trim();

  // Strip corporate suffixes
  value = stripCompanySuffixes(value);

  return value.replace(/\s+/g, " ").trim();
}

/**
 * Normalized company key used for deduplication when no domain is available.
 */
export function normalizeCompanyKey(companyName: string | null | undefined): string {
  const cleaned = cleanCompanyName(companyName).toLowerCase();
  return cleaned.replace(/[^a-z0-9]+/g, " ").trim();
}
