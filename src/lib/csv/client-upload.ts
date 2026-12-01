"use client";

import Papa from "papaparse";

export interface CsvUploadProgress {
  rowsUploaded: number;
  errorCount: number;
  bytesRead: number;
  totalBytes: number;
}

/**
 * Streams a CSV file in ~1,000-row chunks using Papaparse and POSTs each chunk
 * to `/api/campaigns/:id/import` to avoid Vercel's 4.5 MB request body limit.
 */
export async function uploadCsvInChunks(
  campaignId: string,
  file: File,
  onProgress?: (progress: CsvUploadProgress) => void
): Promise<CsvUploadProgress> {
  const CHUNK_SIZE = 1000;

  let rowIndex = 0;
  let rowsUploaded = 0;
  let errorCount = 0;
  let pendingRows: { rowIndex: number; data: Record<string, unknown> }[] = [];
  let pendingErrors: {
    rowIndex: number | null;
    message: string;
    rawLine: string | null;
  }[] = [];

  async function flushChunk() {
    if (pendingRows.length === 0 && pendingErrors.length === 0) return;

    const payload = {
      csvFileName: file.name,
      rows: pendingRows,
      parseErrors: pendingErrors,
    };

    pendingRows = [];
    pendingErrors = [];

    const res = await fetch(`/api/campaigns/${campaignId}/import`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.error ?? `CSV chunk upload failed (${res.status})`);
    }

    const data = await res.json();
    rowsUploaded += data.receivedRows ?? payload.rows.length;
    errorCount += data.recordedErrors ?? payload.parseErrors.length;
  }

  return new Promise((resolve, reject) => {
    Papa.parse<Record<string, unknown>>(file, {
      header: true,
      skipEmptyLines: "greedy",
      chunkSize: 1024 * 512, // 512 KB stream chunks
      chunk: async (results, parser) => {
        parser.pause();
        try {
          if (results.errors && results.errors.length > 0) {
            for (const err of results.errors) {
              pendingErrors.push({
                rowIndex: typeof err.row === "number" ? err.row : null,
                message: err.message,
                rawLine: null,
              });
            }
          }

          for (const row of results.data) {
            pendingRows.push({ rowIndex, data: row });
            rowIndex++;

            if (pendingRows.length >= CHUNK_SIZE) {
              await flushChunk();
              onProgress?.({
                rowsUploaded,
                errorCount,
                bytesRead: results.meta.cursor ?? 0,
                totalBytes: file.size,
              });
            }
          }

          await flushChunk();
          onProgress?.({
            rowsUploaded,
            errorCount,
            bytesRead: results.meta.cursor ?? file.size,
            totalBytes: file.size,
          });
          parser.resume();
        } catch (err) {
          parser.abort();
          reject(err);
        }
      },
      complete: async () => {
        try {
          await flushChunk();
          const finalProgress = {
            rowsUploaded,
            errorCount,
            bytesRead: file.size,
            totalBytes: file.size,
          };
          onProgress?.(finalProgress);
          resolve(finalProgress);
        } catch (err) {
          reject(err);
        }
      },
      error: (err) => {
        reject(err);
      },
    });
  });
}
