export function getEnvConfig() {
  const toInt = (val: string | undefined, fallback: number) => {
    const parsed = Number.parseInt(val ?? "", 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
  };

  return {
    llmProvider: (process.env.LLM_PROVIDER ?? "gemini").toLowerCase(),
    llmApiKey: process.env.LLM_API_KEY ?? process.env.GEMINI_API_KEY ?? "",
    llmModel: process.env.LLM_MODEL ?? "gemini-3.8-flash",
    llmConcurrency: toInt(process.env.LLM_CONCURRENCY, 3),
    companyBatchSize: toInt(process.env.COMPANY_BATCH_SIZE, 50),
    titleBatchSize: toInt(process.env.TITLE_BATCH_SIZE, 100),
    tickLeaseSeconds: toInt(process.env.TICK_LEASE_SECONDS, 120),
  };
}
