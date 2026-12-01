import { z } from "zod";

export const generatedPromptsSchema = z.object({
  company_fit_prompt: z.string().min(20),
  title_fit_prompt: z.string().min(20),
});

export type GeneratedPrompts = z.infer<typeof generatedPromptsSchema>;

export const fitDecisionSchema = z.object({
  id: z.string().min(1),
  fit: z.enum(["fit", "no_fit"]),
  reason: z.string().min(1),
});

export const fitBatchResponseSchema = z.array(fitDecisionSchema);

export type FitDecision = z.infer<typeof fitDecisionSchema>;
