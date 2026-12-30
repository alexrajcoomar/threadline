# Running Threadline

## Start it

You need Node.js 20.19 or newer. Nothing else has to be installed, and no account or key is needed.

```sh
npm ci
npm run dev
```

Open the address it prints, usually http://127.0.0.1:5173, and choose **Use sample workbook**, or **Open Excel file** and pick `data/sample-data.xlsx`. The app listens on this computer only.

| Command | What it does |
| --- | --- |
| `npm test` | The automatic tests. They call no AI. |
| `npm run build` | A type check and a production build in `dist/`. The AI calls run in the local server, so use `npm run dev` to try the whole app. |
| `THREADLINE_AI_PROVIDER=none npm run dev` | The app as it is with no AI at all. |

## Live AI

Without a setting, Threadline uses the first of Grok Build, Gemini and Claude Code that is ready. To choose one, or to use an xAI key, run `cp .env.example .env` and edit `.env`. Restart after any change.

| Route | In `.env` | Notes |
| --- | --- | --- |
| Grok Build | Nothing, or `THREADLINE_AI_PROVIDER=grok` | Needs the `grok` command, signed in. This is the route behind every number in the README. |
| Google Gemini | `GEMINI_API_KEY=` and your key | A free key from https://aistudio.google.com/apikey. Tested against a stand-in, not with a real key. |
| Claude Code | Nothing, or `THREADLINE_AI_PROVIDER=claude` | Needs the `claude` command, signed in. Tested with a stand-in. |
| xAI key | `XAI_API_KEY=` and your key, and `THREADLINE_AI_PROVIDER=xai` | A paid key from https://console.x.ai. Every draft and audit is billed to that account, so it is never used unless it is chosen. Tested against a stand-in, not with a real key. |
| None | `THREADLINE_AI_PROVIDER=none` | The saved letters, the rules and the approvals still work. |

Other settings, with their defaults, are in `.env.example`. A key stays in the local server. It is sent to that one service in a request header, and never goes to the browser, to a command-line tool or to a log.

### xAI, step by step

1. Make a key at https://console.x.ai and check that the account has credit.
2. In the app folder, run `cp .env.example .env` if there is no `.env` yet.
3. Paste the key after `XAI_API_KEY=` and take the `#` off `THREADLINE_AI_PROVIDER=xai`.
4. Start the app again. The Letters tab names xAI and the model once a letter is being written.

It drafts with `grok-4.5` and audits with `grok-4.6`, set in `server/settings.ts`. `THREADLINE_XAI_MODEL` uses another model for both. Requests ask xAI not to store the message or the answer.

## When something goes wrong

| What the app says | What to do |
| --- | --- |
| AI offline | Open **Connection details** on the Letters tab. It says what each route is missing. |
| xAI: no XAI_API_KEY in .env. | Paste the key into `.env`, save, restart. |
| xAI did not accept the key in .env. | Look for a missing character, or make a new key. Its team also needs permission to use the model. Restart. |
| xAI says this account has no credit left. | Add credit at console.x.ai, then press **Try again**. |
| xAI says its usage limit is reached. | Wait, then press **Try again**. A wait of up to a minute that xAI asks for is kept automatically, once. |
| xAI does not offer (model) to this key. | Put a model the account has after `THREADLINE_XAI_MODEL=` and restart. |
| (Route) did not answer within 120 seconds, so the call was stopped. | Try again. `THREADLINE_AI_TIMEOUT_MS` allows more time. |
| Could not reach (route). Check the internet connection. | Check the connection, or a firewall that blocks the service. |
| (Route) sent back something that is not a usable letter. | Try again. |
| Import stopped, with a list | The workbook has problems. Each line names the sheet, the row or cell, and the repair. Fix them in Excel and open the file again. |
| Port 5173 is in use | Vite picks the next free port and prints it. |

xAI's documents do not say how an account without credit is reported, so that message depends on the words in xAI's reply.

## The numbers in the README

These use live AI, one call at a time, on the plan or key that is set up.

```sh
npm run evaluate                               # the AI audit on 30 test emails and 3 replies, 33 calls
npm run evaluate -- --rules                    # the rule check only, no AI
npm run save-drafts                            # one real letter for each of the 14 people
npm run save-tones -- "Sofia Marchetti"        # the same person's letter in the other tone
npm run save-tones                             # the other tone for everyone due a first or second reminder
npm run compare-models                         # how the Grok models compare
```

`save-drafts` and `save-tones` refuse a test stand-in. A letter in the other tone is offered in **Friendly beside firm** only if it passed both checks.
