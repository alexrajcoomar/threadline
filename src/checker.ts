import type { Chase, Draft, Finding, Result } from './types'
import {
  DAY_NAMES,
  NUMBER,
  findDates,
  findDurations,
  fits,
  keywords,
  mentionAt,
  sameDate,
  toNumber,
  weekdayOf,
  type DateMention,
} from './language.ts'
import { dayNumber, formatLong } from './dates.ts'

/**
 * Rule check: exact comparisons between a draft and the register rows it should rest on.
 * It settles dates, counts, names, coverage, deadlines and recorded consequences. Meaning that
 * needs a reader, such as an implied promise in unusual words, is left to the separate AI audit.
 */

const has = (text: string, value: string) =>
  value.length > 0 && text.toLowerCase().includes(value.toLowerCase())
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`
const FIELDS = new Set(
  'id project title type name org party sender requested due late reminders last since stage priority blocking notes promise status received'.split(
    ' ',
  ),
)

const asksForDate =
  /\b(?:when|what (?:date|day)|which (?:date|day)|(?:a|the|your|each|firm|delivery|new|revised|confirmed|expected|realistic) (?:\w+ )?(?:date|day|timing|timeline|schedule|timeframe|eta)|dates? (?:for|by|on|when)|(?:delivery|arrival|completion|issue) dates?|how soon|how long|eta|timing|timeline|schedule for)\b/i
const isAsking =
  /\?|\b(?:please|could you|can you|would you|let (?:me|us) know|confirm|advise|tell (?:me|us)|i(?:'d| would) (?:appreciate|like)|i need|give (?:me|us)|send (?:me|us))\b/i

const deadline = new RegExp(
  [
    `\\b(?:by|before|no later than|not later than|until)\\s+(?:the\\s+)?(?:end of\\b|close of\\b|eod\\b|cob\\b|noon\\b|midnight\\b|(?:this|next|coming)\\s+\\w+|tomorrow\\b|today\\b|tonight\\b|(?:first|last)\\s+(?:\\w+\\s+){0,2}(?:day|week|morning)|(?:mon|tues|wednes|thurs|fri|satur|sun)day\\b|new year|christmas|the holidays?|year[- ]end|month[- ]end|january|february)`,
    `\\bat the latest\\b`,
    `\\bwithin (?:the next )?${NUMBER} (?:business |working )?(?:hours?|days?|weeks?)\\b`,
    `\\bin the next (?:${NUMBER}|few|couple of) (?:business |working )?(?:hours?|days?|weeks?)\\b`,
    `\\b(?:send|deliver|provide|submit|issue|get|need|have|receive|see)\\b[^.?!]{0,60}\\b(?:tomorrow|tonight|today|this (?:week|morning|afternoon))\\b`,
    `\\bfirst thing\\b`,
  ].join('|'),
  'i',
)
const pressure =
  /\b(?:urgent(?:ly)?|immediate(?:ly)?|asap|right away|straight ?away|without (?:further )?delay|final (?:warning|notice)|last chance|need (?:this|it) now)\b/i
const blame =
  /\b(?:unacceptable|inexcusable|disappoint(?:ed|ing)|frustrat(?:ed|ing)|fed up|failed (?:us|to)|your (?:fault|failure|delay)|careless|negligen(?:t|ce)|unprofessional|excuses?|ignor(?:ed|ing) (?:my|our|us|me)|you (?:keep|must|have to|had better)|or else|penalt(?:y|ies)|legal action|breach|consequences|withhold|if (?:we|i|you) (?:don['’]t|do not|can['’]t|cannot|haven['’]t|have not)\b[^.?!]{0,60}(?:['’]ll| will) have to|(?:find|look (?:at|for)|turn to|bring in) (?:another|a different|someone else))\b/i

const holding =
  /\b(?:hold(?:ing|s)? (?:up|back)|held (?:up|back)|on hold|blocking|blocks|blocked|delaying|delay(?:s|ed)? (?:to |of |by )?(?:the|our)|stall(?:s|ing|ed)|suspended|prevent(?:s|ing)?|stops? us|stopping|(?:can ?not|can't|unable to|won't be able to) (?:proceed|move|start|continue|go ahead|go forward|begin|submit|close|finish|complete|file|issue)|at risk|jeopardi[sz]\w*|(?:impact|affect)(?:s|ing|ed)? (?:on )?(?:the|our|your|this)|falling behind|waiting (?:on|for) (?:it|this|them|these|your)|is waiting|depend(?:s|ing) on (?:it|this|them)|hinges on)\b/i
const needFor =
  /\b(?:need(?:s|ed)? (?:it |this |them |these )?(?:for|to)|required for|so (?:that )?(?:we|i) can|before (?:we|i) can|in order to|without (?:it|this|that|them|these|your|the))\b/i
// Outcomes a follow-up may only name if the register records them for that item.
const stakes =
  /\b(?:permits?|licen[cs]es?|lenders?|loans?|financing|funding|funds|investors?|mortgages?|draws?|drawdowns?|banks?|payments?|invoices?|fees?|review|approvals?|inspections?|occupancy|award|tender|closing|registration|hearing|construction|excavation|foundation|crews?|contractors?|opening|move-in|schedule|deadline|budget)\b/gi

const contactClaim =
  /\b(?:(?:my|our|the) (?:earlier|previous|last|prior|first|recent|latest) (?:note|email|message|reminder|request|follow[- ]?up)|(?:my|our) (?:\w+ )?reminders?|as (?:i |we )?(?:mentioned|noted|wrote|said) (?:earlier|before|previously|last|(?:in|on) (?:my|our|the) (?:\w+ )?(?:email|note|message|letter|call))|(?:already|previously) (?:asked|written|wrote|reminded|chased|followed up)|(?:asked|written|wrote|reminded|chased|emailed)(?: to)?(?: you)?(?: \w+){0,4} (?:before|already|previously)|(?:asking|writing|following up|chasing|checking in) again|once again|(?:second|third|another) (?:reminder|note|message)|circling back|(?:sent|gave) you (?:a|\w+) reminders?|(?:reminded|chased|nudged|pinged) you|(?:i|we)(?:['’]ve| have)? (?:\w+ )?(?:raised|flagged|mentioned|brought) (?:\w+ ){0,6}(?:before|already|previously)|follow(?:ing)?[- ]up on my)\b/i
const noContact =
  /\b(?:no (?:\w+ )?reminders?|(?:first|initial) (?:reminder|note|nudge|message|email|follow[- ]?up|time)|this is (?:my|our|the|a) (?:first|initial) request|(?:have not|haven't|not yet|never) (?:\w+ ){0,2}(?:reminded|chased|followed up|written|asked|contacted|raised|mentioned)|for the first time|(?:neither|none)(?: of (?:which|these|those|them))? (?:\w+(?:'ve)? ){0,3}(?:reminded|chased|raised|mentioned))\b/i
const meetingClaim =
  /\b(?:(?:our|the|that|your|last week's|yesterday's) (?:\w+ ){0,2}(?:call|meeting|conversation|chat|discussion)|(?:when|since) we (?:last )?(?:spoke|met|talked)|as (?:we )?(?:discussed|agreed)|(?:spoke|met|talked) (?:with|to) you|on the phone (?:with|last|yesterday)|(?:told|promised|said|asked|assured)(?: (?:me|us|you))? (?:on|over) the phone|left (?:you )?a (?:voicemail|voice message)|thank(?:s| you) for agreeing)\b/i
const promiseClaim =
  /(?<!\b(?:do|did|if|once|when|have|could|can) )\b(?:you(?:'d| had| have|'ve)? (?:(?!an?\b|the\b|any\b)\w+ )?(?:promised|assured|committed|agreed|undertook|guaranteed|confirmed)|you(?:r| had an?) (?:promise|commitment|assurance|undertaking)|(?:promised|committed|agreed) (?:for|by|to|on|date))\b/i
const NOT_ASKED = `(?<!\\b(?:could|can|would|will|may|might|should|if|when|once|until|unless|do|did|have|please|soon as|grateful for)\\s+)`
const theySaid = new RegExp(
  `${NOT_ASKED}\\byou(?:'d| had| have|'ve)? (?:\\w+ )?(?:said|told|mentioned|let (?:me|us) know|noted|explained|indicated|flagged)\\b|\\bthank(?:s| you) for (?:letting (?:me|us) know|telling|flagging|the update|getting back|coming back|replying|responding|your (?:\\w+ )?(?:reply|response|answer|note|message|email))\\b`,
  'i',
)

/** A numbered part of a title, such as "levels 2 to 6". */
const NUMBERED =
  /\b(levels?|floors?|phases?|blocks?|units?|sheets?|parts?|sections?)\s+(\d+)(?:\s*(?:to|through|-)\s*(\d+))?/gi

type Role = 'due' | 'requested' | 'last' | 'promise' | 'any'
const roles: [Role, RegExp][] = [
  [
    'promise',
    /\b(?:promis\w*|committed|assured|(?:was|were) (?:then |to )?(?:to )?(?:arrive|come|be ready|follow|land)|you(?:'d| had| have|'ve)? (?:\w+ )?(?:said|told|gave|given|aimed|expected|offered|set|quoted)|new date|revised date|moved to|pushed to|slipped to)\b/gi,
  ],
  [
    'requested',
    /\b(?:request(?:ed|ing)?|asked (?:you )?(?:for|on)|ask(?:ed)? (?:went|you|on|back)|first (?:asked|wrote)|original(?:ly)? (?:ask|asked))\b/gi,
  ],
  [
    'last',
    /\b(?:remind(?:er|ers|ed)?|follow(?:ed)?[- ]?up|chased?|nudged?|pinged|wrote|written|once|twice|my (?:last |latest |earlier |previous )?(?:note|email|message)|got in touch|reached out|checked in|asked (?:you )?(?:about|again)|last (?:asked|raised|mentioned|emailed))\b/gi,
  ],
  [
    'due',
    /\b(?:due|deadline|overdue|late|past|owed|expected|should have (?:arrived|reached|come|been)|(?:was|were) (?:meant|supposed|scheduled)|(?:had|have|was|were) (?:it |them |these )?(?:down|pencilled|booked|planned|set) for|target)\b/gi,
  ],
]

/** The nearest word before a date decides what the date is being used for. */
function roleOf(text: string, from: number, m: DateMention, until: number): Role | null {
  const nearest = (part: string, last: boolean) => {
    const hits = roles.flatMap(([role, pattern]) =>
      [...part.matchAll(pattern)].map((h) => ({ role, at: h.index, end: h.index + h[0].length })),
    )
    // "You had expected" is about a promise, even though "expected" alone is about a due date.
    const whole = hits.filter(
      (h) => !hits.some((o) => o.at <= h.at && o.end >= h.end && o.end - o.at > h.end - h.at),
    )
    whole.sort((a, b) => a.at - b.at)
    return (last ? whole.at(-1) : whole[0])?.role ?? null
  }
  return nearest(text.slice(from, m.start), true) ?? nearest(text.slice(m.end, until), false)
}

/** "The draw" is enough for "Lender draw", but "the building permit" is not "Foundation permit". */
const namesImpact = (text: string, blocking: string) => {
  const head = keywords(blocking).at(-1) ?? ''
  return (
    mentionAt(text, blocking, 0.6) >= 0 ||
    (head.length > 2 &&
      new RegExp(`\\b(?:the|that|this|our|your|its|same)\\s+${escape(head)}`, 'i').test(text))
  )
}
const noteDates = (item: Result) => findDates(item.notes)
const LABEL = {
  due: 'due date',
  requested: 'request date',
  last: 'last reminder',
  promise: 'recorded promise',
} as const

/** Deterministic checks; semantic claims also need a separate independent audit. */
export function check(group: Chase, draft: Draft): Finding[] {
  const findings: Finding[] = []
  const add = (index: number, words: string, reason: string, item?: Result, field?: string) => {
    const w = words.trim()
    if (!findings.some((f) => f.index === index && (f.reason === reason || (w && f.words === w))))
      findings.push({
        index,
        words: w,
        reason,
        ...(item && field ? { cell: { id: item.id, field } } : {}),
      })
  }
  const required = group.items.filter((item) =>
    ['Reminder 1', 'Reminder 2', 'Escalate'].includes(item.stage),
  )
  const today = group.items[0]?.settings.today ?? ''
  const nameOf = (item: Result) => (required.length > 1 ? item.id : 'this item')
  if (!draft.subject.trim()) add(-1, 'Subject', 'Add a subject or call note title.')
  if (!draft.sentences.length) add(-1, 'Body', 'Add a message before review.')

  // A sheet number from the title, such as "C-201", names the item as well as its words do.
  const sheet = (item: Result) => /\b[A-Z]{1,3}-\d{2,4}\b/.exec(item.title)?.[0]
  const covers = (s: { text: string; ids: string[] }, item: Result) =>
    has(s.text, item.id) ||
    (s.ids.includes(item.id) &&
      (mentionAt(s.text, item.title) >= 0 || (!!sheet(item) && has(s.text, sheet(item)!))))
  for (const item of required)
    if (!draft.sentences.some((s) => covers(s, item)))
      add(
        -1,
        item.title,
        `The draft never mentions “${item.title}”, which is overdue too.`,
        item,
        'title',
      )

  const texts = [
    { text: draft.subject, ids: [] as string[], fields: [] as string[] },
    ...draft.sentences,
  ]
  for (const [position, sentence] of texts.entries()) {
    const index = position - 1
    const text = sentence.text || ''
    if (index >= 0) {
      if (!text.trim()) {
        add(index, '', 'Write or remove this sentence.')
        continue
      }
      if (!sentence.ids.length || !sentence.fields.length)
        add(index, text, 'This sentence does not say which register row it rests on.')
      for (const f of sentence.fields)
        if (!FIELDS.has(f)) add(index, '', `“${f}” is not a register column.`)
    }

    // Which rows this sentence rests on.
    const find = (id: string) => group.items.find((i) => i.id.toLowerCase() === id.toLowerCase())
    const cited = sentence.ids.map(find).filter((i): i is Result => !!i)
    for (const id of sentence.ids) {
      const item = find(id)
      if (!item) add(index, id, `${id} is not part of this follow-up.`)
      else if (!required.includes(item))
        add(index, id, `${id} is not due a follow-up today, so leave it out.`, item, 'stage')
    }
    for (const [id] of text.matchAll(/\b[A-Z]{1,8}-\d{3,}\b/g))
      if (!find(id) && !group.items.some((i) => has(i.title, id)))
        add(index, id, `${id} is not part of this follow-up.`)
    for (const outside of [
      ...(group.excluded ?? []),
      ...group.items.filter((i) => !required.includes(i)),
    ])
      if (
        outside.title.length > 7 &&
        has(text, outside.title) &&
        !required.some((i) => has(i.title, outside.title))
      )
        add(index, outside.title, 'This item is not due a follow-up with this person today.')
    for (const item of required)
      if (
        index >= 0 &&
        cited.length &&
        !cited.includes(item) &&
        (has(text, item.title) || has(text, item.id))
      )
        add(
          index,
          has(text, item.title) ? item.title : item.id,
          'This item is named here, but its row is not linked to the sentence.',
        )

    const named = required
      .map((item) => ({
        item,
        at: has(text, item.id) ? text.indexOf(item.id) : mentionAt(text, item.title),
      }))
      .filter((n) => n.at >= 0 && (index < 0 || cited.includes(n.item)))
      .sort((a, b) => a.at - b.at)
    const related = cited.length
      ? cited.filter((i) => required.includes(i))
      : named.length
        ? named.map((n) => n.item)
        : required
    if (!related.length) continue
    /** The item a position in the sentence belongs to: the last one named before it. */
    const itemAt = (at: number): Result[] => {
      const before = named.filter((n) => n.at <= at)
      if (before.length) return [before.at(-1)!.item]
      return named.length ? [named[0].item] : related
    }

    // Register wording is a name, not a claim. Blank it out so its words and numbers are not read.
    const blankOut = (source: string, values: string[]) =>
      values
        .filter(Boolean)
        .reduce(
          (t, v) => t.replace(new RegExp(escape(v), 'gi'), (hit) => ' '.repeat(hit.length)),
          source,
        )
    const claims = blankOut(
      text,
      group.items.flatMap((i) => [i.title, i.id]),
    )

    // People, organisations and projects.
    const people = [group.name, group.sender, group.ccName, ...group.senders]
    for (const person of group.known?.people ?? [])
      if (has(claims, person) && !people.some((p) => p && has(p, person)))
        add(index, person, `${person} has no part in this follow-up.`)
    const greeting =
      /^\s*(?:hi|hello|dear|hey|good\s+(?:morning|afternoon|evening))\s+(?:(?:mr|ms|mrs|mx|dr)\.?\s+)?([A-Z][A-Za-z'’-]+(?:\s+[A-Z][A-Za-z'’-]+)?)/i.exec(
        text,
      )
    if (index >= 0 && greeting) {
      const greeted = greeting[1].toLowerCase().split(/\s+/)
      const own = group.name.toLowerCase().split(/[^a-z'’-]+/)
      const general = ['there', 'all', 'everyone', 'team', 'folks', 'colleagues', 'both']
      if (/^[A-Z]/.test(greeting[1]) && !own.includes(greeted[0]) && !general.includes(greeted[0]))
        add(index, greeting[1], `This follow-up is for ${group.name}, not ${greeting[1]}.`)
    }
    const speaker =
      /\b(?:this is|it's|my name is)\s+([A-Z][a-z'’-]+(?:\s+[A-Z][a-z'’-]+)?)|(?:^|[,.:;]\s*)([A-Z][a-z'’-]+(?:\s+[A-Z][a-z'’-]+)?),?\s+(?:here|calling|speaking)\b/.exec(
        claims,
      )
    const says = speaker?.[1] ?? speaker?.[2]
    if (
      says &&
      group.sender &&
      !has(group.sender, says) &&
      (group.known?.people ?? []).some((p) => has(p, says))
    )
      add(index, says, `This message is from ${group.sender}, not ${says}.`)
    if (
      /\b(?:cop(?:y|ied|ying)|cc(?:'d|ed|'ing|ing)?)\b/i.test(claims) &&
      !/\bcop(?:y|ies) of\b/i.test(claims)
    ) {
      const stranger =
        /\b(?:cop(?:ied|ying)|cc(?:'d|ed|'ing|ing)?)(?: in)? (?:[A-Z][a-z'’-]+ [A-Z][a-z'’-]+,? and (?=[A-Z][a-z'’-]+ [A-Z][a-z'’-]+(?:\s*[.,;!]|\s*$| (?:on|here|in|too|so)\b)))?([A-Z][a-z'’-]+ [A-Z][a-z'’-]+)|([A-Z][a-z'’-]+ [A-Z][a-z'’-]+) (?:is|has been) (?:copied|cc)/.exec(
          claims,
        )
      const named = [
        ...(group.known?.people ?? []).filter((p) => has(claims, p) && p !== group.name),
        stranger?.[1] ?? stranger?.[2] ?? '',
      ].find((p) => p && !(group.ccName && has(group.ccName, p)))
      if (!group.ccName && !group.cc) add(index, text, 'No one is copied on this message.')
      else if (named && group.ccName)
        add(index, named, `The person copied is ${group.ccName}, not ${named}.`)
    }
    for (const org of group.known?.orgs ?? [])
      if (has(claims, org) && org !== group.org && !has(group.org, org))
        add(index, org, `${group.name} is with ${group.org}, not ${org}.`, related[0], 'org')
    for (const project of group.known?.projects ?? []) {
      const short = project.replace(/^project\s+/i, '')
      const at = claims.search(new RegExp(`\\b${escape(short)}\\b`))
      if (at < 0) continue
      // "The brief for Project Birch" is about that brief. Elsewhere any row in the sentence will do.
      const besideTitle = /\s{8,},?\s*(?:for|on|at|in|\()\s*(?:project\s+)?$/i.test(
        claims.slice(0, at),
      )
      const wrong = index < 0 ? required : besideTitle ? itemAt(at) : related
      if (!wrong.some((i) => i.project === project))
        add(
          index,
          short,
          `${wrong.length === 1 ? 'This item' : 'None of these items'} is on ${project}. The register says ${[...new Set(wrong.map((i) => i.project))].join(' and ')}.`,
          wrong[0],
          'project',
        )
    }

    // Our own labels mean nothing to the reader.
    const label = /\b(?:reminder (?:1|2|one|two)|(?:at|in) (?:the )?stage\b)/i.exec(claims)
    if (index >= 0 && label)
      add(index, label[0], 'This is an internal stage name. Say it in ordinary words.')

    // "Levels 2 to 8" when the register says "levels 2 to 6".
    for (const item of related)
      for (const [part, word, a, b = ''] of item.title.matchAll(NUMBERED)) {
        const said = [...text.matchAll(NUMBERED)].find(
          (m) => m[1].toLowerCase() === word.toLowerCase(),
        )
        if (said && (said[2] !== a || (said[3] ?? '') !== b))
          add(index, said[0], `The register says “${part}”.`, item, 'title')
      }

    // Deadlines, pressure and blame.
    const dates = findDates(claims)
    const pushed = deadline.exec(claims)
    // "I had not written before today" and "it got buried before the holidays" look back. They
    // set no deadline, as long as the clause asks for nothing.
    const lead = pushed
      ? claims
          .slice(0, pushed.index)
          .split(/[.;?!]/)
          .at(-1)!
      : ''
    const looksBack =
      pushed &&
      /^(?:before|until)\b/i.test(pushed[0]) &&
      /\b(?:was|were|had|has|have|sent|wrote|got|went|left|\w+ed)\b/i.test(lead) &&
      !/\b(?:need|please|send|get|want|like|expect|hope|could|can|would|will|must|should|let|(?<!(?:was|were) )due|when|\w+['’]ll)\b/i.test(
        lead,
      )
    if (pushed && !looksBack) {
      const item = itemAt(pushed.index)[0]
      const reason = 'The register sets no new deadline, so the message cannot either.'
      add(index, pushed[0], reason, item, 'due')
    }
    const urgent = pressure.exec(claims)
    if (urgent) add(index, urgent[0], 'Leave out urgency. The register does not record any.')
    const blaming = blame.exec(claims)
    if (blaming)
      add(
        index,
        blaming[0],
        'This blames or threatens the reader. State the facts and ask for a date.',
      )
    if (group.stage !== 'Escalate' && /\bescalat/i.test(claims))
      add(
        index,
        /\b\w*escalat\w*/i.exec(claims)![0],
        `This follow-up is at ${group.stage}, not escalation.`,
        related[0],
        'stage',
      )

    // Dates: each one must be the date the sentence says it is, for the item it is about.
    let role: Role | null = null
    const inOrder =
      dates.length > 1 &&
      (/\brespective/i.test(text) ||
        (named.length === dates.length && named.at(-1)!.at < dates[0].start))
    for (const [n, m] of dates.entries()) {
      const from = n ? dates[n - 1].end : 0
      role = roleOf(claims, from, m, dates[n + 1]?.start ?? claims.length) ?? role
      const about = inOrder
        ? named[n]
          ? [named[n].item]
          : related
        : dates.length > named.length && named.length > 1 && named.length < related.length
          ? related
          : itemAt(m.start)
      const before = claims.slice(0, m.start)
      const asDeadline = /\b(?:by|before|no later than|not later than|until|latest)\s*$/i.test(
        before,
      )
      const valueFor = (i: Result, r: Exclude<Role, 'any'>): string[] =>
        r === 'promise' ? [i.promise ?? ''] : [i[r]]
      const isFor = (i: Result, r: Exclude<Role, 'any'>) =>
        valueFor(i, r).some((iso) => sameDate(m, iso)) ||
        (r === 'promise' &&
          noteDates(i).some((d) => d.day === m.day && (!m.month || d.month === m.month)))
      const kinds = ['due', 'requested', 'last', 'promise'] as const
      const matchedKind = (items: Result[]) =>
        items.flatMap((i) => kinds.filter((k) => isFor(i, k)).map((k) => ({ item: i, kind: k })))
      const here = matchedKind(about)
      const isToday = sameDate(m, today)
      if (!here.length && !(isToday && !asDeadline && role !== 'due')) {
        const elsewhere = matchedKind(related)[0]
        if (elsewhere)
          add(
            index,
            m.text,
            `${m.text} is the ${LABEL[elsewhere.kind]} for “${elsewhere.item.title}”. For “${about[0].title}”, the register shows ${formatLong(about[0].due)} as the due date.`,
            about[0],
            'due',
          )
        else if (asDeadline)
          add(index, m.text, 'The register sets no new deadline, so the message cannot either.')
        else {
          const kind = role && role !== 'any' && role !== 'promise' ? role : 'due'
          const shown = about[0][kind]
          add(
            index,
            m.text,
            shown
              ? `The register shows ${formatLong(shown)} as the ${LABEL[kind]}.`
              : `The register has no ${LABEL[kind]} for ${nameOf(about[0])}.`,
            about[0],
            kind,
          )
        }
        continue
      }
      if (role && role !== 'any' && here.length && !here.some((h) => h.kind === role)) {
        // "Expected" and "was to arrive" fit a due date as well as a promise.
        const loose = role === 'promise' && here.some((h) => h.kind === 'due')
        if (!loose) {
          const item = here[0].item
          const shown = role === 'promise' ? '' : item[role]
          add(
            index,
            m.text,
            shown
              ? `${m.text} is the ${LABEL[here[0].kind]}. The ${LABEL[role]} is ${formatLong(shown)}.`
              : `${m.text} is the ${LABEL[here[0].kind]}. The register has no ${LABEL[role]} for ${nameOf(item)}.`,
            item,
            role === 'promise' ? 'notes' : role,
          )
          continue
        }
      }
      const iso = here.length
        ? valueFor(here[0].item, here[0].kind).find((v) => sameDate(m, v)) ||
          (m.month && today
            ? `${today.slice(0, 4)}-${String(m.month).padStart(2, '0')}-${String(m.day).padStart(2, '0')}`
            : '')
        : today
      if (m.weekday !== undefined && iso && weekdayOf(iso) !== m.weekday)
        add(
          index,
          m.text,
          `${formatLong(iso)} is a ${DAY_NAMES[weekdayOf(iso)]}.`,
          here[0]?.item,
          here[0]?.kind,
        )
    }
    const undated = dates.reduce(
      (t, m) => t.slice(0, m.start) + ' '.repeat(m.end - m.start) + t.slice(m.end),
      claims,
    )

    // A month on its own: "we asked for this back in November".
    const month =
      /\b(?:in|since|early|late|mid|from|during|(?:week|days?|half|end|start|middle) of)[- ](january|february|march|april|may|june|july|august|september|october|november|december)\b/i.exec(
        undated,
      )
    if (month) {
      const monthsOf = (i: Result) =>
        [i.requested, i.due, i.last, i.promise ?? '', today]
          .filter(Boolean)
          .map((iso) => formatLong(iso).split(' ')[0].toLowerCase())
      if (!itemAt(month.index).some((i) => monthsOf(i).includes(month[1].toLowerCase())))
        add(
          index,
          month[0],
          `The register has no ${month[1]} date for ${nameOf(itemAt(month.index)[0])}.`,
          itemAt(month.index)[0],
          'requested',
        )
    }

    // "Last Monday" is the most recent one, or the one a week earlier.
    const lastDay = new RegExp(`\\blast (${DAY_NAMES.join('|')})\\b`, 'i').exec(undated)
    if (lastDay && today) {
      const wanted = DAY_NAMES.findIndex((d) => d.toLowerCase() === lastDay[1].toLowerCase())
      const back = (weekdayOf(today) - wanted + 7) % 7 || 7
      const about = itemAt(lastDay.index)
      const on = (i: Result) =>
        [i.requested, i.due, i.last].some((iso) => {
          const ago = (dayNumber(today) ?? 0) - (dayNumber(iso) ?? 0)
          return ago === back || ago === back + 7
        })
      if (!about.some(on)) {
        const field = about[0].last ? 'last' : 'due'
        add(
          index,
          lastDay[0],
          `The register shows ${formatLong(about[0][field])} as the ${LABEL[field]}, a ${DAY_NAMES[weekdayOf(about[0][field])]}.`,
          about[0],
          field,
        )
      }
    }

    // Durations: "just over three weeks late", "13 days ago".
    const span = (i: Result) => {
      const [a, b, t] = [dayNumber(i.requested), dayNumber(i.due), dayNumber(today)]
      return {
        asked: a !== null && t !== null ? t - a : null,
        gap: a !== null && b !== null ? b - a : null,
      }
    }
    const durations = findDurations(undated)
    for (const d of durations) {
      const near = undated.slice(Math.max(0, d.start - 45), d.end + 45)
      const after = undated.slice(d.end, d.end + 40)
      const about = itemAt(d.start)
      const late = /^\s*(?:late|overdue|past|behind|after (?:the|its|that) due)/i.test(after)
      const byReminder =
        /\b(?:since|from|after) (?:my|our|the) (?:\w+ )?(?:reminder|note|message|email)|reminder[^.]{0,30}$/i.test(
          undated.slice(Math.max(0, d.start - 40), d.start) + undated.slice(d.end, d.end + 30),
        )
      const apart = /^\s*(?:after|before|later|earlier|past|on from)\b/i.test(after)
      const between = (i: Result) => {
        const marks = [i.requested, i.due, i.last, i.promise ?? '', today]
          .map(dayNumber)
          .filter((v): v is number => v !== null)
        return marks.flatMap((a) => marks.map((b) => Math.abs(a - b)).filter((v) => v > 0))
      }
      const days = (i: Result) =>
        apart && !late
          ? between(i)
          : late
            ? [i.late]
            : byReminder
              ? [i.since]
              : [i.late, i.since, span(i).asked, span(i).gap]
      if (/\b(?:between reminders|interval|wait(?:ing)? (?:window|period))\b/i.test(near)) continue
      if (/\b(?:in|within) (?:the next )?$/i.test(undated.slice(0, d.start))) continue
      if (/^(?:a|one) day\b/i.test(d.text) && !late && !/\bago\b/i.test(after)) continue
      if (!about.some((i) => days(i).some((v) => fits(d, v)))) {
        const item = about[0]
        const useSince = byReminder && item.since !== null
        add(
          index,
          d.text,
          useSince
            ? `The last reminder went out ${plural(item.since!, 'day')} ago.`
            : `The register shows ${plural(item.late ?? 0, 'day')} late.`,
          item,
          useSince ? 'last' : 'due',
        )
      }
    }
    const rest = durations.reduce(
      (t, d) => t.slice(0, d.start) + ' '.repeat(d.end - d.start) + t.slice(d.end),
      undated,
    )

    // Reminder counts.
    const counted = new RegExp(
      `\\b(?:(both|neither) (?:of )?(?:my |our |the )?(?:\\w+ )?reminders|(${NUMBER}|a couple of|several|no) (?:\\w+ )?(?:reminders?|follow[- ]?ups|nudges|chasers)|(?:sent|written|wrote)(?: you)? (${NUMBER}|a couple of|several) (?:\\w+ )?(?:notes?|messages?|emails?)|(?:reminded|chased|contacted|asked|written|wrote|emailed|nudged|raised)(?:\\s+[\\w'’-]+){0,8}?\\s+(once(?=\\s*(?:[.,;!?]|$|already\\b|now\\b|before\\b|so\\b|and\\b))|twice|${NUMBER} times)|(${NUMBER}) times)\\b`,
      'gi',
    )
    let countSeen = false
    for (const c of rest.matchAll(counted)) {
      const word = (c[1] ?? c[2] ?? c[3] ?? c[4] ?? c[5]).toLowerCase().replace(/ times$/, '')
      const n = /couple/.test(word) ? 2 : word === 'several' ? 3 : toNumber(word)
      if (/^a$|^an$/.test(word)) continue
      countSeen = true
      const about = itemAt(c.index)
      const differs = (i: Result) => (word === 'several' ? i.reminders < 3 : i.reminders !== n)
      const wrong = about.find(differs)
      // "I reminded you twice" over several rows is fair if one row had two, unless it says all did.
      const ofAll = /\b(?:all|each|every|both|them|(?<!of )these|everything)\b/i.test(rest)
      if (wrong && (ofAll || about.every(differs)))
        add(
          index,
          c[0],
          `The register shows ${plural(wrong.reminders, 'reminder')} for ${nameOf(wrong)}. This says ${Number.isFinite(n) ? n : word}.`,
          wrong,
          'reminders',
        )
    }
    const nth =
      /\b(second|third|fourth|fifth|\d(?:nd|rd|th)) (?:reminder|follow[- ]?up|note|message|time)\b/i.exec(
        rest,
      )
    if (nth) {
      const n = toNumber(nth[1])
      const wrong = itemAt(nth.index).find((i) => i.reminders !== n && i.reminders + 1 !== n)
      if (wrong)
        add(
          index,
          nth[0],
          `The register shows ${plural(wrong.reminders, 'reminder')} so far for ${nameOf(wrong)}.`,
          wrong,
          'reminders',
        )
    }
    const denies = noContact.exec(rest)
    if (denies) {
      const wrong = itemAt(denies.index).find((i) => i.reminders > 0)
      if (wrong)
        add(
          index,
          denies[0],
          `The register shows ${plural(wrong.reminders, 'reminder')} already sent for ${nameOf(wrong)}.`,
          wrong,
          'reminders',
        )
    }
    const claimsContact = !denies && !countSeen && contactClaim.exec(rest)
    if (claimsContact) {
      const wrong = itemAt(claimsContact.index).find((i) => i.reminders === 0)
      if (
        wrong &&
        !named.some(
          (n) => n.item.reminders > 0 && n.at <= claimsContact.index + 60 && named.length > 1,
        )
      )
        add(
          index,
          claimsContact[0],
          `No reminder has been sent for ${nameOf(wrong)} yet.`,
          wrong,
          'reminders',
        )
    }

    // Conversations and promises need a note to stand on.
    const recorded = (pattern: RegExp) =>
      related.some((i) => pattern.test(i.notes) || (!!i.promise && /promis/.test(pattern.source)))
    const met = meetingClaim.exec(rest)
    if (
      met &&
      !/\b(?:this|on this|today's) call\b/i.test(met[0]) &&
      !related.some((i) => keywords(i.title).some((k) => /^(?:meet|call)/.test(k))) &&
      !recorded(/meet/i.test(met[0]) ? /\b(?:met|meeting)\b/i : /\b(?:call|spoke|discuss|agreed)/i)
    )
      add(
        index,
        met[0],
        'The register records no call, meeting or agreement like this.',
        related[0],
        'notes',
      )
    const vowed = promiseClaim.exec(rest)
    if (vowed && !recorded(/\bpromis|agreed|commit|confirm/i))
      add(
        index,
        vowed[0],
        'The register records no promise or agreement about this.',
        related[0],
        'notes',
      )
    const told = theySaid.exec(rest)
    const silent = related.find((i) =>
      /\b(?:no|not|never)\b[^.]*\b(?:repl|respon|answer)/i.test(i.notes),
    )
    if (told && silent && /\b(?:getting|coming|repl|respon|answer)/i.test(told[0]))
      add(index, told[0], `The register says: “${silent.notes}”.`, silent, 'notes')
    // What they said has to be in the note, not merely beside one.
    const echoes = (i: Result) => {
      const words = keywords(rest)
      return keywords(i.notes).some((k) => k.length > 3 && words.includes(k))
    }
    if (told && !related.some((i) => echoes(i) || i.promise || noteDates(i).length))
      add(
        index,
        told[0],
        'The register records no reply or message from this person about it.',
        related[0],
        'notes',
      )

    // Impact: only what the Blocking column says, for the item it says it about.
    const withImpact = related.filter((i) => i.blocking.trim())
    // Somebody else's consequence: the zoning submission waits for another item, not for this one.
    const borrowed = required.find(
      (i) =>
        i.blocking.trim() &&
        has(claims, i.blocking) &&
        !related.some((r) => r.blocking.toLowerCase() === i.blocking.toLowerCase()),
    )
    if (borrowed)
      add(
        index,
        borrowed.blocking,
        `The register ties “${borrowed.blocking}” to ${borrowed.id}, not to ${nameOf(related[0])}.`,
        related[0],
        'blocking',
      )
    const strong = holding.exec(rest)
    let settled = false
    if (strong) {
      const before = named.filter((n) => n.at <= strong.index).map((n) => n.item)
      const target = before.length ? before : itemAt(strong.index)
      const recordedFor = target.filter((i) => i.blocking.trim())
      if (!recordedFor.length) {
        settled = true
        add(
          index,
          strong[0],
          `The register does not say that ${nameOf(target[0])} holds anything up.`,
          target[0],
          'blocking',
        )
      } else if (
        /\bboth\b/i.test(rest) &&
        related.length === 2 &&
        recordedFor.length < 2 &&
        related.some((i) => !i.blocking.trim())
      ) {
        settled = true
        const free = related.find((i) => !i.blocking.trim())!
        add(
          index,
          strong[0],
          `The register does not say that ${nameOf(free)} holds anything up.`,
          free,
          'blocking',
        )
      } else if (!recordedFor.some((i) => namesImpact(text, i.blocking))) {
        settled = true
        add(
          index,
          strong[0],
          `The register says ${nameOf(recordedFor[0])} holds up “${recordedFor[0].blocking}”.`,
          recordedFor[0],
          'blocking',
        )
      }
    }
    if (!settled && (strong || needFor.test(rest))) {
      const allowed = keywords(
        related.flatMap((i) => [i.title, i.type, i.blocking, i.notes, i.org]).join(' '),
      )
      const tail = blankOut(
        rest,
        withImpact.map((i) => i.blocking),
      )
      for (const s of tail.matchAll(stakes)) {
        const [k] = keywords(s[0])
        if (
          !k ||
          allowed.some(
            (a) =>
              a === k || (a.length > 3 && k.startsWith(a)) || (k.length > 3 && a.startsWith(k)),
          )
        )
          continue
        if (/^(?:schedule|deadline)$/i.test(s[0]) && !strong) continue
        add(
          index,
          s[0],
          withImpact.length
            ? `The register says ${nameOf(withImpact[0])} holds up “${withImpact[0].blocking}”. It does not mention ${s[0].toLowerCase()}.`
            : `The register does not say that ${nameOf(related[0])} holds anything up.`,
          related[0],
          'blocking',
        )
        break
      }
    }

    // Item counts, then any number left over.
    const quantity = new RegExp(
      `\\b(${NUMBER}|both) (?:(?:open|outstanding|overdue|late|remaining|other|separate) )*(items?|deliverables?|documents?|things|pieces|submissions|projects)\\b`,
      'i',
    ).exec(rest)
    if (quantity && !/\bother\b/i.test(quantity[0])) {
      const n = toNumber(quantity[1])
      const projects = new Set(required.map((i) => i.project)).size
      const here = new Set(related.map((i) => i.project)).size
      const ok = /project/i.test(quantity[2])
        ? [projects, here]
        : [
            required.length,
            related.length,
            ...[...new Set(required.map((i) => i.project))].map(
              (p) => required.filter((i) => i.project === p).length,
            ),
          ]
      // "The stormwater response plus three items" counts the ones that were not named.
      const besides =
        named.length > 0 &&
        /\b(?:plus|and|with|besides|alongside)\s+(?:the\s+)?$/i.test(rest.slice(0, quantity.index))
      if (besides) ok.push(required.length - named.length, required.length - 1)
      if (!ok.includes(n))
        add(
          index,
          quantity[0],
          /project/i.test(quantity[2])
            ? `These items are on ${plural(projects, 'project')}.`
            : `${group.name} has ${plural(required.length, 'item')} due a follow-up today.`,
        )
    }
    const facts = new Set(
      related.flatMap((i) => [
        i.reminders,
        i.late,
        i.since,
        required.length,
        ...(`${i.title} ${i.blocking} ${i.notes}`.match(/\d+/g) ?? []).map(Number),
      ]),
    )
    const used = quantity ? rest.replace(quantity[0], ' ') : rest
    for (const n of used.matchAll(/(?<![\w-])\d+(?:\.\d+)?(?:st|nd|rd|th|%)?(?![\w-])/g)) {
      if (counted.test(used.slice(Math.max(0, n.index - 12), n.index + 14))) {
        counted.lastIndex = 0
        continue
      }
      counted.lastIndex = 0
      if (!facts.has(parseFloat(n[0])))
        add(index, n[0], 'The register has no such number for this follow-up.')
    }
  }

  // What each stage must contain.
  if (
    ['Reminder 2', 'Escalate'].includes(group.stage) &&
    !draft.sentences.some((s) => asksForDate.test(s.text) && isAsking.test(s.text))
  )
    add(
      -1,
      'delivery date',
      'A firm follow-up has to ask when the item will be delivered.',
      required[0],
      'stage',
    )
  for (const item of required.filter((i) => i.stage === 'Escalate' && i.blocking.trim()))
    if (
      !draft.sentences.some(
        (s) =>
          (s.ids.includes(item.id) || !s.ids.length) && mentionAt(s.text, item.blocking, 0.6) >= 0,
      )
    )
      add(
        -1,
        item.blocking,
        `An escalation has to say what is held up: “${item.blocking}”.`,
        item,
        'blocking',
      )
  return findings
}
