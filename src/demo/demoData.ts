// ポートフォリオ用のデモ版 (2026-12-20): the fictional data put in on first
// start. A pure function of `today` and a fixed seed, so the same day always
// gives the same rows (ids and timestamps included). The person is a
// fictional office worker; nothing here comes from the owner's own records.
import type { ExportData } from '@/db/export'
import type {
  ActualItem,
  CustomFlagLabel,
  DailyPageRecord,
  HabitRecord,
  HabitResultRecord,
  MonthlyPageRecord,
  PvtSessionRecord,
  PvtSlot,
  PvtTrial,
  ReadingNoteRecord,
  RecoveryReviewRecord,
  ScheduleDayRecord,
  ScheduleItem,
  SchedulePatternRecord,
  StoryEntry,
  StoryRatings,
  StoryStructured,
  StoryTimeSlot,
} from '@/db/types'
import { addDays, toLocalIso, toMonthId } from '@/lib/date'
import { emptyCustomFlagLabel } from '@/lib/customFlags'
import { CUSTOM_FLAG_COUNT, SLEEP_BEDTIME_THRESHOLD_DEFAULT, SLEEP_WAKETIME_THRESHOLD_DEFAULT } from '@/lib/constants'
import { formatStoryText } from '@/lib/storyEntry'
import { pvtProtocolFor, pvtSlotOf, pvtTimeSlotOf, summarizeTrials } from '@/lib/pvt'
import { weekdayOf } from '@/lib/schedule'

export const DEMO_DAYS = 60
const SEED = 20261220

// --- deterministic helpers ------------------------------------------------------

type Rng = () => number

/** mulberry32: small, fast and good enough for sample data. */
function makeRng(seed: number): Rng {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function int(rng: Rng, min: number, max: number): number {
  return min + Math.floor(rng() * (max - min + 1))
}

function pick<T>(rng: Rng, xs: readonly T[]): T {
  return xs[Math.floor(rng() * xs.length)]
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n))
}

/** A UUID-shaped id drawn from the seeded generator. */
function uuid(rng: Rng): string {
  const hex = Array.from({ length: 32 }, () => Math.floor(rng() * 16).toString(16))
  hex[12] = '4'
  hex[16] = '8'
  const s = hex.join('')
  return `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20)}`
}

/** Local wall-clock time on `date` as ISO with the device's offset. */
function at(date: string, hour: number, minute = 0, second = 0): string {
  const [y, m, d] = date.split('-').map(Number)
  return toLocalIso(new Date(y, m - 1, d, hour, minute, second))
}

function hhmm(totalMin: number): string {
  const m = ((totalMin % 1440) + 1440) % 1440
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
}

function isWeekend(date: string): boolean {
  const w = weekdayOf(date)
  return w === 0 || w === 6
}

// --- fixed content -----------------------------------------------------------------

const HABITS: readonly Omit<HabitRecord, 'habitId' | 'sortOrder'>[] = [
  { name: '寝る前のスマホ断ち', category: '', attackCriteria: '23時以降スマホを触らない', defenseCriteria: 'ベッドに持ち込まない', active: true },
  { name: '朝の散歩', category: '', attackCriteria: '20分歩く', defenseCriteria: '玄関の外に出る', active: true },
  { name: '読書', category: '', attackCriteria: '30分読む', defenseCriteria: '1ページ読む', active: true },
  { name: '筋トレ', category: '', attackCriteria: '3種目やる', defenseCriteria: 'スクワット10回', active: true },
  { name: '日記', category: '', attackCriteria: '出来事を1つ書く', defenseCriteria: 'ハイライトを1行書く', active: true },
]

const WEEKDAY_HIGHLIGHTS = [
  '朝の散歩で頭がすっきりした',
  '会議の資料を前日のうちに仕上げられた',
  '昼休みに本を30分読めた',
  '寝る前のスマホを30分早く切り上げられた',
  '帰りに一駅分歩いた',
  '午前中に集中して作業できた',
  '同僚に教わったショートカットで作業が速くなった',
  '夕食を自炊できた',
  '早めに寝て、朝の目覚めが良かった',
  '難しい問い合わせを落ち着いて片づけられた',
] as const

const WEEKEND_HIGHLIGHTS = [
  '近所の公園を1時間散歩した',
  'カフェで本を読み進めた',
  '作り置きのおかずを3品作った',
  '部屋の片づけが終わった',
  '友人とランチに行った',
  '早起きして朝市に行った',
  '一日スマホを見る時間が短かった',
] as const

const STORY_EVENTS: Record<'morning' | 'forenoon' | 'afternoon' | 'evening', readonly string[]> = {
  morning: ['いつもより15分早く起きて散歩した', '朝食をしっかり食べてから出かけた', '起きてすぐスマホを見ずにカーテンを開けた'],
  forenoon: ['会議の前に話す内容を3行にまとめた', 'メールを決めた時間にまとめて返した', '午前の作業を予定どおり終えた'],
  afternoon: ['昼食のあと眠くなり、少し歩いてから再開した', '午後の打ち合わせで意見を言えた', '集中が切れたので5分休憩した'],
  evening: ['帰宅後すぐ入浴して早めに布団に入った', '夜に動画を見続けてしまい、寝るのが遅れた', '寝る前に本を読んでから消灯した'],
}

const STORY_INSIGHTS = [
  '先に体を動かすと、その後の集中が続く',
  '寝る時間を決めておくと迷わない',
  '短く書き出すと考えがまとまる',
  '眠い時間帯は、軽い作業に回すと効率が良い',
] as const

const CUSTOM_FLAG_LABELS: CustomFlagLabel[] = [
  { label: '朝食を食べた', visible: true },
  { label: '運動した', visible: true },
  ...Array.from({ length: CUSTOM_FLAG_COUNT - 2 }, () => emptyCustomFlagLabel()),
]

interface BookSpec {
  title: string
  author: string
  genre: string
  progress: number
  // Days before today it was finished (progress 100 only).
  finishedDaysAgo?: number
  summary?: string
  highlights?: string
  note?: string
}

const BOOKS: readonly BookSpec[] = [
  {
    title: '朝の30分で一日が変わる習慣術',
    author: '早瀬 みのり',
    genre: '自己啓発',
    progress: 100,
    finishedDaysAgo: 48,
    summary: '朝の時間を「考えなくても動ける」形にしておく方法。',
    highlights: '習慣は意志ではなく、仕組みで続ける。',
    note: '朝の散歩を習慣にするきっかけになった。',
  },
  {
    title: 'ねむりの科学 はじめの一歩',
    author: '森川 健吾',
    genre: '健康',
    progress: 100,
    finishedDaysAgo: 30,
    summary: '睡眠の質を左右する光・体温・リズムの基本。',
    highlights: '寝る前の光が、眠りの時刻を後ろにずらす。',
    note: '寝る前のスマホ断ちを続ける理由がはっきりした。',
  },
  {
    title: '小さなチームの仕事術',
    author: '高峰 誠',
    genre: 'ビジネス',
    progress: 100,
    finishedDaysAgo: 14,
    summary: '少人数で成果を出すための会議・共有・振り返りのコツ。',
    highlights: '決めたことは、その場で1行に書いて共有する。',
  },
  {
    title: '海辺の町の小さな図書館',
    author: '白浜 なつ',
    genre: '小説',
    progress: 100,
    finishedDaysAgo: 4,
    note: '休日のカフェで一気に読んだ。',
  },
  {
    title: 'データで考える思考法',
    author: '佐伯 亮介',
    genre: 'ビジネス',
    progress: 60,
    summary: '数字を見る前に「何を知りたいか」を決める。',
  },
  { title: 'はじめての作り置き', author: '青木 はる', genre: '生活', progress: 30 },
]

// Minutes from 5:00 (the schedule day's start), 30-minute steps.
const WEEKDAY_PLAN: readonly [string, number, number, ScheduleItem['marker']][] = [
  ['起床・身支度', 90, 120, null],
  ['朝の散歩', 120, 150, 'blue'],
  ['通勤', 180, 240, null],
  ['仕事', 240, 780, null],
  ['夕食', 840, 900, null],
  ['読書', 960, 1020, 'blue'],
  ['スマホを置く', 1080, 1110, 'red'],
  ['睡眠', 1110, 1440, null],
]

const WEEKEND_PLAN: readonly [string, number, number, ScheduleItem['marker']][] = [
  ['起床', 150, 180, null],
  ['散歩', 180, 240, 'blue'],
  ['家事', 300, 420, null],
  ['カフェで読書', 540, 660, 'blue'],
  ['夕食', 810, 870, null],
  ['入浴', 960, 990, null],
  ['睡眠', 1080, 1440, null],
]

// --- builders ----------------------------------------------------------------------

/** Dates with a daily page: the last DEMO_DAYS days before today, minus a few gaps 3+ days back. */
// 不調日モードと振り返り (2026-12-29): the made-up examples, as days before
// today. Two 不調日モード days with their review, and two page-less days
// left to review (the 「ふり返れる期間」 example). The days around them always
// have a page, and random gaps never run two days, so no other period appears.
const DEMO_ROUGH_DAYS = [10, 9] as const
const DEMO_GAP_DAYS = [5, 4] as const
const DEMO_FILLED_DAYS = [11, 8, 6, 3] as const
// 月次ページの記録の印 (2026-12-29): this day keeps only its ひとこと, the
// 「ひとことのみ」 example. Cut after generating, so the random sequence is unchanged.
const DEMO_HIGHLIGHT_ONLY_DAY = 6

function recordedDates(today: string, rng: Rng): string[] {
  const out: string[] = []
  let prevGap: boolean = false
  for (let i = DEMO_DAYS; i >= 1; i--) {
    const date = addDays(today, -i)
    const random = rng() < 0.08
    const forced = (DEMO_GAP_DAYS as readonly number[]).includes(i)
    const kept = (DEMO_FILLED_DAYS as readonly number[]).includes(i) || (DEMO_ROUGH_DAYS as readonly number[]).includes(i)
    // Yesterday and the day before are always filled: no 「しばらく空きました」 banner.
    const gap: boolean = forced || (random && i >= 3 && !kept && !prevGap)
    prevGap = gap
    if (gap) continue
    out.push(date)
  }
  return out
}

const DEMO_ROUGH_PAGES: readonly Pick<DailyPageRecord, 'highlight' | 'morningCondition' | 'roughDay'>[] = [
  {
    highlight: '朝から頭が重く、仕事を休んだ',
    morningCondition: 2,
    roughDay: { enteredAt: '', enteredLate: false, bedBand: '2+', wakeBand: '9-10', tags: ['headache', 'fatigue'], cancelledPlans: true },
  },
  // No 体調 and no ひとこと: after its review it shows the 「振り返り済み」 mark
  // (月次ページの記録の印, 2026-12-29), and the first day shows 「記録あり」.
  {
    highlight: '',
    roughDay: { enteredAt: '', enteredLate: true, bedBand: '1', wakeBand: '11+', tags: ['sleepiness', 'low_mood'], cancelledPlans: true },
  },
]

function roughDemoPage(today: string, n: number): DailyPageRecord {
  const date = addDays(today, -DEMO_ROUGH_DAYS[n])
  const spec = DEMO_ROUGH_PAGES[n]
  // The second day was filled in the next evening (enteredLate).
  const enteredAt = n === 0 ? at(date, 10, 5) : at(addDays(date, 1), 20, 30)
  return {
    date,
    highlight: spec.highlight,
    storyEntries: [],
    ...(spec.morningCondition !== undefined && { morningCondition: spec.morningCondition }),
    roughDay: { ...spec.roughDay!, enteredAt },
    updatedAt: enteredAt,
  }
}

function recoveryReviews(today: string): RecoveryReviewRecord[] {
  const start = addDays(today, -DEMO_ROUGH_DAYS[0])
  const end = addDays(today, -DEMO_ROUGH_DAYS[1])
  const written = new Date(`${addDays(end, 1)}T21:10:00`).toISOString()
  return [
    {
      id: 'demo-review-1',
      periodStart: start,
      periodEnd: end,
      createdAt: written,
      updatedAt: written,
      onsetDate: addDays(start, -1),
      onsetTimeSlot: 'evening',
      signTags: ['sleepiness', 'want_cancel'],
      signs: '前の晩、寝る前までスマホを見ていて、なかなか寝つけなかった。',
      restActivities: '昼まで横になり、午後は少し散歩した。',
      recoveryTriggers: '早めに寝て、朝の光を浴びたら少し楽になった。',
      nextTime: '寝る1時間前にスマホを別の部屋に置く',
      externalClues: 'スクリーンタイムが前日だけ4時間を超えていた。',
    },
  ]
}

function storyEntry(rng: Rng, date: string, slot: 'morning' | 'forenoon' | 'afternoon' | 'evening'): StoryEntry {
  const hour = { morning: 7, forenoon: 10, afternoon: 15, evening: 21 }[slot]
  const ratings: StoryRatings = {
    focus: int(rng, 2, 5) as 2 | 3 | 4 | 5,
    mood: int(rng, 2, 5) as 2 | 3 | 4 | 5,
  }
  if (slot === 'afternoon') ratings.sleepiness = int(rng, 2, 4) as 2 | 3 | 4
  const createdAt = at(date, hour, int(rng, 0, 59))
  const structured: StoryStructured = {
    timeSlot: slot as StoryTimeSlot,
    ratings,
    event: pick(rng, STORY_EVENTS[slot]),
    ...(rng() < 0.5 ? { insight: pick(rng, STORY_INSIGHTS) } : {}),
    createdAt,
    updatedAt: createdAt,
  }
  return { id: uuid(rng), text: formatStoryText(structured), structured }
}

function dailyPage(rng: Rng, date: string, progress: number): DailyPageRecord {
  const weekend = isWeekend(date)
  // Bedtime drifts earlier over the 60 days (the habit taking hold).
  const bedBase = 24 * 60 + 40 - Math.round(progress * 50)
  const bedMin = bedBase + int(rng, -2, 2) * 10 + (weekend ? 20 : 0)
  const wakeMin = (weekend ? 7 * 60 + 45 : 6 * 60 + 40) + int(rng, -1, 2) * 10
  const sleepQuality = clamp(int(rng, 2, 4) + (progress > 0.5 && rng() < 0.4 ? 1 : 0), 1, 5)
  const breakfast = rng() < 0.75
  const exercised = rng() < (weekend ? 0.7 : 0.4)
  const caffeineAmount = int(rng, 1, 3)
  const withDiary = rng() < 0.6
  const awakenings = int(rng, 0, 2)
  const slots = (['morning', 'forenoon', 'afternoon', 'evening'] as const).filter(() => rng() < 0.35)
  const entries = (slots.length > 0 ? slots : [pick(rng, ['forenoon', 'evening'] as const)]).map((s) => storyEntry(rng, date, s))
  return {
    date,
    highlight: pick(rng, weekend ? WEEKEND_HIGHLIGHTS : WEEKDAY_HIGHLIGHTS),
    storyEntries: entries,
    sleepQuality,
    morningCondition: clamp(sleepQuality + int(rng, -1, 1), 1, 5),
    motivation: clamp(int(rng, 2, 4) + (weekend ? 1 : 0), 1, 5),
    moodScore: clamp(int(rng, 3, 4) + (rng() < 0.2 ? 1 : 0) - (rng() < 0.1 ? 1 : 0), 1, 5),
    alcoholAmount: weekend ? int(rng, 0, 2) : rng() < 0.1 ? 1 : 0,
    caffeineAmount,
    caffeineLastTimeBand: rng() < 0.75 ? 'noon' : 'evening',
    customFlags: [breakfast, exercised, null, null, null],
    bedTime: hhmm(bedMin),
    wakeTime: hhmm(wakeMin),
    activityStartMinutes: pick(rng, [5, 10, 15, 30]),
    ...(withDiary
      ? {
          inBedTime: hhmm(bedMin - pick(rng, [10, 20, 30])),
          sleepLatencyMin: pick(rng, [5, 10, 15, 30]),
          awakeningsCount: awakenings,
          wasoMin: awakenings === 0 ? 0 : pick(rng, [5, 10, 15]),
        }
      : {}),
    updatedAt: at(date, 22, int(rng, 0, 59)),
  }
}

function habitResults(rng: Rng, dates: readonly string[], habits: readonly HabitRecord[]): HabitResultRecord[] {
  const out: HabitResultRecord[] = []
  dates.forEach((date, i) => {
    const progress = i / Math.max(1, dates.length - 1)
    for (const h of habits) {
      // The phone habit improves over time; the others hover.
      const attackP = h.sortOrder === 0 ? 0.3 + progress * 0.45 : 0.5
      const r = rng()
      // Same id rule as the app (db/habitResults): one row per day and habit.
      const id = `${date}_${h.habitId}`
      if (r < attackP) out.push({ id, date, habitId: h.habitId, status: 'ATTACK' })
      else if (r < attackP + 0.25) out.push({ id, date, habitId: h.habitId, status: 'DEFENSE' })
    }
  })
  return out
}

function monthlyPages(rng: Rng, today: string): MonthlyPageRecord[] {
  const months = [...new Set(Array.from({ length: DEMO_DAYS + 1 }, (_, i) => toMonthId(addDays(today, -i))))].sort()
  return months.map((monthId, idx) => {
    const goals = [
      { text: '寝る前のスマホを23時までにやめる', detailText: 'ベッドに持ち込まない。充電はリビングで。' },
      { text: '本を2冊読み終える', detailText: '通勤と昼休みを使う。' },
      { text: '週3回、朝に散歩する' },
    ].map((g, i) => ({
      id: uuid(rng),
      text: g.text,
      ...(g.detailText ? { detailText: g.detailText } : {}),
      achievementLevel: clamp(4 + idx * 2 + i, 1, 10),
    }))
    const bed = ['0:20', '23:55', '23:35'][Math.min(idx, 2)]
    const screen = ['2時間50分', '2時間20分', '1時間55分'][Math.min(idx, 2)]
    return {
      monthId,
      goals,
      topGoalIds: goals.map((g) => g.id),
      improvementMetrics: [
        { id: uuid(rng), label: '平均の就寝時刻', value: bed },
        { id: uuid(rng), label: 'スマホの利用時間（1日平均）', value: screen },
        { id: uuid(rng), label: '読み終えた本', value: `${idx + 1}冊` },
      ],
      updatedAt: at(`${monthId}-01`, 21),
    }
  })
}

function schedule(rng: Rng, today: string): { patterns: SchedulePatternRecord[]; days: ScheduleDayRecord[] } {
  const created = addDays(today, -DEMO_DAYS)
  const toItems = (plan: typeof WEEKDAY_PLAN): ScheduleItem[] =>
    plan.map(([title, startMin, endMin, marker]) => ({
      id: uuid(rng),
      title,
      startMin,
      endMin,
      memo: null,
      marker,
      centerPin: false,
    }))
  const weekday: SchedulePatternRecord = {
    id: uuid(rng),
    name: '平日',
    weekdays: [1, 2, 3, 4, 5],
    items: toItems(WEEKDAY_PLAN),
    createdDate: created,
    sortOrder: 0,
    updatedAt: at(created, 20),
  }
  const weekend: SchedulePatternRecord = {
    id: uuid(rng),
    name: '休日',
    weekdays: [0, 6],
    items: toItems(WEEKEND_PLAN),
    createdDate: created,
    sortOrder: 1,
    updatedAt: at(created, 20),
  }
  const days: ScheduleDayRecord[] = []
  for (let i = 6; i >= 1; i--) {
    const date = addDays(today, -i)
    const pattern = isWeekend(date) ? weekend : weekday
    const actual: ActualItem[] = pattern.items.map((it) => {
      // Shift some items by 30 minutes, staying inside the day.
      const shift = rng() < 0.35 ? 30 : 0
      const endMin = Math.min(1440, it.endMin + shift)
      const startMin = Math.min(it.startMin + shift, endMin - 30)
      return { ...it, id: uuid(rng), startMin, endMin, idealItemId: it.id }
    })
    days.push({
      date,
      patternId: pattern.id,
      patternName: pattern.name,
      idealSnapshot: null,
      actual,
      updatedAt: at(date, 23),
    })
  }
  return { patterns: [weekday, weekend], days }
}

function readingNotes(rng: Rng, today: string): ReadingNoteRecord[] {
  return BOOKS.map((b, i) => {
    const finishedDate = b.finishedDaysAgo !== undefined ? addDays(today, -b.finishedDaysAgo) : undefined
    const createdDate = addDays(today, -(DEMO_DAYS - i * 8))
    const updatedDate = finishedDate ?? addDays(today, -(i === 4 ? 1 : 3))
    return {
      id: uuid(rng),
      title: b.title,
      author: b.author,
      genre: b.genre,
      progress: b.progress,
      ...(finishedDate ? { finishedDate } : {}),
      ...(b.summary ? { summary: b.summary } : {}),
      ...(b.highlights ? { highlights: b.highlights } : {}),
      ...(b.note ? { note: b.note } : {}),
      createdAt: at(createdDate, 21),
      updatedAt: at(updatedDate, 21, 30),
    }
  })
}

const PVT_TIMES: readonly [number, number][] = [
  [7, 40],
  [12, 50],
  [21, 10],
]

function pvtSessions(rng: Rng, today: string): PvtSessionRecord[] {
  const protocol = pvtProtocolFor(10)
  const out: PvtSessionRecord[] = []
  // 14 sessions over the last 3 weeks, oldest first; the first 3 are practice.
  const plan: [number, number][] = []
  for (let daysAgo = 20; daysAgo >= 1 && plan.length < 14; daysAgo--) {
    if (rng() < 0.3) continue
    plan.push([daysAgo, int(rng, 0, 2)])
  }
  plan.forEach(([daysAgo, timeIdx], n) => {
    const date = addDays(today, -daysAgo)
    const [h, m] = PVT_TIMES[timeIdx]
    const [y, mo, d] = date.split('-').map(Number)
    const start = new Date(y, mo - 1, d, h, m, int(rng, 0, 59))
    const slot: PvtSlot | null = pvtSlotOf(start)
    // Mornings are a little slower; practice sessions slower still.
    const base = (timeIdx === 0 ? 305 : timeIdx === 1 ? 285 : 295) + (n < 3 ? 25 : 0)
    const trials: PvtTrial[] = []
    let t = 0
    let responses = 0
    while (responses < protocol.maxStimuli) {
      t += int(rng, 1000, 3000)
      if (rng() < 0.04) {
        trials.push({ type: 'falseStart', stimulusAtMs: null, rtMs: null, respondedAtMs: t, input: 'touch' })
        t += 1000
        continue
      }
      const rt = rng() < 0.06 ? int(rng, 380, 520) : base + int(rng, -45, 55)
      trials.push({ type: 'response', stimulusAtMs: t, rtMs: rt, respondedAtMs: t + rt, input: 'touch' })
      t += rt + protocol.feedbackMs
      responses++
    }
    const startedAt = toLocalIso(start)
    const endedAt = toLocalIso(new Date(start.getTime() + 3000 + t))
    out.push({
      id: uuid(rng),
      date,
      startedAt,
      endedAt,
      slot,
      timeSlot: pvtTimeSlotOf(start),
      status: 'completed',
      abortReason: null,
      isPractice: n < 3,
      excluded: false,
      protocol,
      device: {
        inputType: 'touch',
        coarsePointer: true,
        platform: 'demo',
        userAgent: 'demo',
        appVersion: 'demo',
        timingSource: 'event',
      },
      preSleepiness: int(rng, 1, 4),
      trials,
      summary: summarizeTrials(trials, protocol),
      updatedAt: endedAt,
    })
  })
  return out
}

/** All demo rows for a first start on `today` (YYYY-MM-DD, local). Today itself is left empty. */
export function buildDemoData(today: string): ExportData {
  const rng = makeRng(SEED)
  const habits: HabitRecord[] = HABITS.map((h, i) => ({ ...h, habitId: uuid(rng), sortOrder: i }))
  const dates = recordedDates(today, rng)
  const roughDates = new Map(DEMO_ROUGH_DAYS.map((d, n) => [addDays(today, -d), n]))
  const highlightOnlyDate = addDays(today, -DEMO_HIGHLIGHT_ONLY_DAY)
  const dailyPages = dates.map((date, i) => {
    // Generated anyway, so the random sequence (and every later demo row) is unchanged.
    const page = dailyPage(rng, date, i / Math.max(1, dates.length - 1))
    const n = roughDates.get(date)
    if (n !== undefined) return roughDemoPage(today, n)
    if (date === highlightOnlyDate) {
      return { date, highlight: page.highlight, storyEntries: [], updatedAt: page.updatedAt }
    }
    return page
  })
  const { patterns, days } = schedule(rng, today)
  return {
    habits,
    monthlyPages: monthlyPages(rng, today),
    dailyPages,
    habitResults: habitResults(rng, dates, habits),
    appSettings: [
      {
        id: 'app',
        habitTrackerLimit: HABITS.length,
        improvementMetricsLimit: 3,
        customFlagLabels: CUSTOM_FLAG_LABELS,
        sleepBedTimeThreshold: SLEEP_BEDTIME_THRESHOLD_DEFAULT,
        sleepWakeTimeThreshold: SLEEP_WAKETIME_THRESHOLD_DEFAULT,
        pvtMaxStimuli: 10,
        updatedAt: at(addDays(today, -DEMO_DAYS), 20),
      },
    ],
    schedulePatterns: patterns,
    scheduleDays: days,
    readingNotes: readingNotes(rng, today),
    pvtSessions: pvtSessions(rng, today),
    recoveryReviews: recoveryReviews(today),
  }
}
