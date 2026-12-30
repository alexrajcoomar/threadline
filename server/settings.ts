/**
 * The one place to choose models and time limits. An empty model means "whatever the signed-in
 * plan uses". Each value can also be set for one computer in .env (see .env.example).
 */
export const SETTINGS = {
  // Picked by "npm run compare-models": see results/models.json. If the signed-in plan does not have
  // one of them, its default model is used instead.
  grok: { draft: 'grok-4.5', audit: 'grok-4.6', effort: 'low', seconds: 120 },
  claude: { draft: '', audit: '', seconds: 120 },
  // The same two models over xAI's paid API, for a key instead of a signed-in plan.
  xai: { draft: 'grok-4.5', audit: 'grok-4.6', effort: 'low', seconds: 120 },
  // Flash-Lite models have the most generous free allowance. The second is used if the first is
  // missing from the account or out of quota for the day.
  gemini: { models: ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'], seconds: 30 },
}
