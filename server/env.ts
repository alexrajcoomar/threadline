/**
 * Environment for child processes. Command-line tools must use the plan the person is signed in
 * with, so every API key is removed before a child starts. A stray key would switch the tool to
 * metered billing without anyone noticing. Tokens, secrets and passwords go the same way.
 */
const NEVER_PASS = /(?:_KEY|_KEY_ID|_TOKEN|_SECRET|_PASSWORD)$|^CLAUDECODE$/i

export function childEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = {}
  for (const [key, value] of Object.entries(env)) if (!NEVER_PASS.test(key)) out[key] = value
  return out
}
