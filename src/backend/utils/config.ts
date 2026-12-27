import crypto from 'node:crypto';

let cachedTokenHashSecret: string | null = null;
let cachedSessionSecret: string | null = null;

function getTokenHashSecret(): string {
  if (process.env['TOKEN_HASH_SECRET']) return process.env['TOKEN_HASH_SECRET'];
  if (!cachedTokenHashSecret) {
    cachedTokenHashSecret = crypto.randomBytes(32).toString('hex');
  }
  return cachedTokenHashSecret;
}

export function getSessionSecret(): string {
  if (process.env['SESSION_SECRET']) return process.env['SESSION_SECRET'];
  if (!cachedSessionSecret) {
    cachedSessionSecret = crypto.randomBytes(32).toString('hex');
  }
  return cachedSessionSecret;
}

export function getConfig() {
  const deliveryFeeInr = Number(process.env['DELIVERY_FEE_INR'] ?? '35');
  const gstRate = Number(process.env['GST_RATE'] ?? '0.05');
  const simulatorStepSeconds =
    process.env['EVAL_FAST_SIMULATOR'] === 'true'
      ? 1
      : Math.max(1, Number(process.env['SIMULATOR_STEP_SECONDS'] ?? '15'));
  const highValueThresholdInr = Number(process.env['HIGH_VALUE_THRESHOLD_INR'] ?? '2000');
  const confirmationTtlSeconds = Math.max(30, Number(process.env['CONFIRMATION_TTL_SECONDS'] ?? '300'));
  const port = Number(process.env['PORT'] ?? '3000');
  const rawAppBaseUrl = process.env['APP_BASE_URL']?.trim();
  const appBaseUrl =
    (rawAppBaseUrl && !/your-cloud-run-url/i.test(rawAppBaseUrl) ? rawAppBaseUrl : undefined) ??
    process.env['APP_URL'] ??
    `http://localhost:${port}`;
  const rawMcpPublicUrl = process.env['MCP_PUBLIC_URL']?.trim();
  const mcpPublicUrl =
    rawMcpPublicUrl && !/your-cloud-run-url/i.test(rawMcpPublicUrl)
      ? rawMcpPublicUrl
      : `${appBaseUrl.replace(/\/$/, '')}/mcp`;
  const envGeminiModel = process.env['GEMINI_MODEL']?.trim();
  // `gemini-3.8-flash` is capped at 20 req/day on Free Tier and causes 30s+ 429 stalls;
  // fall back to `gemini-3.5-flash-lite` unless another supported model is configured.
  const geminiModel =
    envGeminiModel && envGeminiModel !== 'gemini-3.8-flash'
      ? envGeminiModel
      : 'gemini-3.5-flash-lite';

  return {
    deliveryFeePaise: Math.round((Number.isFinite(deliveryFeeInr) ? deliveryFeeInr : 35) * 100),
    gstRate: Number.isFinite(gstRate) ? gstRate : 0.05,
    simulatorStepSeconds,
    highValueThresholdPaise: Math.round(
      (Number.isFinite(highValueThresholdInr) ? highValueThresholdInr : 2000) * 100,
    ),
    confirmationTtlSeconds,
    port,
    appBaseUrl,
    mcpPublicUrl,
    geminiModel,
    tokenHashSecret: getTokenHashSecret(),
  };
}

export function formatInr(paise: number): string {
  const rupees = paise / 100;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: Number.isInteger(rupees) ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(rupees);
}

export function paiseToRupees(paise: number): number {
  return Math.round(paise) / 100;
}

export function rupeesToPaise(rupees: number): number {
  return Math.round(rupees * 100);
}
