// Mollie website payments — per-site configuration (UAGPrep).
// No secrets, no Mollie profile/org IDs here. The API key comes only from
// the worker environment (env.MOLLIE_API_KEY); the key itself fixes the
// Mollie profile and test/live mode, so no profile id is ever needed.
// Prices are baked into config (not env) so a wrong env var cannot change
// what a buyer is charged.
//
// NOTE: Mollie test mode may only support EUR for testing purposes (the
// failure-amount table in Mollie's docs is EUR-only). UAGPrep charges USD.
// The worker takes currency from this config, so testing with a EUR amount
// in test mode needs no code change — only a config value.
export const CONFIG = {
  product: "uagprep",
  currency: "USD",
  // Launch price until launchEnd (inclusive), then the regular price.
  priceLaunch: "14.99",
  priceRegular: "19.99",
  launchEnd: "2027-03-23",
  // Voucher: $5 off the REGULAR price only — never off the launch price.
  voucherCode: "FLY5",
  voucherAmount: "5.00",
  mollieBase: "https://api.mollie.com/v2",
  description: "UAGPrep Lifetime — Part 107 Drone Test Prep",
} as const;
