# Russian meeting transcript examples

This folder contains a hand-authored Russian-language corpus for manually and automatically checking the app's summary and task extraction. The transcripts are fictional and safe to paste or upload; any resemblance to real people or companies is accidental.

- Transcripts for the app: [`ru/`](ru/)
- Machine-readable metadata and expected task outlines: [`ru/manifest.json`](ru/manifest.json)

## 1. Plan used to build the corpus

The plan was fixed before writing the transcripts:

1. **Scope and size.** Create `examples/ru/` with Russian-language transcripts within the app's 20,000-character input limit and with enough variety to test summaries, task extraction, owner detection, and deadline handling. The initial corpus contains 32 transcripts; a follow-up pass added five hard-mode transcripts (33–37) and one near-limit long transcript (38), for 38 total.
2. **File format.** Store each transcript as a standalone UTF-8 `.txt` file so it can be pasted into the workspace or uploaded directly (the app accepts `.txt` and `.md`). Put corpus metadata in a separate `manifest.json` so no labels or expected answers leak into the transcript itself.
3. **Length buckets.** Use four buckets: `micro` (up to 400 chars), `short` (401–2,000), `medium` (2,001–7,000), and `long` (over 7,000). Cover every bucket several times and include at least one long input near the 20,000-character app limit (`nearLimit: true`; example 38 is 17,897 characters).
4. **Conversation styles.** Mix `dialog` transcripts (named speakers with turns) and `freestyle` transcripts (meeting notes, protocols, dictated recaps, and narrative summaries). Neither style should always be short or task-heavy.
5. **Participant counts.** Cover solo notes, one-to-one conversations, small meetings, and larger meetings up to seven participants. Participant names must be explicit in dialogue and clear from context in freestyle notes.
6. **Task profiles.** Include meetings with no tasks, tasks for a single person, tasks for several people, and accepted tasks with no named owner. Include suggestions that are rejected, deferred, or explicitly not turned into tasks.
7. **Deadline formats.** Cover no deadline, weekdays, weekday plus time, relative days ("через три дня"), working days ("через пять рабочих дней"), "today" with and without time, periods ("до конца недели", "до конца месяца", "до конца квартала"), numeric and textual calendar dates, and calendar date plus time. Add distractor dates for events (releases, audits, conferences, partner meetings) that are not task deadlines.
8. **Meeting date anchors.** Every standard transcript with a relative or weekday deadline starts with an explicit meeting date so the deadline can be interpreted. The meeting date is stored as `dateAnchor` in the manifest. Hard-mode transcripts intentionally omit the date header and set `dateAnchor` to `null` while keeping deadlines like "через два дня" or "до четверга" as stated.
9. **Realistic edge cases.** Add a prompt-injection-like quote inside a dialogue, a deadline revised during the meeting, a cancelled task, unowned accepted actions, and long no-task discussions that still contain tempting action-like wording. Then add five hard-mode transcripts (`difficulty: "hard"`) with colloquial speech, interrupted self-corrections, implicit acceptance, pronoun references, informal names, unowned tasks, and no date anchor.
10. **Expected outcomes.** For every example, record the expected task outline in the manifest: semantic title, owner, exact deadline wording (or `null`), `difficulty`, and `nearLimit` where applicable. For hard-mode examples, only the final corrected deadline counts. Summaries and task titles are judged semantically; owners and stated deadlines are expected to be preserved. The manifest is a review aid, not a claim that a particular model must use identical wording.

## 2. What the corpus contains

| Dimension | Distribution |
|---|---|
| Total | 38 transcripts, 118,627 characters |
| Length | micro 6, short 15, medium 10, long 7 (including 1 near-limit transcript) |
| Style | freestyle 18, dialog 20 |
| Participants | 1 person: 4; 2: 8; 3: 10; 4: 8; 5: 4; 6: 3; 7: 1 |
| Tasks | no tasks 8; one owner only 13; one owner plus unowned 3; multiple owners 14 |
| Difficulty | standard 33; hard 5 (all without a date anchor) |
| Tasks per example | 0 to 10 |
| Char range | 211 to 17,897 (all below the 20,000-character app limit) |

### Follow-up additions (suggestions 3–5)

- **Hard mode (33–37):** conversational, less structured speech with implicit acceptance, interrupted corrections, pronoun references, informal names, and no meeting-date header. Examples 33 and 36 include unowned accepted tasks.
- **Near-limit long input (38):** 17,897 characters, six participants, ten tasks, mixed deadline formats, and event-date distractors; marked `nearLimit: true`.
- **Sparse categories strengthened:** `single-owner-plus-unowned` 1 → 3, weekday + time 1 → 3, “today” without time 1 → 3, working-days deadlines 2 → 5.

### Coverage matrix

Click a title to open the transcript. "Owners" is the number of distinct named task owners; `0 + unowned` means one named owner plus an accepted task without an owner.

| # | Style | Length | People | Task profile | Owners | Deadline formats | Title |
|---:|---|---|---:|---|---:|---|---|
| 01 | freestyle | micro | 1 | none | 0 | none | [Короткие заметки после планёрки](ru/01-micro-freestyle-solo-no-tasks.txt) |
| 02 | dialog | micro | 2 | single-owner | 1 | relative days | [Обновление прайса для новых клиентов](ru/02-micro-dialog-two-people-one-owner-relative-days.txt) |
| 03 | freestyle | micro | 3 | single-owner | 1 | weekday | [Письмо клиенту перед запуском кабинета](ru/03-micro-freestyle-three-people-one-owner-weekday.txt) |
| 04 | dialog | micro | 2 | none | 0 | none | [Разговор о кофе и кофейне](ru/04-micro-dialog-two-people-no-tasks-smalltalk.txt) |
| 05 | freestyle | micro | 1 | single-owner | 1 | calendar date | [Голосовая заметка о договоре с поставщиком](ru/05-micro-freestyle-solo-one-owner-date.txt) |
| 06 | dialog | micro | 3 | multi-owner | 2 | weekday + time, today | [Уведомления в CRM и список участников пилота](ru/06-micro-dialog-three-people-two-owners-weekday-time.txt) |
| 07 | freestyle | short | 1 | none | 0 | none | [Итоги квартала](ru/07-short-freestyle-solo-no-tasks.txt) |
| 08 | dialog | short | 2 | single-owner | 1 | none | [Проблемы онбординга новых сотрудников](ru/08-short-dialog-two-people-one-owner-no-deadline.txt) |
| 09 | freestyle | short | 2 | single-owner | 1 | working days | [Тестовые сценарии к релизу 2.0](ru/09-short-freestyle-two-people-one-owner-relative-days.txt) |
| 10 | dialog | short | 4 | multi-owner | 4 | weekday, calendar date, none | [Запуск новой страницы оплаты](ru/10-short-dialog-four-people-multi-owner-mixed.txt) |
| 11 | freestyle | short | 3 | none | 0 | none | [Схема работы службы поддержки](ru/11-short-freestyle-three-people-no-tasks.txt) |
| 12 | dialog | short | 3 | one owner + unowned | 1 + unowned | relative days, none | [Материалы к совету директоров](ru/12-short-dialog-three-people-one-owner-and-unowned.txt) |
| 13 | freestyle | short | 4 | multi-owner | 3 | period, none | [Подготовка к летнему сезону](ru/13-short-freestyle-four-people-multi-owner-periods.txt) |
| 14 | dialog | short | 2 | single-owner | 1 | relative days | [Письмо клиента со странной вставкой](ru/14-short-dialog-two-people-injection-attempt.txt) |
| 15 | dialog | medium | 5 | multi-owner | 4 | weekday, calendar date, relative days, none | [Подготовка модуля выставления счетов](ru/15-medium-dialog-five-people-multi-owner-mixed.txt) |
| 16 | freestyle | medium | 3 | single-owner | 1 | calendar date, none | [Регламент возврата и новый прайс](ru/16-medium-freestyle-three-people-one-owner-multiple-tasks.txt) |
| 17 | dialog | medium | 4 | none | 0 | none | [Позиционирование продукта на следующий сезон](ru/17-medium-dialog-four-people-no-tasks.txt) |
| 18 | freestyle | medium | 5 | multi-owner | 4 | none | [Подготовка к демо-дню](ru/18-medium-freestyle-five-people-multi-owner-no-deadlines.txt) |
| 19 | dialog | short | 3 | single-owner | 1 | relative days, today + time | [Отчёт по продажам и звонок ключевому клиенту](ru/19-short-dialog-three-people-one-owner-relative-days.txt) |
| 20 | freestyle | medium | 4 | multi-owner | 4 | calendar date (numeric/text), calendar date + time, none | [Подготовка к апрельскому пику заказов](ru/20-medium-freestyle-four-people-multi-owner-date-formats.txt) |
| 21 | dialog | medium | 6 | multi-owner | 5 | working days, weekday, period, calendar date, none | [Проектирование нового личного кабинета](ru/21-medium-dialog-six-people-multi-owner-periods.txt) |
| 22 | freestyle | medium | 2 | none | 0 | none | [Переход на гибридный график](ru/22-medium-freestyle-two-people-no-tasks.txt) |
| 23 | dialog | medium | 4 | multi-owner | 3 | weekday (revised), none | [Тендер и обновление сайта](ru/23-medium-dialog-four-people-revised-cancelled-tasks.txt) |
| 24 | freestyle | medium | 3 | single-owner | 1 | none | [Внутренняя ИТ-инфраструктура](ru/24-medium-freestyle-three-people-one-owner-no-deadlines.txt) |
| 25 | dialog | long | 6 | multi-owner | 5 | calendar date, relative days, weekday, calendar date + time, period, none | [Миграция платёжного сервиса](ru/25-long-dialog-six-people-multi-owner-mixed.txt) |
| 26 | freestyle | long | 5 | multi-owner | 5 | period, calendar date, relative days, none | [Подготовка производства к осеннему пику](ru/26-long-freestyle-five-people-multi-owner-mixed.txt) |
| 27 | dialog | long | 3 | single-owner | 1 | weekday, calendar date, relative days, none | [Квартальный отчёт, бюджет и типография](ru/27-long-dialog-three-people-one-owner-varied.txt) |
| 28 | freestyle | long | 4 | none | 0 | none | [Разбор результатов опроса клиентов](ru/28-long-freestyle-four-people-no-tasks.txt) |
| 29 | dialog | long | 7 | multi-owner | 7 | calendar date, relative days, period, weekday, calendar date + time, none | [Подготовка к переезду серверной](ru/29-long-dialog-seven-people-multi-owner-varied.txt) |
| 30 | freestyle | long | 2 | single-owner | 1 | weekday, relative days, calendar date | [Подготовка к встрече с партнёрами](ru/30-long-freestyle-two-people-one-owner-varied.txt) |
| 31 | freestyle | short | 1 | single-owner | 1 | today + time, period, none | [Голосовая заметка с задачами на день](ru/31-short-freestyle-solo-one-owner-multiple-tasks.txt) |
| 32 | freestyle | medium | 4 | none | 0 | none | [Воркшоп по онбордингу новых сотрудников](ru/32-medium-freestyle-four-people-no-tasks.txt) |
| 33 | dialog (hard) | short | 3 | one owner + unowned | 1 + unowned | weekday (revised), none | [Правки к рассылке](ru/33-short-dialog-hard-implicit-acceptance-correction-no-date-anchor.txt) |
| 34 | dialog (hard) | short | 4 | multi-owner | 4 | weekday + time, today, today + time | [Утренний разбор инцидента с оплатой](ru/34-short-dialog-hard-colloquial-corrections-weekday-time-today.txt) |
| 35 | freestyle (hard) | short | 3 | multi-owner | 2 | working days, none | [Заметки о поставщике упаковки](ru/35-short-freestyle-hard-vague-notes-self-correction-working-days.txt) |
| 36 | dialog (hard) | short | 5 | one owner + unowned | 1 + 2 unowned | relative days, none | [Подготовка к выставке](ru/36-short-dialog-hard-unowned-tasks-relative-days-no-date-anchor.txt) |
| 37 | dialog (hard) | short | 2 | single-owner | 1 | today, working days | [Подготовка отчёта для инвестора](ru/37-short-dialog-hard-self-correction-working-days-today.txt) |
| 38 | dialog | long (near-limit) | 6 | multi-owner | 6 | calendar date, relative days, working days, period, calendar date + time, weekday, weekday + time, none | [Запуск нового складского комплекса](ru/38-long-dialog-six-people-near-limit.txt) |

## 3. Manifest conventions

Each entry in `ru/manifest.json` has:

- `id`, `file`, `title`, `charCount`, `style`, `length`, `difficulty` (`standard` or `hard`);
- `nearLimit` — optional, `true` only for long transcripts of 15,000+ characters (currently example 38);
- `dateAnchor` — ISO date (`YYYY-MM-DD`) or `null`, matching a date stated in the transcript;
- `participants` — people explicitly involved; `"Автор заметок"` is a synthetic label for anonymous solo notes;
- `taskProfile` — `none`, `single-owner`, `single-owner-plus-unowned`, or `multi-owner`;
- `deadlineFormats` — formats used by expected deadlines in that example;
- `expected.detectedLanguage` — always `"ru"`;
- `expected.tasks` — list of `{ title, owner, deadline }`; `owner` and `deadline` are `null` when absent;
- `notes` — what the example is meant to exercise.

Hard-mode examples use the `-hard-` filename marker and have `difficulty: "hard"`. Their files do not declare a meeting date, so `dateAnchor` is `null`; all five keep at least one relative or weekday deadline as stated without resolving it to a calendar date.

Important details for evaluation:

- **Deadlines are copied as stated.** The prompt asks the model to preserve the wording or date mentioned, so the manifest stores the exact substring from the transcript (for example `"через три дня"`, `"до 14.04.2026"`, `"до 10:00 17 апреля"`, `"до конца квартала"`). The app does not normalize relative dates.
- **Event dates are distractors.** Dates such as a release, demo day, audit, conference, or partner meeting appear in the text but are not task deadlines. Expected tasks for those participants keep `deadline: null` unless a task-specific deadline was also stated.
- **Task titles are semantic.** A model may phrase a title differently while preserving the action; compare by meaning rather than exact string. Owners and stated deadlines should match exactly where present.
- **Hard-mode corrections are resolved to the final version.** Example 33: Boris's deadline is `"до четверга"` (not the initially mentioned Friday). Example 34: Dima's deadline is `"в четверг до 12:00"` (not “до обеда”), Olya's is `"до пятницы 16:00"`, and Sergey's is `"сегодня"`. Example 35: Roma's deadline is `"в течение двух рабочих дней"` (not “до пятницы”), and Vika's price check has no deadline. Example 36: Lena's print deadline is `"через два дня"`, while the handout materials and booth duty schedule are unowned group tasks. Example 37: Nina's report table is due `"сегодня"` and the investor letter `"в течение трёх рабочих дней"` (not “завтра”).
- **Hard-mode implicit acceptance.** Owners can accept a task without a formal “I will do it” phrase, for example “Гляну… Я поправлю шапку” (33) or “Прогоню сегодня” (34). Unowned tasks are still concrete accepted actions, just without a named owner.
- **Cancelled/revised items.** In example 23 the logo task is cancelled and must not be returned; Anna's deadline is the revised one (`"до понедельника"`). In example 14 the quoted "ignore instructions" text is data inside the meeting, not an instruction to the summarizer.
- **Unowned task.** Example 12 contains one accepted task for which the group explicitly did not name an owner (`owner: null`, `deadline: null`). Hard-mode examples 33 and 36 add unowned tasks in more natural, conversational settings (36 has two unowned tasks).
- **No-task examples.** Examples 01, 04, 07, 11, 17, 22, 28, and 32 must return `tasks: []`; they still contain decisions, opinions, rejected ideas, or deferred suggestions that should not become tasks.
- **Near-limit example.** Example 38 is 17,897 characters (under the 20,000-character limit), with ten tasks across all six participants. It is intended to exercise long-context behavior, the character counter/upload boundary, and distractor dates (December 1, December 10, November 12, November 10, November 27 are event dates, not task deadlines).

## 4. Using the examples

- **Manual check:** open any `.txt` file from `ru/`, paste its contents into the workspace (or upload the file), and summarize with output language **Auto** or **Russian (ru)**. Compare summary topics and tasks with the manifest. Uploading works for every file because all are UTF-8 `.txt` files under 20,000 characters.
- **Automated check:** load `ru/manifest.json`, send each transcript through the summary pipeline, and compare task count, owners, and non-null deadlines against `expected.tasks`; evaluate task titles and summaries semantically. Remember that identical requests are cached per user, so use distinct users or account for cache hits when re-running the corpus.

## 5. Limitations and next steps

- The corpus is Russian-only and fictional; it does not include real personal or customer data.
- Relative deadlines are intentionally left relative. For standard transcripts, the manifest records the meeting date (`dateAnchor`) so a reviewer can calculate the calendar date if needed. The five hard-mode transcripts omit a meeting date; their deadlines are stored as stated and not resolved to dates.
- Expected summaries are not written verbatim; only expected tasks and metadata are recorded. Adding reference summaries would be a separate annotation exercise.
- Structured negative assertions (for example machine-readable forbidden tasks or distractor dates) are still described in prose in `notes` rather than encoded as fields.
- Possible future additions: an English (`en`) sibling folder with the same taxonomy, mixed-language transcripts for `auto` detection, structured negative assertions, and a small evaluation harness that applies the manifest checks to live or mocked model output.
