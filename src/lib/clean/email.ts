export const PERSONAL_EMAIL_DOMAINS = new Set<string>([
  "gmail.com",
  "googlemail.com",
  "yahoo.com",
  "ymail.com",
  "hotmail.com",
  "outlook.com",
  "live.com",
  "msn.com",
  "icloud.com",
  "me.com",
  "aol.com",
  "protonmail.com",
  "proton.me",
]);

const BLANK_SENTINELS = new Set<string>([
  "",
  "n/a",
  "na",
  "null",
  "none",
  "nil",
  "-",
  "--",
  "undefined",
]);

export function normalizeEmail(raw: string | null | undefined): string {
  return (raw ?? "").trim().toLowerCase();
}

export function isBlankEmail(raw: string | null | undefined): boolean {
  const normalized = normalizeEmail(raw);
  return BLANK_SENTINELS.has(normalized);
}

/**
 * Pragmatic email validation:
 * - No internal whitespace
 * - Exactly one '@'
 * - Non-empty local part (<= 64 chars, no leading/trailing/consecutive dots)
 * - Domain with at least one '.', valid DNS labels (1-63 chars, alphanumeric/hyphen), TLD >= 2 chars
 */
export function isValidEmail(raw: string | null | undefined): boolean {
  const email = normalizeEmail(raw);
  if (isBlankEmail(email)) return false;
  if (email.length > 254 || /\s/.test(email)) return false;

  const parts = email.split("@");
  if (parts.length !== 2) return false;

  const [local, domain] = parts;
  if (!local || local.length > 64) return false;
  if (local.startsWith(".") || local.endsWith(".") || local.includes("..")) {
    return false;
  }
  // Reject obvious invalid characters in local part
  if (/[<>()[\]\\,;:\s"]/.test(local)) return false;

  if (!domain || domain.length > 253) return false;
  if (domain.startsWith(".") || domain.endsWith(".") || domain.includes("..")) {
    return false;
  }

  const labels = domain.split(".");
  if (labels.length < 2) return false;

  const labelRegex = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;
  for (const label of labels) {
    if (!labelRegex.test(label)) return false;
  }

  const tld = labels[labels.length - 1];
  if (tld.length < 2 || /^\d+$/.test(tld)) return false;

  return true;
}

export function getEmailDomain(email: string | null | undefined): string | null {
  const normalized = normalizeEmail(email);
  const atIdx = normalized.lastIndexOf("@");
  if (atIdx <= 0 || atIdx === normalized.length - 1) return null;
  return normalized.slice(atIdx + 1);
}

/**
 * Returns true if the email uses a personal/free webmail provider,
 * UNLESS the company domain itself is that same provider (e.g. jane@gmail.com at gmail.com).
 */
export function isPersonalEmail(
  email: string | null | undefined,
  companyDomain?: string | null
): boolean {
  const emailDomain = getEmailDomain(email);
  if (!emailDomain) return false;
  if (!PERSONAL_EMAIL_DOMAINS.has(emailDomain)) return false;

  if (companyDomain) {
    const cleanCompany = companyDomain
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//, "")
      .replace(/^www\./, "")
      .split("/")[0]
      .split(":")[0];
    if (cleanCompany === emailDomain) {
      return false;
    }
  }

  return true;
}
