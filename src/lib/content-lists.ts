/**
 * The rules for the two lists that grow over time: jobs and courses.
 *
 * One set of rules serves the site build, the public CV, the `check:content` command and the
 * JSON Schemas that give editors completion (`schemas/`). Scripts import this file directly,
 * so it keeps to syntax Node can run without a build step.
 */
import { z } from 'astro/zod';
import { JsonSyntaxError, readJsonLines, type JsonNode } from './json-lines.ts';

const text = z.string().trim().min(1);
const month = z.string().regex(/^\d{4}(-(0[1-9]|1[0-2]))?$/);

export const jobSchema = z.strictObject({
  role: text.describe('Your job title.'),
  company: text.describe('The company, or "Self-employed".'),
  start: month.describe('A year like "2021", or a month like "2021-07".'),
  end: month.optional().describe('Leave this out for a job you still have.'),
  summary: text.describe('One sentence about the job.'),
  highlights: z.array(text).default([]).describe('One line for each thing you did.'),
});

export const courseSchema = z.strictObject({
  title: text.describe('The name of the course.'),
  provider: text.optional().describe('Who gave the course. Leave it out if there is none.'),
  year: z.number().int().min(1990).max(2100).describe('The year you finished, as a number.'),
});

export type Job = z.infer<typeof jobSchema>;
export type Course = z.infer<typeof courseSchema>;

export const LISTS = {
  experience: { schema: jobSchema, file: 'experience.json', nameField: 'role' },
  courses: { schema: courseSchema, file: 'courses.json', nameField: 'title' },
} as const;
export type ListName = keyof typeof LISTS;
interface ListItem {
  experience: Job;
  courses: Course;
}

/** What to write when a field is missing or wrong. */
const ADVICE: Record<string, { missing: string; wrong: string }> = {
  start: {
    missing: 'Add a year like "2021", or a month like "2021-07".',
    wrong: 'should be a year like "2021", or a month like "2021-07".',
  },
  end: { missing: '', wrong: 'should be a year like "2021", or a month like "2021-07". For a job you still have, leave "end" out.' },
  year: { missing: 'Add a year like 2026.', wrong: 'should be a year like 2026, without quote marks.' },
  highlights: { missing: '', wrong: 'should be a list of texts, like ["First point.", "Second point."].' },
};
const TEXT_ADVICE = { missing: 'Add it as text.', wrong: 'needs some text in quote marks.' };

/** Names people reach for that this site calls something else. */
const OTHER_NAMES: Record<string, string> = {
  org: 'company',
  organization: 'company',
  employer: 'company',
  position: 'role',
  from: 'start',
  to: 'end',
  period: 'start',
  date: 'year',
  name: 'title',
  school: 'provider',
};

function editDistance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length]!;
}

/** The field a misspelled name most likely meant, if one is close. */
function closest(name: string, fields: string[]): string | undefined {
  const other = OTHER_NAMES[name.toLowerCase()];
  if (other && fields.includes(other)) return other;
  return fields.find((f) => editDistance(name.toLowerCase(), f) <= 2);
}

export interface ContentProblem {
  line: number;
  message: string;
}

export class ContentError extends Error {
  readonly problems: ContentProblem[];
  constructor(file: string, problems: ContentProblem[]) {
    super([`src/content/${file} needs a fix, so nothing was built:`, ...problems.map((p) => `  line ${p.line}: ${p.message}`)].join('\n'));
    this.name = 'ContentError';
    this.problems = problems;
  }
}

function checkEntry(
  value: unknown,
  node: JsonNode,
  position: number,
  list: (typeof LISTS)[ListName],
): { problems: ContentProblem[]; data?: Job | Course } {
  const problems: ContentProblem[] = [];
  const name = (value as Record<string, unknown> | null)?.[list.nameField];
  const who = `Entry ${position}${typeof name === 'string' && name ? ` ("${name}")` : ''}`;
  if (!node.fields) return { problems: [{ line: node.line, message: `${who} should be a block in { }.` }] };

  const fields = Object.keys(list.schema.shape);
  const add = (field: string, message: string) =>
    problems.push({ line: node.fields!.get(field)?.line ?? node.line, message: `${who}: ${message}` });

  const unknown = [...node.fields.keys()].filter((k) => !fields.includes(k));
  const meant = new Set<string>();
  for (const k of unknown) {
    const guess = closest(k, fields);
    if (guess && !node.fields.has(guess)) meant.add(guess);
    add(k, `"${k}" isn't a field here. ${guess ? `Did you mean "${guess}"?` : `The fields are ${fields.join(', ')}.`}`);
  }

  const result = list.schema.safeParse(value);
  if (result.success) return { problems, data: result.data };
  const reported = new Set<string>();
  for (const issue of result.error.issues) {
    const field = String(issue.path[0] ?? '');
    if (!field || reported.has(field)) continue; // unknown fields are covered above
    reported.add(field);
    const advice = ADVICE[field] ?? TEXT_ADVICE;
    if (node.fields.has(field)) add(field, `"${field}" ${advice.wrong}`);
    else if (!meant.has(field)) add(field, `"${field}" is missing. ${advice.missing}`);
  }
  return { problems };
}

const sortKey = (item: Job | Course): string => ('year' in item ? String(item.year) : `${item.end ?? '9999'} ${item.start}`);

/** Read one list: every entry checked, newest first. Throws a ContentError that names the line and the fix. */
export function parseList<N extends ListName>(name: N, src: string): ListItem[N][] {
  const list = LISTS[name];
  let root: JsonNode;
  try {
    root = readJsonLines(src);
  } catch (e) {
    if (e instanceof JsonSyntaxError) throw new ContentError(list.file, [{ line: e.line, message: e.message }]);
    throw e;
  }
  if (!root.items)
    throw new ContentError(list.file, [{ line: root.line, message: 'This file is a list, so it starts with [ and ends with ].' }]);

  const values = JSON.parse(src) as unknown[];
  const problems: ContentProblem[] = [];
  const items: (Job | Course)[] = [];
  const seen = new Map<string, number>();
  root.items.forEach((node, i) => {
    const entry = checkEntry(values[i], node, i + 1, list);
    problems.push(...entry.problems);
    const d = entry.data;
    if (!d) return;
    if ('start' in d && d.end && d.end < d.start.slice(0, d.end.length)) {
      problems.push({ line: node.fields!.get('end')!.line, message: `Entry ${i + 1} ("${d.role}"): "end" is earlier than "start".` });
    }
    const same = JSON.stringify('year' in d ? [d.title, d.provider, d.year] : [d.role, d.company, d.start]);
    const first = seen.get(same);
    if (first) problems.push({ line: node.line, message: `Entry ${i + 1} is the same as entry ${first}. Remove one.` });
    else seen.set(same, i + 1);
    items.push(d);
  });
  if (name === 'experience' && root.items.length === 0) problems.push({ line: root.line, message: 'Add at least one job.' });
  if (problems.length)
    throw new ContentError(
      list.file,
      problems.sort((a, b) => a.line - b.line),
    );

  return items
    .map((item, i) => ({ item, i, key: sortKey(item) }))
    .sort((a, b) => (a.key < b.key ? 1 : a.key > b.key ? -1 : a.i - b.i))
    .map((x) => x.item) as ListItem[N][];
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const formatMonth = (d: string): string => (d.length > 4 ? `${MONTHS[Number(d.slice(5)) - 1]} ${d.slice(0, 4)}` : d);

/** "2021 – Present", "Feb 2020 – 2021". */
export const formatPeriod = (job: Pick<Job, 'start' | 'end'>): string =>
  `${formatMonth(job.start)} – ${job.end ? formatMonth(job.end) : 'Present'}`;
