import { describe, expect, it } from "vitest";
import { checkEmailDomainMatch, deriveCompanyDomain } from "@/lib/clean/domain";
import {
  getEmailDomain,
  isBlankEmail,
  isPersonalEmail,
  isValidEmail,
  normalizeEmail,
} from "@/lib/clean/email";
import { cleanCompanyName, cleanFirstName } from "@/lib/clean/names";

describe("email validation and normalization", () => {
  it("detects blank emails and sentinel strings", () => {
    expect(isBlankEmail(null)).toBe(true);
    expect(isBlankEmail(undefined)).toBe(true);
    expect(isBlankEmail("")).toBe(true);
    expect(isBlankEmail("   ")).toBe(true);
    expect(isBlankEmail("N/A")).toBe(true);
    expect(isBlankEmail("null")).toBe(true);
    expect(isBlankEmail("none")).toBe(true);
    expect(isBlankEmail("-")).toBe(true);
    expect(isBlankEmail("jane@acme.com")).toBe(false);
  });

  it("normalizes casing and whitespace", () => {
    expect(normalizeEmail("  Jane.Doe@Acme.IO  ")).toBe("jane.doe@acme.io");
  });

  it("validates pragmatic email format", () => {
    expect(isValidEmail("jane@acme.com")).toBe(true);
    expect(isValidEmail("first.last+tag@sub.acme.co.uk")).toBe(true);

    expect(isValidEmail("")).toBe(false);
    expect(isValidEmail("not-an-email")).toBe(false);
    expect(isValidEmail("two@@acme.com")).toBe(false);
    expect(isValidEmail("bad space@acme.com")).toBe(false);
    expect(isValidEmail("@acme.com")).toBe(false);
    expect(isValidEmail("jane@localhost")).toBe(false);
    expect(isValidEmail(".jane@acme.com")).toBe(false);
    expect(isValidEmail("jane..doe@acme.com")).toBe(false);
    expect(isValidEmail("jane@.acme.com")).toBe(false);
    expect(isValidEmail("jane@acme.123")).toBe(false);
  });
});

describe("personal email detection", () => {
  it("flags common personal providers", () => {
    expect(isPersonalEmail("jane@gmail.com", "acme.com")).toBe(true);
    expect(isPersonalEmail("bob@yahoo.com", "acme.com")).toBe(true);
    expect(isPersonalEmail("alice@proton.me", "acme.com")).toBe(true);
    expect(isPersonalEmail("sam@outlook.com", null)).toBe(true);
    expect(isPersonalEmail("pat@acme.com", "acme.com")).toBe(false);
  });

  it("allows personal email domain when company domain matches that provider", () => {
    expect(isPersonalEmail("jane@gmail.com", "gmail.com")).toBe(false);
    expect(isPersonalEmail("jane@gmail.com", "https://www.gmail.com/about")).toBe(
      false
    );
  });
});

describe("domain matching", () => {
  it("matches same domain label across different TLDs", () => {
    expect(checkEmailDomainMatch("pat@acme.io", "acme.com").matches).toBe(true);
    expect(checkEmailDomainMatch("john@acme.com", "acme.com").matches).toBe(true);
    expect(checkEmailDomainMatch("alex@acme.co.uk", "acme.com").matches).toBe(
      true
    );
  });

  it("matches subdomains and strips www/schemes/paths", () => {
    expect(
      checkEmailDomainMatch("ops@mail.acme.com", "https://www.acme.com/pricing")
        .matches
    ).toBe(true);
  });

  it("drops mismatched company domains", () => {
    const res = checkEmailDomainMatch("lee@otherco.com", "acme.com");
    expect(res.matches).toBe(false);
    expect(res.reason).toBe("mismatch");
  });

  it("keeps leads when no company domain is available", () => {
    const res = checkEmailDomainMatch("pat@acme.io", null);
    expect(res.matches).toBe(true);
    expect(res.reason).toBe("no_company_domain");
  });

  it("derives company domain with website fallback", () => {
    expect(deriveCompanyDomain(null, "https://www.northstar.io/team")).toBe(
      "northstar.io"
    );
    expect(deriveCompanyDomain("acme.com", "https://other.com")).toBe(
      "acme.com"
    );
  });

  it("extracts email domain cleanly", () => {
    expect(getEmailDomain("  USER@Sub.Example.COM ")).toBe("sub.example.com");
  });
});

describe("first name cleaning", () => {
  it("strips prefixes and reduces multi-word remainder to first word", () => {
    expect(cleanFirstName("Dr. Mary Ann")).toBe("Mary");
    expect(cleanFirstName("Prof. John Paul")).toBe("John");
    expect(cleanFirstName("Professor Sarah")).toBe("Sarah");
    expect(cleanFirstName("Mrs. Claire Marie")).toBe("Claire");
    expect(cleanFirstName("Sir Elton John")).toBe("Elton");
    expect(cleanFirstName("mr. alex")).toBe("alex");
  });

  it("strips emojis/symbols and keeps first word if multi-word", () => {
    expect(cleanFirstName("🚀 Jane Doe")).toBe("Jane");
    expect(cleanFirstName("✨ Alice")).toBe("Alice");
  });

  it("leaves plain multi-word names intact when no prefix or symbol was removed", () => {
    expect(cleanFirstName("Jane Smith")).toBe("Jane Smith");
    expect(cleanFirstName("Mary Ann")).toBe("Mary Ann");
    expect(cleanFirstName("Jean-Luc")).toBe("Jean-Luc");
  });
});

describe("company name cleaning", () => {
  it("strips corporate suffixes with optional commas and periods", () => {
    expect(cleanCompanyName("Example Ltd.")).toBe("Example");
    expect(cleanCompanyName("Acme, Inc.")).toBe("Acme");
    expect(cleanCompanyName("Northstar Systems Pte. Ltd.")).toBe(
      "Northstar Systems"
    );
    expect(cleanCompanyName("Widgets Co., Ltd.")).toBe("Widgets");
    expect(cleanCompanyName("Vertex Cloud, LLC")).toBe("Vertex Cloud");
    expect(cleanCompanyName("Beacon Partners LLP")).toBe("Beacon Partners");
  });

  it("strips trailing headlines and taglines", () => {
    expect(
      cleanCompanyName("Forceget Supply Chain Logistics - Powered by AI")
    ).toBe("Forceget Supply Chain Logistics");
    expect(cleanCompanyName("Orbit Software | Developer Tools")).toBe(
      "Orbit Software"
    );
    expect(cleanCompanyName("Acme Corp. – Cloud Platform")).toBe("Acme");
    // Preserves hyphenated names without spaced separator
    expect(cleanCompanyName("Coca-Cola")).toBe("Coca-Cola");
  });

  it("prefers parenthetical when main part is a short abbreviation plus suffix", () => {
    expect(cleanCompanyName("TFWW, Inc (TForce Worldwide)")).toBe(
      "TForce Worldwide"
    );
    expect(cleanCompanyName("ABC Corp. (Acme Business Corporation)")).toBe(
      "Acme Business"
    );
  });
});
