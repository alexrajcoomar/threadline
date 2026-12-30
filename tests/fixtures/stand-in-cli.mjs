#!/usr/bin/env node
/**
 * TEST STAND-IN. This is not an AI model. It imitates the command-line shape of Grok Build and
 * Claude Code so the tests can exercise slow, hung, signed-out and broken replies. The app labels
 * anything it returns as a test stand-in, and the evaluation refuses to run against it.
 */
import { appendFileSync, readFileSync, readdirSync } from 'node:fs'
import { spawn } from 'node:child_process'

const args = process.argv.slice(2)
const mode = process.env.STAND_IN_MODE || 'ok'
const flag = (name) => args[args.indexOf(name) + 1]
const out = (o) => process.stdout.write(JSON.stringify(o))

if (args[0] === 'models' || args[0] === 'auth') {
  if (mode === 'signed-out')
    process.stdout.write(args[0] === 'auth' ? '{"loggedIn": false}' : 'You are not authenticated.')
  else process.stdout.write('{"loggedIn": true, "email": "someone@example.test"}')
  process.exit(0)
}

const prompt = args.includes('--prompt-file')
  ? readFileSync(flag('--prompt-file'), 'utf8')
  : readFileSync(0, 'utf8')
const input = JSON.parse(prompt.slice(prompt.lastIndexOf('\n') + 1))
if (process.env.STAND_IN_LOG)
  appendFileSync(
    process.env.STAND_IN_LOG,
    JSON.stringify({
      at: Date.now(),
      pid: process.pid,
      args,
      input,
      cwdEmpty: readdirSync(process.cwd()).length === 0,
      keys: Object.keys(process.env).filter((k) => /_API_KEY$|AUTH_TOKEN$/.test(k)),
    }) + '\n',
  )

if (mode === 'no-model' && args.includes('--model')) {
  process.stderr.write(`Error: Couldn't set model: Invalid params: "unknown model id".`)
  process.exit(1)
}
if (mode === 'hang') {
  // A helper that would outlive its parent unless the whole process group is stopped.
  const helper = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {
    stdio: 'inherit',
  })
  if (process.env.STAND_IN_PIDS)
    appendFileSync(process.env.STAND_IN_PIDS, `${process.pid} ${helper.pid}\n`)
  setInterval(() => {}, 1000)
} else if (mode === 'late-signed-out') {
  process.stderr.write('Error: Not signed in as someone@example.test. Run grok login')
  process.exit(1)
} else if (mode === 'limit') {
  process.stdout.write('{"type":"error","message":"Usage limit reached for someone@example.test"}')
  process.exit(1)
} else if (mode === 'not-json') {
  process.stdout.write('Sure! Here is the email you wanted.')
} else {
  if (mode === 'slow') await new Promise((r) => setTimeout(r, 400))
  const drafting = flag('--json-schema').includes('subject')
  const correcting = flag('--json-schema').includes('changes')
  const answer = correcting
    ? {
        subject: input.previous.subject,
        changes: input.findings.map((f) => ({
          action: 'remove',
          index: f.index,
          text: '',
          ids: [],
          fields: [],
        })),
      }
    : drafting
      ? {
          subject: 'Stand-in draft',
          sentences: [
            { text: `Hi ${input.name.split(' ')[0]},`, ids: [input.items[0].id], fields: ['name'] },
            ...input.items.map((i) => ({
              text: `${i.title} was due on ${i.due}${i.stage === 'Escalate' ? ' and is holding up ' + i.blocking : ''}.`,
              ids: [i.id],
              fields: ['title', 'due'],
            })),
            {
              text: 'Could you please tell me what date to expect it?',
              ids: input.items.map((i) => i.id),
              fields: ['stage'],
            },
          ],
        }
      : { findings: [] }
  out({
    type: 'result',
    subtype: 'success',
    is_error: false,
    result: JSON.stringify(answer),
    ...(mode === 'text-only' ? {} : { structured_output: answer }),
    modelUsage: { 'stand-in': { outputTokens: 5 } },
  })
}
