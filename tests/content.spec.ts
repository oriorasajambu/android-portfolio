import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { ContentError, formatPeriod, parseList, type ListName } from '../src/lib/content-lists';

const job = { role: 'Android Developer', company: 'Kiln Labs', start: '2024', summary: 'Built things.' };
const problems = (list: ListName, src: string): string[] => {
  try {
    parseList(list, src);
    return [];
  } catch (e) {
    if (!(e instanceof ContentError)) throw e;
    return e.problems.map((p) => `${p.line}: ${p.message}`);
  }
};
const lines = (...entries: object[]) => JSON.stringify(entries, null, 2);

test.describe('jobs and courses files', () => {
  test('the newest comes first, and a job without an end is current', () => {
    const jobs = parseList('experience', lines({ ...job, start: '2019', end: '2020' }, { ...job, start: '2020-03', end: '2024-01' }, job));
    expect(jobs.map(formatPeriod)).toEqual(['2024 – Present', 'Mar 2020 – Jan 2024', '2019 – 2020']);
    const courses = parseList('courses', lines({ title: 'A', year: 2022 }, { title: 'B', year: 2026 }, { title: 'C', year: 2022 }));
    expect(courses.map((c) => c.title)).toEqual(['B', 'A', 'C']);
  });

  test('a misspelled field is named, with its line and the likely fix', () => {
    const { company, ...rest } = job;
    expect(problems('experience', lines({ ...rest, compnay: company }))).toEqual([
      '6: Entry 1 ("Android Developer"): "compnay" isn\'t a field here. Did you mean "company"?',
    ]);
    expect(problems('courses', lines({ title: 'SQL', school: 'Sololearn', year: 2022 }))[0]).toContain('Did you mean "provider"?');
    expect(problems('courses', lines({ title: 'SQL', hours: 3, year: 2022 }))[0]).toContain('The fields are title, provider, year.');
  });

  test('missing and wrong values say what to write', () => {
    expect(problems('courses', lines({ title: 'SQL' }))).toEqual(['2: Entry 1 ("SQL"): "year" is missing. Add a year like 2026.']);
    expect(problems('courses', lines({ title: 'SQL', year: '2022' }))[0]).toContain('without quote marks');
    expect(problems('experience', lines({ ...job, start: 'July 2021' }))[0]).toContain('a month like "2021-07"');
    expect(problems('experience', lines({ ...job, end: 'Present' }))[0]).toContain('leave "end" out');
    expect(problems('experience', lines({ ...job, end: '2023' }))[0]).toContain('"end" is earlier than "start"');
    expect(problems('experience', lines({ ...job, start: '2024-06', end: '2024' }))).toEqual([]);
    expect(problems('experience', lines({ ...job, highlights: 'One' }))[0]).toContain('should be a list');
    expect(problems('experience', lines(job, job))[0]).toContain('Entry 2 is the same as entry 1');
    expect(problems('experience', '[]')[0]).toContain('at least one job');
  });

  test('broken JSON points at the line to fix', () => {
    expect(problems('courses', '[\n  { "title": "A", "year": 2022 }\n  { "title": "B", "year": 2023 }\n]')).toEqual([
      '2: Add a comma at the end of this line.',
    ]);
    expect(problems('courses', '[\n  { "title": "A", "year": 2022 },\n]')).toEqual(['2: Remove this comma: nothing comes after it.']);
    expect(problems('courses', '[\n  { "title": "A, "year": 2022 }\n]')[0]).toMatch(/^2: /);
    expect(problems('courses', '[\n  { title: "A", "year": 2022 }\n]')[0]).toContain('quote marks around it');
    expect(problems('courses', '[\n  { "title": "A", "year": 2022 }\n')[0]).toContain('The file ends');
    expect(problems('courses', '{ "title": "A", "year": 2022 }')[0]).toContain('starts with [');
  });

  test('the homepage shows both files as they stand', async ({ page }) => {
    const read = (file: string) => readFileSync(`src/content/${file}`, 'utf8');
    const jobs = parseList('experience', read('experience.json'));
    const courses = parseList('courses', read('courses.json'));
    await page.goto('./');
    await expect(page.locator('.jobs h3')).toHaveText(jobs.map((j) => j.role));
    await expect(page.locator('.jobs .when')).toHaveText(jobs.map(formatPeriod));
    await expect(page.locator('.jobs .company')).toHaveText(jobs.map((j) => j.company));
    await expect(page.locator('.courses li span:first-child')).toHaveText(courses.map((c) => c.title));
  });
});
