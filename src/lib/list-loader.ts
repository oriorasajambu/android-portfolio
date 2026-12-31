import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import type { Loader } from 'astro/loaders';
import { LISTS, parseList, type ListName } from './content-lists.ts';

/** Loads `src/content/<list>.json`. Ids follow the display order (newest first), so sorting by id restores it. */
export function listLoader(name: ListName): Loader {
  return {
    name: `list-${name}`,
    async load({ config, store, watcher, logger }) {
      const path = fileURLToPath(new URL(`content/${LISTS[name].file}`, config.srcDir));
      const load = async () => {
        const items = parseList(name, await readFile(path, 'utf8'));
        store.clear();
        items.forEach((data, i) => store.set({ id: String(i).padStart(3, '0'), data }));
      };
      await load();
      watcher?.on('change', (changed) => {
        if (changed === path) load().catch((e: unknown) => logger.error(e instanceof Error ? e.message : String(e)));
      });
      watcher?.add(path);
    },
  };
}
