export type FallbackQueuePayload = {
  teamId: string;
  roundId: string;
  requestId: string;
  verified: boolean;
  eligible?: boolean;
  receivedAt?: string;
  reason: string;
  report: Record<string, string>;
  findings?: { targetId: string; symptom: string }[];
  files?: { html: string; css: string; js: string };
};

export const MAX_FALLBACK_QUEUE_BYTES = 1_000_000;
export const MAX_FALLBACK_QUEUE_RECORDS = 100;

export function parseFallbackQueue(text: string): FallbackQueuePayload[] {
  if (new TextEncoder().encode(text).byteLength > MAX_FALLBACK_QUEUE_BYTES) {
    throw new Error('Queue file must be no larger than 1 MB.');
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new Error('Queue file must contain valid JSON.');
  }
  if (!Array.isArray(value)) throw new Error('Queue file must be a JSON array.');
  if (value.length > MAX_FALLBACK_QUEUE_RECORDS) throw new Error('Queue file may contain at most 100 records.');
  return value.map((item, index) => {
    const record = item as Partial<FallbackQueuePayload> | null;
    const valid = record && typeof record === 'object' &&
      typeof record.teamId === 'string' && record.teamId.length > 0 &&
      typeof record.roundId === 'string' && /^r[1-4]$/.test(record.roundId) &&
      typeof record.requestId === 'string' && record.requestId.length > 0 &&
      typeof record.verified === 'boolean' &&
      (record.eligible === undefined || typeof record.eligible === 'boolean') &&
      (record.receivedAt === undefined || (typeof record.receivedAt === 'string' && Number.isFinite(Date.parse(record.receivedAt)))) &&
      typeof record.reason === 'string' && record.report !== null && typeof record.report === 'object' && !Array.isArray(record.report) &&
      Object.values(record.report).every(field => typeof field === 'string') &&
      (record.findings === undefined || Array.isArray(record.findings)) &&
      (record.files === undefined || (record.files !== null && typeof record.files === 'object' &&
        ['html', 'css', 'js'].every(file => typeof record.files?.[file as keyof typeof record.files] === 'string')));
    if (!valid) throw new Error(`Queue record ${index + 1} has invalid fallback data.`);
    return record as FallbackQueuePayload;
  });
}
