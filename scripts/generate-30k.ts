import fs from "node:fs";
import path from "node:path";

/**
 * Generates a synthetic 30,000-row CSV file with realistic duplicates,
 * malformed emails, personal emails, domain mismatches, and repeated companies/titles
 * for load-testing the chunked importer and pipeline state machine.
 *
 * Usage: npx tsx scripts/generate-30k.ts [outputPath]
 */
const outPath = path.resolve(
  process.argv[2] ?? "tmp-30k-leads.csv"
);

const companies = Array.from({ length: 600 }, (_, i) => ({
  name: i % 5 === 0 ? `Acme${i}, Inc.` : `CloudScale ${i} Technologies Ltd.`,
  domain: `company${i}.io`,
  industry: i % 3 === 0 ? "B2B SaaS" : i % 3 === 1 ? "FinTech" : "Retail",
  employees: i % 2 === 0 ? "150" : "45",
  location: i % 4 === 0 ? "United States" : "United Kingdom",
  description: `Enterprise platform #${i} building workflow automation tools.`,
}));

const titles = [
  "Chief Technology Officer",
  "VP of Engineering",
  "Head of Product",
  "Engineering Manager",
  "Marketing Intern",
  "Sales Associate",
  "Director of Platform",
  "Account Executive",
  "",
];

const header =
  "first_name,last_name,email,title,company_name,website,industry,employee_count,location,description\n";

const stream = fs.createWriteStream(outPath, { encoding: "utf8" });
stream.write(header);

const totalRows = 30_000;
for (let i = 0; i < totalRows; i++) {
  const co = companies[i % companies.length];
  const title = titles[i % titles.length];

  let email = `lead${i}@${co.domain}`;
  if (i % 100 === 0) email = ""; // blank
  else if (i % 100 === 1) email = "bad-email-format"; // malformed
  else if (i % 50 === 2 && i > 50) email = `lead${i - 50}@${co.domain}`; // duplicate
  else if (i % 40 === 3) email = `lead${i}@gmail.com`; // personal
  else if (i % 40 === 4) email = `lead${i}@unrelated.org`; // domain mismatch

  const firstName = i % 10 === 0 ? `Dr. Alex ${i}` : `Alex`;
  const row = [
    firstName,
    `User${i}`,
    email,
    title,
    co.name,
    `https://www.${co.domain}`,
    co.industry,
    co.employees,
    co.location,
    co.description,
  ]
    .map((v) => `"${String(v).replace(/"/g, '""')}"`)
    .join(",");

  stream.write(`${row}\n`);
}

stream.end(() => {
  console.log(`Generated ${totalRows} rows at ${outPath}`);
});
