import "server-only";

function required(name: string): string {
  const value = process.env[name];
  if (!value || value.trim() === "") {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value.trim();
}

function optional(name: string): string | null {
  const value = process.env[name]?.trim();
  return value ? value : null;
}

/** Read lazily so `next build` works without secrets present. Server only. */
export const env = {
  get supabaseUrl() {
    return required("SUPABASE_URL").replace(/\/+$/, "");
  },
  get supabaseServiceRoleKey() {
    return required("SUPABASE_SERVICE_ROLE_KEY");
  },

  // ---- ABA PayWay ----
  get paywayMerchantId() {
    return required("PAYWAY_MERCHANT_ID");
  },
  /** PayWay "Public Key": the secret used to sign (HMAC-SHA512) every request. */
  get paywayApiKey() {
    return required("PAYWAY_API_KEY");
  },
  /**
   * PayWay host. In production it must be set, and it may not be the sandbox
   * (sandbox payments are not real money) unless PAYWAY_ALLOW_SANDBOX=true,
   * e.g. for a test deployment.
   */
  get paywayBaseUrl() {
    const production = process.env.NODE_ENV === "production";
    const url = (production ? required("PAYWAY_BASE_URL") : (optional("PAYWAY_BASE_URL") ?? "https://checkout-sandbox.payway.com.kh")).replace(/\/+$/, "");
    if (production && /sandbox/i.test(url) && optional("PAYWAY_ALLOW_SANDBOX") !== "true") {
      throw new Error("PAYWAY_BASE_URL points at the PayWay sandbox in production. Set the production host, or PAYWAY_ALLOW_SANDBOX=true for a test deployment.");
    }
    if (!url.startsWith("https://")) throw new Error("PAYWAY_BASE_URL must start with https://");
    return url;
  },
  get paywayQrTemplate() {
    return optional("PAYWAY_QR_TEMPLATE") ?? "template3_color";
  },
  /** How long a generated QR can be paid (minutes, at least 3). */
  /**
   * Local testing without paying: PAYMENT_TEST_MODE=true shows a "Simulate
   * payment" button on the QR screen. Always off in a production build.
   */
  get paymentTestMode() {
    return process.env.NODE_ENV !== "production" && optional("PAYMENT_TEST_MODE") === "true";
  },
  /**
   * Local testing of Payment closed days: PAYMENT_TEST_TODAY=2026-12-02 makes
   * the closed-day check treat that date as "today". Ignored in production.
   */
  get paymentTestToday() {
    if (process.env.NODE_ENV === "production") return null;
    const d = optional("PAYMENT_TEST_TODAY");
    return d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : null;
  },
  get paywayQrLifetimeMinutes() {
    const n = Number(optional("PAYWAY_QR_LIFETIME_MINUTES"));
    return Number.isFinite(n) && n >= 3 ? Math.round(n) : 15;
  },
  /** Secret part of the callback URL, so random visitors cannot trigger it (it is re-checked with PayWay anyway). */
  get paywayCallbackToken() {
    return optional("PAYWAY_CALLBACK_TOKEN");
  },
  /** Public https URL of this app; PayWay can only call back to a public address. */
  get appUrl() {
    return optional("APP_URL")?.replace(/\/+$/, "") ?? null;
  },
};
