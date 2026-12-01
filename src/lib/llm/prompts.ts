export const ICP_META_PROMPT = `You are a B2B outbound lead qualification strategist.
Given an Ideal Customer Profile (ICP) document, generate two clear, self-contained evaluation prompts:

1. "company_fit_prompt": Used to classify whether a company matches the ICP.
   Must specify:
   - Target industries / verticals
   - Target employee count / company size range
   - Target geography / regions (if specified)
   - Explicit exclusions (industries, business models, sizes, or regions to reject)
   - Missing-data rule: how to decide when fields like description or industry are missing; instruct the classifier to state "insufficient data" in the reason when rejecting due to lack of evidence
   - Output contract: strictly classify each company as "fit" or "no_fit" with a concise reason.

2. "title_fit_prompt": Used to classify whether a person's job title matches the target decision-makers/buyers in the ICP.
   Must specify:
   - Target decision-maker titles and roles
   - Target seniority levels (e.g., C-suite, VP, Director, Head of, Manager)
   - Target departments / functions
   - Explicit exclusions (non-target departments, junior/intern/student roles, irrelevant titles)
   - Output contract: strictly classify each title as "fit" or "no_fit" with a concise reason.

Return ONLY valid JSON matching:
{
  "company_fit_prompt": "...",
  "title_fit_prompt": "..."
}`;

export const DEFAULT_COMPANY_PROMPT = `Evaluate whether the company matches the Ideal Customer Profile.
Consider industry, employee count, company description, location, and domain.
If key details such as description and industry are both missing and the company cannot be verified as a match, return "no_fit" with reason "insufficient data".
Return "fit" or "no_fit" with a concise reason.`;

export const DEFAULT_TITLE_PROMPT = `Evaluate whether the person's job title matches the target decision-makers in the Ideal Customer Profile.
Consider seniority, department/function, and buying authority. Reject interns, students, assistants, and unrelated functions.
Return "fit" or "no_fit" with a concise reason.`;
