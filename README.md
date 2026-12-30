# Threadline

A project manager keeps an Excel register of drawings, reports and sign-offs that other people owe. Threadline reads it and turns it into one checked letter per person.
Code decides the facts, AI writes the letter, and two checks hold every sentence against the register before the manager approves it. **Nothing is ever sent.**

[![Threadline skyline overview](docs/screenshots/01-skyline-overview.png)](https://youtu.be/aSgRKhiL49s)

**[Watch the 2:37 demo video](https://youtu.be/aSgRKhiL49s)**

*The sample workbook: 42 items, 24 of them overdue across 5 projects. Each building is a project, each window is an item, and **Who to contact** ranks the 14 people due a chase.*

[Quick start](#quick-start-1-minute-no-api-key-needed) · [Architecture](#architecture-at-a-glance) · [Visual walkthrough](#visual-walkthrough) · [Repository map](#repository-map) · [Live AI](#turning-on-live-ai) · [Evaluation](#how-well-it-works) · [Limitations](#what-doesnt-work-yet-and-what-is-made-up)

---

## Quick start (1 minute, no API key needed)

You need [Node.js](https://nodejs.org) 20.19 or newer. No account or key is needed. From the root of this repository, run:

```sh
npm ci
npm run dev
```

Open the address it prints, usually [http://127.0.0.1:5173](http://127.0.0.1:5173), and choose **Use sample workbook**. Then:

1. **See who is late.** 24 of 42 items are overdue on 5 projects. The overview says who to start with, and gives the reason beside each name, such as "25 days late, 3 reminders sent".
2. **Read a letter.** Press **Compare friendly and firm letters**, then **Review the firm one**. Point at a sentence, and a line runs to the register cell behind it.
3. **Try to fool it.** Press **Plant a sample mistake**. The check names the cell, N8, and takes **Approve** away.
4. **Finish one.** Remove the mistake, approve the letter and mark OI-007 received. The count goes from 24 to 23.

With live AI there is one more: under any letter, press **Friendlier**, **Firmer** or **Shorter**, or ask in your own words. Then ask it to say they promised Friday. It should refuse, and name the register cell.

The letters you see with no key are real ones, written by Grok on December 29 and 30 and labelled as saved. **On their first run over 30 test emails, the two checks together caught all 15 mistakes and passed 11 of 15 correct ones.** [How that was measured](#how-well-it-works), and [what doesn't work yet](#what-doesnt-work-yet-and-what-is-made-up).

`npm test` runs the 153 automatic tests, which call no AI. `npm run build` type-checks the code and builds the front end into `dist/`; use `npm run dev` to run the whole app, including the local server. [RUN.md](RUN.md) has every AI route, every error message and the commands behind the numbers. A window of 1280 by 720 or more shows the app best.

## Architecture at a glance

Threadline is a React and TypeScript interface with a local Node server, both started by `npm run dev`. The server listens on this computer only, and API keys stay in the server process.

```mermaid
%%{init: {"flowchart": {"nodeSpacing": 18, "rankSpacing": 22, "padding": 8, "wrappingWidth": 220}}}%%
flowchart LR
    XLSX["Excel Workbook<br/>(.xlsx)"] --> Engine["Deterministic<br/>Engine<br/>engine.ts + city.ts<br/>Overdue math,<br/>grouping, skyline"]
    Engine --> Draft["Live AI Drafting<br/>providers.ts<br/>Grok / Gemini /<br/>Claude / xAI"]
    Draft --> Verify["Two-Layer<br/>Verification<br/>checker.ts<br/>code rules +<br/>separate AI audit"]
    Verify -.->|"one correction"| Draft
    Verify --> Approval["Human Approval<br/>Manager decides<br/>Never auto-sends"]
    Approval --> Export["Exported .xlsx<br/>+ Approval Log"]

    classDef local fill:#eef0e6,stroke:#596348,color:#20231f
    classDef ai fill:#f6e3d8,stroke:#b83c19,color:#20231f
    classDef human fill:#20231f,stroke:#20231f,color:#ffffff
    class XLSX,Engine,Export local
    class Draft,Verify ai
    class Approval human
```

The city layout in `src/city.ts` is a separate view of the same analyzed items; it does not affect drafting. With no AI connected, saved letters go through the rule check again and retain the AI audit recorded when they were written.

## How it works

1. The manager opens the Excel register.
2. **Code decides the facts.** It works out what is overdue, each item's stage, who gets the letter and who is copied. The dates, the 7-day gap and the threshold come from the Settings sheet.
3. **AI writes the words.** It turns one person's rows into one letter that suits their history: friendly for a first reminder, firm for a second, direct for an escalation. A template cannot do this well, because one person can owe four items at three stages on three projects, with a note about a promise they already missed.
4. **Two checks read the letter.** A rule check in code compares every date, count, name, project and consequence with the rows. Then a separate AI audit reads for meaning, such as an invented conversation. If either finds a problem, the letter goes back once to be corrected. If it is still wrong, it is held for the manager.
5. **The manager decides.** Each sentence shows a tick or what is wrong with it, and a line to the register cell behind it. They approve, edit, skip or write it by hand. For a first or second reminder they can also have the AI write the other tone, read both side by side, and pick one. They can also ask the AI for a change in their own words. An approved letter can be copied into their mail program. Threadline never sends anything.

## Visual walkthrough

All screenshots below use fictional people, companies and projects.

### Compare friendly and firm letters

![Friendly and firm letters to Sofia Marchetti, both passing the rule check and AI audit](docs/screenshots/02-friendly-vs-firm.png)

The same facts written two ways for Sofia Marchetti: both are real letters saved from Grok, and both passed the rule check and the separate AI audit. The underlined sentence is the request, where the two tones part; the manager chooses which letter to review.

### Catch a planted mistake

![Planted mistake highlighted in red and linked to register cell N8, with Approve disabled](docs/screenshots/03-mistake-caught.png)

**Plant a sample mistake** inserts a claim that two reminders were sent, while register cell N8 records one. The rule check highlights the sentence, draws a line to the conflicting cell and locks **Approve** until the letter is corrected or the manager overrules the finding on the record.

### Adapt the skyline to different workbooks

![Four Threadline skylines generated from different Excel workbooks, ranging from two tiny projects to a building with 88 overdue items](docs/screenshots/04-skyline-scaling.png)

Each workbook in the supported layout regenerates the city, from two small projects to a building with 88 overdue items or a skyline of ten projects. Non-overdue items form the base of each building and overdue items stack above them as lit windows; buildings widen as the number of items grows. A project keeps the same roof style because it is derived from the project's name.

## Repository map

| Path | Contents |
| --- | --- |
| [`src/`](src/) | React interface and browser-side logic. Start with [`engine.ts`](src/engine.ts) (overdue items, stages and grouping by person), [`city.ts`](src/city.ts) (skyline layout), [`checker.ts`](src/checker.ts) (rule check) and [`workbook.ts`](src/workbook.ts) (Excel import and export). |
| [`server/`](server/) | Local API mounted by Vite. [`service.ts`](server/service.ts) coordinates drafting, checking and one correction; [`ai.ts`](server/ai.ts) holds the letter prompts; [`providers.ts`](server/providers.ts) connects to each AI provider; [`settings.ts`](server/settings.ts) sets models and time limits. |
| [`tests/`](tests/) | 153 automatic tests for the engine, checks, providers, replies, approvals and exports. They call no AI. |
| [`eval/`](eval/) | Evaluation and model-comparison scripts. [`eval/sealed/`](eval/sealed/) holds the sealed 30-email test set and its raw first score. |
| [`results/`](results/) | Recorded evaluation results (`latest.json`) and every answer from the Grok model comparison (`models.json`). |
| [`data/`](data/) | [`sample-data.xlsx`](data/sample-data.xlsx), the fictional sample workbook and template, plus dated saved letters in `saved-drafts.json` and `saved-tones.json`. |
| [`public/`](public/) | Static artwork, fonts and the fonts' licence files. |
| [`docs/screenshots/`](docs/screenshots/) | The screenshots in this README. |
| [`RUN.md`](RUN.md) | Setup, every AI route, offline mode, troubleshooting and the commands behind the reported numbers. |
| [`.env.example`](.env.example) | Environment variable template. Copy it to `.env` to configure live AI; `.env` is ignored by Git. |

## Problem

On every construction project, the team waits on other people for drawings, reports and sign-offs. Keeping track is slow, and things slip. The register knows what is late, but someone still has to work out who to write to, how firm to be, and what is true about each item.

## User

A project manager running several projects at once. They need to know what is overdue, chase each person once however many items that person owes, and stay in control of what goes out under their name.

## Demo steps

| # | Step in the brief | Where it is in the app |
| --- | --- | --- |
| 1 | The tool loading the Excel file | Start screen, **Open Excel file** |
| 2 | What's overdue, by project and by person | **Overview**: 24 overdue items on 5 projects. Each project is a building and each item is a window. **Who to contact** lists the 14 people due a chase today |
| 3 | The emails, with a friendly one next to a firm one | **Compare friendly and firm letters** on the overview. With live AI it writes one person both ways. With no AI it shows real saved letters in both tones to Sofia Marchetti, or to Daniel Cho |
| 4 | Approving an email, then marking an item received so it leaves the list | **Letters**, **Approve as Dana Kessler**, then **Mark OI-007 received**. The window goes dark and the count goes from 24 to 23 |
| D | Something tricky | One person with four items at three stages (Avery Stone), one with nobody to escalate to (Omar Haddad), and one with no email address, who gets a call note (Felix Arsenault) |

Extras: **Plant a sample mistake** puts a labelled wrong sentence into a letter so you can see it stopped. **Export** saves the updated workbook with an **Approval log** sheet: who approved what and when, both checks, and the cells behind each sentence. **Timeline** shows how late everything is and lets you try another reminder gap. **More** holds **Replies**, which turns a pasted reply into register changes you accept one by one, and **Evaluation**.

**Ask for a change** sits under every letter. The request decides tone, length and wording, never facts. The new version goes through both checks, and the letter on the page is only replaced if it passes. Until then, and if anything goes wrong, the old one stays. **Put the old letter back** undoes it, and the approval log names the request.

**Pasted replies** are read by AI, and code compares each suggestion with the words it came from. Where the AI leaves something open, a rule can offer the likely meaning, such as January 8, 2027 for “by January 8”. It also warns when a reply is signed by someone else or holds instructions. Nothing changes until the manager accepts it.

## Turning on live AI

Threadline looks for the first three in this order and uses the first one that is ready. The fourth is used only when you ask for it:

| Route | What to do |
| --- | --- |
| Grok Build | Have the `grok` command installed and signed in. |
| Google Gemini | Run `cp .env.example .env`, paste a free key from Google AI Studio after `GEMINI_API_KEY=`, and restart. Tested so far against a stand-in for Google's API, not with a real key. |
| Claude Code | Have the `claude` command installed and signed in. Tested so far with a stand-in, not with a signed-in plan. |
| xAI key | Paste a key after `XAI_API_KEY=` in `.env` and set `THREADLINE_AI_PROVIDER=xai`. Every call is billed to that account, so a key alone changes nothing. Tested so far against a stand-in for xAI's API, not with a real key. |

The models and time limits are set in one file, `server/settings.ts`. The Grok models there were picked by `npm run compare-models`, and `results/models.json` has every answer. If a plan does not offer them, Threadline uses that plan's default.

### With no AI

The app says "AI offline" and keeps working: the register, the rules, the saved letters, the rule check, approvals and the Excel export. **Open the saved example** on the Letters tab shows the real letter Grok wrote for that person, one for each of the 14. It is always labelled as saved, with its date, and the rule check runs on it again. A saved letter can be approved, because both checks read it when it was written. A letter you edit or write by hand is checked by the rules at once, and can be approved once the AI audit has read it too.

## How well it works

| Check | Mistakes caught | Correct emails passed |
| --- | --- | --- |
| **Both checks together, first run on 30 test emails** | **15 of 15** | **11 of 15** |
| Rules alone, first run | 11 of 15 | 13 of 15 |
| AI audit alone, first and only run | 14 of 15 | 13 of 15 |
| Rules, starting version | 9 of 15 | 0 of 15 |

An email is stopped if either check objects, so together they catch every mistake and also stop 4 correct emails. Those cost the manager a look, not a wrong letter. After fixes, the same emails score 15 of 15 and 14 of 15: today's rules, with the audit's answers from that same run, less one objection that code now drops because the audit got a weekday wrong. That is no longer a first run.

**Real letters.** In one run on December 29, Grok wrote to all 14 people due a chase, with nothing retried or left out. All 14 letters passed both checks, 13 of them on the first try. The other one went back because a sentence cited no row, not because a fact was wrong, and code now fills in that citation. A finished letter took 20 to 72 seconds, half of them within 42. grok-4.5 wrote them and grok-4.6 audited them.

Passing the checks is not approval. Three of the 14 still wait for a decision from the manager: two escalations have nobody on file to copy, and one item was due before it was requested.

**One clean pass:** Avery Stone owes four items at three stages on three projects. This is the whole letter, as Grok wrote it the first time:

> Hi Avery,
>
> I'm writing about four overdue items, and the response to Town engineering comments for the 2nd stormwater submission on Alder is the pressing one. It was due December 7, and you promised it for December 11, then December 18. I've sent two reminders, most recently on December 18. The site plan resubmission is waiting on it. I've copied Renee Okafor.
>
> Also on Alder, the revised grading plan on sheet C-201 was due December 15, and I last asked about it on December 17. The Birch servicing brief update was due December 22, and the Cedar fee proposal for detailed design was due December 24.
>
> Could you give me firm dates for the Town comments response and the grading plan, and a rough idea for the servicing brief and the fee proposal?

**One mistake caught:** test email HO-30 says "You've told us the lab results are in". The rules missed it. The AI audit stopped it: "The register notes say lab results are delayed, not that they are in." HO-24 is the other way round: it greets Daniel as Sofia, the audit missed it, and the rules caught it.

**One it got wrong:** HO-08 is a correct email that says "Birch is the one I'm worried about." The audit stopped it because the register records no worry.

## AI use and checks

- **AI job:** write the letter (`server/ai.ts`, `generate`), in the tone of the stage or the one the manager asks for, read it back against the rows (`audit`), change a letter when the manager asks (`revise`), and match a pasted reply to items (`server/replies.ts`). The prompts are in those files.
- **What the AI is sent:** one person's rows, with no email addresses and nobody else's items. A change also sends the letter and what you asked for. **Replies** also sends the reply you paste in, as it is.
- **Rule check** (`src/checker.ts`, `src/language.ts`): understands dates and durations the way people write them, such as "December 7", "the 15th" or "two weeks late", and points to the cell that settles each one.
- **AI audit:** a second call with different instructions that sees only the letter and the rows. It can use another model than the one that wrote it. When both use the same one they can share a blind spot, which is why the rules and the manager are there.
- **Approval:** a letter with an open finding cannot be approved. The manager can correct it, edit it, or overrule the finding, which goes on the record. No text can be approved before the AI audit has read it, whoever wrote it.
- **Limits on the tools:** command-line tools use the plan they are signed in with. Keys, tokens and passwords are removed from their environment first, they run in an empty folder with their own tools switched off, and only one call runs at a time. A call is stopped after 120 seconds (30 for Gemini).

A mistake the tool catches: Avery Stone has had 2 reminders about OI-001. If a letter says three, the sentence turns red, the reason reads "The register shows 2 reminders for OI-001. This says 3.", and a line runs to that cell.

## The evaluation

A separate AI agent wrote 30 emails for the sample workbook without seeing the checker: 15 correct, and 15 with one planted mistake each. They were sealed by checksum before the rules were finished, then scored once. A mistake counts as caught only if the sentence that holds it is flagged.

The rules were then fixed for what that score showed. They now catch 12 of 15 and pass 15 of 15 on the same emails, which is why the table above keeps their first score. The AI audit ran on the 30 emails once. Its instructions were finished before that run, though after the emails had been opened to score the rules, and they have not changed since. The combined row puts those two first runs together.

One of the audit's two wrong objections said that December 18, 2026 is a Thursday. It is a Friday. Weekdays are arithmetic, so code now drops an objection that gets one wrong. The table keeps the score from before that fix.

The three mistakes the rules still miss are a remark that blames the reader, a promise moved from one item to another, and a note turned into its opposite. Those need a reader, which is the AI audit's job.

The **Evaluation** page opens with the two results that matter, "Caught 15 of 15 planted mistakes" and "Wrongly stopped 4 of 15 good emails". **See each email** below them shows every one, hits and misses. The sealed file and the raw first score are in `eval/sealed/`, and `npm test` confirms that they match. To run it again:

```sh
npm run evaluate             # the AI audit on all 30 emails, and 3 pasted replies, 33 calls
npm run evaluate -- --rules  # the rule check only, no AI
npm run save-drafts          # one real letter for each of the 14 people, about 35 calls
npm run save-tones           # each first and second reminder again in the other tone, about 20 calls
npm run compare-models       # how the Grok models compare at writing and at reading, about 38 calls
```

## What doesn't work yet, and what is made up

- The rule check reads English only and knows the claims people usually make in a reminder. An unusual sentence can get past it, or be stopped when it is fine.
- Both checks can object to a sentence that is fine. The manager can overrule a finding, and the approval log records that they did.
- Changes on request and the newer reply rules came last. They pass the automatic tests with a stand-in for the AI. With live Grok, three requests and four pasted replies were each tried once on December 30, and all went as they should. That is a try, not a score. A change adds one paragraph to the audit's instructions, so the scores above do not cover it.
- Live letters are slow: a finished one, with its audit, took 20 to 72 seconds. They run one after another in the background, so the manager can review finished ones meanwhile.
- The saved letters cover each person once, in the tone their history calls for, and two people in the other tone as well. Both tones for anyone else need live AI.
- It is laid out for a window of 1280 by 720 or more. Smaller screens work, with more scrolling.
- Letters about a single item read much alike, and the prompt's three example letters, from a made-up company, set their pattern. The AI earns its place with people like Avery, Omar Haddad, Colette Baird and Bianca Rossi, who owe several items that need one letter.
- Approvals and decisions last until the page is closed or reloaded, and the browser asks before that happens. **Export** keeps the register changes and the approval log, not the letters.
- Approving does not send anything. The manager opens or copies the letter into their own mail program and sends it.
- It reads one Excel layout: the Register, Contacts and Settings sheets of the sample workbook. **Using your own register** on the start screen lists the columns and offers the sample as a template.
- The people, companies and projects are fictional, and the 30 test emails were written by AI. No AI result is mocked: a letter marked as AI came from a live call, and a saved example shows its date and model.

## Putting it to work in a company

What works today:

- **Excel in, Excel out.** Copy your items into the sample's three sheets and open the file. **Using your own register** on the start screen lists every column. **Export** saves an updated copy with an **Approval log** sheet, and your own file is never changed.
- **The AI provider is one setting.** Grok, Gemini, Claude Code or an xAI key, chosen in `.env`. The rules, the checks and the pages stay the same.
- **It runs on one computer.** The register stays there, apart from the one person's rows that the AI is sent. Nothing is sent to anyone else.

What it does not have yet: sign-in, a shared server, or a link to a mail program.

### What comes next

None of this is built.

- A Power Automate or Copilot flow could turn Outlook replies into suggested register updates, and the manager would approve each one, as they do now with a pasted reply.
- A company would connect its own business AI account, such as Azure OpenAI, once on the server, so managers never handle a key.

## Licences

The app uses React, Vite, tsx, Prettier and ExcelJS (MIT) and TypeScript (Apache-2.0). The type is Source Serif 4, Manrope and IBM Plex Mono, all under the SIL Open Font License.
