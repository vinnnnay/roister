import fs from "node:fs";
import path from "node:path";
import { extractPdfText } from "../src/lib/pdf/extract";

const outDir = path.resolve("sample-data");
fs.mkdirSync(outDir, { recursive: true });

// 1. Sample Leads CSV (covers valid fits, title no-fits, company no-fits, blank/malformed/duplicate emails, personal email, domain mismatch, and name cleaning cases)
const csvRows = [
  ["first_name", "last_name", "email", "title", "company_name", "website", "industry", "employee_count", "location", "description"],
  ["Dr. Mary Ann", "Cooper", "mary@acme.io", "Chief Technology Officer", "Acme, Inc.", "https://www.acme.com", "B2B SaaS", "180", "United States", "Cloud developer workflow and API observability platform."],
  ["Jane Smith", "Lee", "jane@northstar.com", "VP of Engineering", "Northstar Systems Pte. Ltd.", "https://northstar.com", "Cloud Infrastructure", "320", "United States", "Enterprise Kubernetes automation and deployment tooling."],
  ["🚀 Alex", "Chen", "alex@mail.orbit.dev", "Head of Platform", "Orbit Software - Powered by AI", "https://www.orbit.dev/about", "Developer Tools", "95", "United Kingdom", "AI-assisted CI/CD pipelines for engineering teams."],
  ["Prof. Robert", "Taylor", "robert@tfww.com", "Engineering Manager", "TFWW, Inc (TForce Worldwide)", "https://tfww.com", "Logistics SaaS", "450", "Canada", "B2B freight management software platform."],
  ["Esther", "Howard", "esther@northstar.com", "Marketing Manager", "Northstar Systems Pte. Ltd.", "https://northstar.com", "Cloud Infrastructure", "320", "United States", "Enterprise Kubernetes automation and deployment tooling."],
  ["Cody", "Fisher", "cody@gmail.com", "VP of Engineering", "Vertex Cloud LLC", "https://vertexcloud.io", "B2B SaaS", "140", "United States", "Cloud cost optimization platform for SaaS teams."],
  ["Lee", "Martinez", "lee@otherco.com", "CTO", "Acme, Inc.", "https://acme.com", "B2B SaaS", "180", "United States", "Cloud developer workflow and API observability platform."],
  ["Pat", "Kim", "pat@brightside.co", "Chief Technology Officer", "Brightside Marketing Agency Ltd.", "https://brightside.co", "Marketing Agency", "18", "United States", "Full-service creative branding and social media agency."],
  ["Sam", "Patel", "", "Director of Engineering", "Acme, Inc.", "https://acme.com", "B2B SaaS", "180", "United States", "Cloud developer workflow and API observability platform."],
  ["Nora", "White", "not-an-email", "CTO", "Acme, Inc.", "https://acme.com", "B2B SaaS", "180", "United States", "Cloud developer workflow and API observability platform."],
  ["Dr. Mary Ann", "Cooper", "MARY@acme.io", "Chief Technology Officer", "Acme, Inc.", "https://acme.com", "B2B SaaS", "180", "United States", "Cloud developer workflow and API observability platform."],
  ["Chris", "Evans", "chris@vertexcloud.io", "", "Vertex Cloud LLC", "https://vertexcloud.io", "B2B SaaS", "140", "United States", "Cloud cost optimization platform for SaaS teams."],
  ["Priya", "Nair", "priya@pulsefin.io", "Director of Platform Engineering", "PulseFin Technologies Co., Ltd.", "https://www.pulsefin.io", "FinTech SaaS", "240", "Singapore", "B2B payments infrastructure and developer APIs."],
  ["Lucas", "Meyer", "lucas@pulsefin.io", "Software Engineering Intern", "PulseFin Technologies Co., Ltd.", "https://www.pulsefin.io", "FinTech SaaS", "240", "Singapore", "B2B payments infrastructure and developer APIs."],
  ["Hannah", "Brooks", "hannah@mysteryco.io", "CTO", "MysteryCo", "", "", "", "", ""],
];

const csvContent = csvRows
  .map((row) =>
    row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(",")
  )
  .join("\n");

const csvPath = path.join(outDir, "sample-leads.csv");
fs.writeFileSync(csvPath, csvContent + "\n", "utf8");

// 2. Build a clean, valid PDF 1.4 file with an accurate xref table
function escapePdfText(text: string): string {
  return text.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

function buildSimplePdf(lines: string[]): Buffer {
  const streamLines = [
    "BT",
    "/F1 11 Tf",
    "50 760 Td",
    "16 TL",
    ...lines.map((line, i) =>
      i === 0
        ? `(${escapePdfText(line)}) Tj`
        : `T* (${escapePdfText(line)}) Tj`
    ),
    "ET",
  ];
  const streamBody = streamLines.join("\n");

  const objects: string[] = [
    "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
    "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
    "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n",
    `4 0 obj\n<< /Length ${Buffer.byteLength(streamBody, "utf8")} >>\nstream\n${streamBody}\nendstream\nendobj\n`,
    "5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
  ];

  const header = "%PDF-1.4\n";
  const parts: string[] = [header];
  const offsets: number[] = [0];
  let currentOffset = Buffer.byteLength(header, "utf8");

  for (const obj of objects) {
    offsets.push(currentOffset);
    parts.push(obj);
    currentOffset += Buffer.byteLength(obj, "utf8");
  }

  const xrefOffset = currentOffset;
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    xref += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }

  const trailer = `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(parts.join("") + xref + trailer, "utf8");
}

const icpLines = [
  "IDEAL CUSTOMER PROFILE (ICP) - ROISTER B2B TECH",
  "",
  "1. Target Companies:",
  "- Industries: B2B SaaS, Cloud Infrastructure, Developer Tools, FinTech SaaS, Enterprise Software.",
  "- Company Size: 20 to 2,000 employees.",
  "- Geography: United States, Canada, United Kingdom, European Union, Singapore, Australia.",
  "- Characteristics: Product-led or engineering-driven software companies building APIs or cloud platforms.",
  "",
  "2. Company Exclusions:",
  "- Marketing/creative agencies, consultancies, local retail, hospitality, non-profits, solo freelancers.",
  "- Companies with missing description and missing industry should be marked no_fit (insufficient data).",
  "",
  "3. Target Decision-Maker Titles:",
  "- C-Suite & VP: CTO, Chief Technology Officer, VP of Engineering, VP Platform.",
  "- Directors & Heads: Head of Engineering, Head of Platform, Director of Engineering, Engineering Manager.",
  "",
  "4. Title Exclusions:",
  "- Marketing, Sales, HR, Legal, Finance, Administrative Assistants, Interns, Students, Consultants.",
];

const pdfPath = path.join(outDir, "sample-icp.pdf");
const pdfBuffer = buildSimplePdf(icpLines);
fs.writeFileSync(pdfPath, pdfBuffer);

async function verify() {
  const extracted = await extractPdfText(pdfBuffer);
  console.log("Created:", csvPath);
  console.log("Created:", pdfPath);
  console.log("Extracted PDF text length:", extracted.length);
  console.log("First 120 chars:", extracted.slice(0, 120));
}

verify();
