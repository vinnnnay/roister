import { describe, expect, it } from "vitest";
import { buildColumnMapping, mapCsvRow } from "@/lib/csv/header-map";

describe("CSV header mapping and row normalization", () => {
  it("maps case-insensitive and aliased headers", () => {
    const headers = [
      "Work Email",
      "First_Name",
      "Last Name",
      "Job Title",
      "Organization Name",
      "Company Website",
      "Company Industry",
      "# Employees",
      "HQ",
      "Short Description",
    ];

    const mapping = buildColumnMapping(headers);
    expect(mapping.email).toBe("Work Email");
    expect(mapping.firstName).toBe("First_Name");
    expect(mapping.lastName).toBe("Last Name");
    expect(mapping.title).toBe("Job Title");
    expect(mapping.companyName).toBe("Organization Name");
    expect(mapping.companyWebsite).toBe("Company Website");
    expect(mapping.industry).toBe("Company Industry");
    expect(mapping.employeeCount).toBe("# Employees");
    expect(mapping.location).toBe("HQ");
    expect(mapping.description).toBe("Short Description");
  });

  it("maps a row, derives companyDomain & companyKey, and preserves raw row", () => {
    const rawRow = {
      "Work Email": "  Pat@Acme.IO ",
      "First_Name": "Dr. Pat Lee",
      "Job Title": "VP Engineering",
      Company: "Acme, Inc.",
      Website: "https://www.acme.com/about",
    };

    const mapped = mapCsvRow(rawRow, 7);
    expect(mapped.rowIndex).toBe(7);
    expect(mapped.email).toBe("Pat@Acme.IO");
    expect(mapped.emailNormalized).toBe("pat@acme.io");
    expect(mapped.companyDomain).toBe("acme.com");
    expect(mapped.companyKey).toBe("dom:acme.com");
    expect(mapped.raw).toEqual(rawRow);
  });

  it("falls back to normalized company name key when domain is absent", () => {
    const a = mapCsvRow({ Email: "a@x.com", Company: "Northstar Systems Ltd." }, 0);
    const b = mapCsvRow({ Email: "b@x.com", Company: "Northstar Systems" }, 1);
    expect(a.companyKey).toBe("name:northstar systems");
    expect(b.companyKey).toBe("name:northstar systems");
  });
});
