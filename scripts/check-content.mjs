// Checks the jobs and courses files, and writes the JSON Schemas that give editors completion.
// Run: npm run check:content            (checks; fails if a schema file is out of date)
//      npm run check:content -- --write (also rewrites schemas/)
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { z } from 'astro/zod';
import { ContentError, LISTS, parseList } from '../src/lib/content-lists.ts';

const write = process.argv.includes('--write');
let failed = false;

for (const [name, { schema, file }] of Object.entries(LISTS)) {
  try {
    const items = parseList(name, readFileSync(`src/content/${file}`, 'utf8'));
    console.log(`ok   ${file}: ${items.length} ${name === 'courses' ? 'courses' : 'jobs'}`);
  } catch (e) {
    if (!(e instanceof ContentError)) throw e;
    failed = true;
    console.error(e.message);
  }

  const path = `schemas/${name}.schema.json`;
  const text = `${JSON.stringify(z.toJSONSchema(z.array(schema), { io: 'input' }), null, 2)}\n`;
  if (write) {
    mkdirSync('schemas', { recursive: true });
    writeFileSync(path, text);
  } else {
    let current = '';
    try {
      current = readFileSync(path, 'utf8');
    } catch {
      /* reported below */
    }
    if (current !== text) {
      failed = true;
      console.error(`${path} is out of date. Run: npm run check:content -- --write`);
    }
  }
}

process.exit(failed ? 1 : 0);
