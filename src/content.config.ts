import { defineCollection } from 'astro:content';
import { file, glob } from 'astro/loaders';
import { z } from 'astro/zod';
import { courseSchema, jobSchema } from './lib/content-lists.ts';
import { listLoader } from './lib/list-loader.ts';

const nonEmpty = z.string().trim().min(1);

/** Jobs and courses: one short file each. The rules and their messages are in lib/content-lists.ts. */
const experience = defineCollection({ loader: listLoader('experience'), schema: jobSchema });
const courses = defineCollection({ loader: listLoader('courses'), schema: courseSchema });

/** Single profile record: name, summary, contact and education, for the site and the public CV. */
const profile = defineCollection({
  loader: file('src/content/profile.json'),
  schema: z.object({
    name: nonEmpty,
    title: nonEmpty,
    summary: nonEmpty,
    tagline: nonEmpty,
    email: z.email(),
    cv: z.object({ href: z.string().regex(/^[\w./-]+\.pdf$/), label: nonEmpty }),
    links: z.array(z.object({ label: nonEmpty, href: z.url() })),
    languages: z.array(nonEmpty).min(1),
    education: z.array(z.object({ title: nonEmpty, org: nonEmpty, period: nonEmpty })).min(1),
  }),
});

/** Feature studies rendered at /work/<slug>/. */
const studies = defineCollection({
  loader: glob({ pattern: '*.md', base: 'src/content/studies' }),
  schema: z.object({
    title: nonEmpty,
    order: z.number().int(),
    summary: nonEmpty,
    product: nonEmpty,
    context: nonEmpty,
    userTask: nonEmpty,
    contribution: nonEmpty,
    teamBoundary: nonEmpty,
    responsibilities: z.array(nonEmpty).min(1),
    technologies: z.array(nonEmpty).min(1),
    walkthrough: z.string().regex(/^[a-z0-9-]+$/),
    diagram: z.object({ src: z.string().regex(/^diagrams\/[\w-]+\.svg$/), alt: nonEmpty, caption: nonEmpty }),
  }),
});

/** Illustrative phone screens shared by the pages and the 3D scene. */
const walkthrough = defineCollection({
  loader: file('src/content/walkthrough.json'),
  schema: z.object({
    label: nonEmpty,
    study: z.string().regex(/^[a-z0-9-]+$/),
    /** Feature gets a chapter on the homepage. */
    showcase: z.boolean().default(false),
    steps: z
      .array(
        z.object({
          id: z.string().regex(/^[a-z0-9-]+$/),
          title: nonEmpty,
          image: z.string().regex(/^showcase\/[\w-]+\.svg$/),
          alt: nonEmpty,
          caption: nonEmpty,
          kind: z.enum(['illustration', 'approved-image']),
          /** The step shows something going wrong: one tile on the wall turns red. */
          fails: z.boolean().default(false),
          /** Numbered callouts on the screen; x/y are percentages of the screen. */
          pins: z
            .array(z.object({ x: z.number().min(0).max(100), y: z.number().min(0).max(100), text: nonEmpty }))
            .max(3)
            .default([]),
        }),
      )
      .length(3),
  }),
});

export const collections = { profile, experience, courses, studies, walkthrough };
