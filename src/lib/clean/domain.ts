import { parse } from "tldts";

function stripToHostname(input: string | null | undefined): string | null {
  if (!input) return null;
  let value = input.trim().toLowerCase();
  if (!value) return null;

  // Handle email inputs if passed directly
  if (value.includes("@") && !value.includes("/")) {
    value = value.slice(value.lastIndexOf("@") + 1);
  }

  // Strip scheme and leading slashes
  value = value.replace(/^[a-z][a-z0-9+.-]*:\/\//i, "");
  // Strip userinfo if present
  const slashIdx = value.indexOf("/");
  if (slashIdx !== -1) value = value.slice(0, slashIdx);
  const queryIdx = value.indexOf("?");
  if (queryIdx !== -1) value = value.slice(0, queryIdx);
  const hashIdx = value.indexOf("#");
  if (hashIdx !== -1) value = value.slice(0, hashIdx);
  if (value.includes("@")) value = value.slice(value.lastIndexOf("@") + 1);
  // Strip port
  value = value.replace(/:\d+$/, "");
  // Strip leading www.
  value = value.replace(/^www\./, "");

  if (!value || !value.includes(".")) return null;
  return value;
}

export interface ParsedDomainInfo {
  hostname: string;
  registrableDomain: string;
  domainLabel: string;
}

/**
 * Uses tldts to extract the registrable domain and second-level domain label (ignoring TLD).
 * Example: mail.acme.co.uk -> { registrableDomain: "acme.co.uk", domainLabel: "acme" }
 */
export function parseDomainInfo(
  input: string | null | undefined
): ParsedDomainInfo | null {
  const hostname = stripToHostname(input);
  if (!hostname) return null;

  const parsed = parse(hostname, { allowPrivateDomains: true });
  if (!parsed.domain || !parsed.domainWithoutSuffix) {
    // Fallback for non-PSL internal/custom domains like foo.local
    const parts = hostname.split(".").filter(Boolean);
    if (parts.length < 2) return null;
    return {
      hostname,
      registrableDomain: parts.slice(-2).join("."),
      domainLabel: parts[parts.length - 2],
    };
  }

  return {
    hostname,
    registrableDomain: parsed.domain,
    domainLabel: parsed.domainWithoutSuffix.toLowerCase(),
  };
}

/**
 * Derives a normalized registrable domain from an explicit domain field,
 * falling back to a website URL field.
 */
export function deriveCompanyDomain(
  domainField?: string | null,
  websiteField?: string | null
): string | null {
  const fromDomain = parseDomainInfo(domainField);
  if (fromDomain) return fromDomain.registrableDomain;

  const fromWebsite = parseDomainInfo(websiteField);
  if (fromWebsite) return fromWebsite.registrableDomain;

  return null;
}

export interface DomainMatchResult {
  matches: boolean;
  emailLabel: string | null;
  companyLabel: string | null;
  reason: "matched" | "no_company_domain" | "invalid_email_domain" | "mismatch";
}

/**
 * Compares the email domain label (second-level domain without TLD) against
 * the company domain label.
 *
 * Rules:
 * - pat@acme.io vs acme.com -> match (both label "acme")
 * - alex@mail.acme.com vs https://www.acme.com -> match (both label "acme")
 * - lee@otherco.com vs acme.com -> mismatch
 * - No company domain available -> keep (nothing to contradict)
 */
export function checkEmailDomainMatch(
  email: string | null | undefined,
  companyDomainOrWebsite: string | null | undefined
): DomainMatchResult {
  const companyInfo = parseDomainInfo(companyDomainOrWebsite);
  if (!companyInfo) {
    return {
      matches: true,
      emailLabel: null,
      companyLabel: null,
      reason: "no_company_domain",
    };
  }

  const emailInfo = parseDomainInfo(email);
  if (!emailInfo) {
    return {
      matches: false,
      emailLabel: null,
      companyLabel: companyInfo.domainLabel,
      reason: "invalid_email_domain",
    };
  }

  if (emailInfo.domainLabel === companyInfo.domainLabel) {
    return {
      matches: true,
      emailLabel: emailInfo.domainLabel,
      companyLabel: companyInfo.domainLabel,
      reason: "matched",
    };
  }

  return {
    matches: false,
    emailLabel: emailInfo.domainLabel,
    companyLabel: companyInfo.domainLabel,
    reason: "mismatch",
  };
}
