import { deriveCompanyDomain } from "@/lib/clean/domain";
import { normalizeEmail } from "@/lib/clean/email";
import { normalizeCompanyKey } from "@/lib/clean/names";

export interface MappedLeadRow {
  rowIndex: number;
  raw: Record<string, unknown>;
  email: string | null;
  emailNormalized: string | null;
  firstName: string | null;
  lastName: string | null;
  title: string | null;
  companyName: string | null;
  companyDomain: string | null;
  companyKey: string;
  industry: string | null;
  employeeCount: string | null;
  location: string | null;
  description: string | null;
}

type CanonicalField =
  | "email"
  | "firstName"
  | "lastName"
  | "fullName"
  | "title"
  | "companyName"
  | "companyDomain"
  | "companyWebsite"
  | "industry"
  | "employeeCount"
  | "location"
  | "description";

const HEADER_ALIASES: Record<CanonicalField, string[]> = {
  email: [
    "email",
    "email address",
    "email_address",
    "work email",
    "work_email",
    "business email",
    "business_email",
    "contact email",
    "contact_email",
    "e-mail",
    "e mail",
    "lead email",
  ],
  firstName: [
    "first name",
    "first_name",
    "firstname",
    "fname",
    "given name",
    "given_name",
    "contact first name",
  ],
  lastName: [
    "last name",
    "last_name",
    "lastname",
    "lname",
    "surname",
    "family name",
    "family_name",
  ],
  fullName: [
    "full name",
    "full_name",
    "name",
    "contact name",
    "contact_name",
    "lead name",
  ],
  title: [
    "title",
    "job title",
    "job_title",
    "jobtitle",
    "role",
    "position",
    "designation",
    "person title",
  ],
  companyName: [
    "company",
    "company name",
    "company_name",
    "organization",
    "organisation",
    "organization name",
    "organization_name",
    "account name",
    "account_name",
    "employer",
  ],
  companyDomain: [
    "domain",
    "company domain",
    "company_domain",
    "website domain",
    "corporate domain",
    "email domain",
  ],
  companyWebsite: [
    "website",
    "company website",
    "company_website",
    "website url",
    "website_url",
    "company url",
    "company_url",
    "url",
    "web",
  ],
  industry: [
    "industry",
    "company industry",
    "company_industry",
    "sector",
    "vertical",
  ],
  employeeCount: [
    "employee count",
    "employee_count",
    "employees",
    "# employees",
    "num employees",
    "estimated num employees",
    "company size",
    "company_size",
    "headcount",
    "employees range",
    "size",
  ],
  location: [
    "location",
    "company location",
    "company_location",
    "country",
    "headquarters",
    "hq",
    "city",
    "state",
    "region",
    "geography",
  ],
  description: [
    "description",
    "company description",
    "company_description",
    "about",
    "summary",
    "company summary",
    "short description",
    "bio",
    "keywords",
  ],
};

function normalizeHeader(header: string): string {
  return header
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ");
}

const ALIAS_LOOKUP = new Map<string, CanonicalField>();
for (const [field, aliases] of Object.entries(HEADER_ALIASES) as [
  CanonicalField,
  string[],
][]) {
  for (const alias of aliases) {
    ALIAS_LOOKUP.set(normalizeHeader(alias), field);
  }
}

export function buildColumnMapping(
  headers: string[]
): Partial<Record<CanonicalField, string>> {
  const mapping: Partial<Record<CanonicalField, string>> = {};
  for (const rawHeader of headers) {
    const canonical = ALIAS_LOOKUP.get(normalizeHeader(rawHeader));
    if (canonical && !mapping[canonical]) {
      mapping[canonical] = rawHeader;
    }
  }
  return mapping;
}

function readString(
  row: Record<string, unknown>,
  key: string | undefined
): string | null {
  if (!key) return null;
  const val = row[key];
  if (val === null || val === undefined) return null;
  const str = String(val).trim();
  return str.length > 0 ? str : null;
}

export function mapCsvRow(
  row: Record<string, unknown>,
  rowIndex: number,
  precomputedMapping?: Partial<Record<CanonicalField, string>>
): MappedLeadRow {
  const mapping = precomputedMapping ?? buildColumnMapping(Object.keys(row));

  const email = readString(row, mapping.email);
  const emailNormalized = email ? normalizeEmail(email) : null;

  let firstName = readString(row, mapping.firstName);
  const lastName = readString(row, mapping.lastName);
  if (!firstName) {
    const fullName = readString(row, mapping.fullName);
    if (fullName) {
      firstName = fullName.split(/\s+/)[0] ?? null;
    }
  }

  const title = readString(row, mapping.title);
  const companyName = readString(row, mapping.companyName);
  const rawDomain = readString(row, mapping.companyDomain);
  const rawWebsite = readString(row, mapping.companyWebsite);
  const companyDomain = deriveCompanyDomain(rawDomain, rawWebsite);

  const nameKey = normalizeCompanyKey(companyName);
  const companyKey = companyDomain
    ? `dom:${companyDomain}`
    : nameKey
      ? `name:${nameKey}`
      : `__unknown__:${rowIndex}`;

  return {
    rowIndex,
    raw: row,
    email,
    emailNormalized,
    firstName,
    lastName,
    title,
    companyName,
    companyDomain,
    companyKey,
    industry: readString(row, mapping.industry),
    employeeCount: readString(row, mapping.employeeCount),
    location: readString(row, mapping.location),
    description: readString(row, mapping.description),
  };
}
