import { readFile } from 'node:fs/promises';
import { createPool } from '../src/db/pool.js';
import { importLegacyCampaign } from '../src/home-groups/events/legacy.js';

const [manifest, flag, ...rest] = process.argv.slice(2);
const url = process.env.EVENT_IMPORT_DATABASE_URL;
if (!manifest || !url || (flag !== undefined && flag !== '--apply') || rest.length) {
  throw new Error('Укажите EVENT_IMPORT_DATABASE_URL и файл сопоставления. Для записи добавьте --apply.');
}
const db = createPool(url);
try {
  const input: unknown = JSON.parse(await readFile(manifest, 'utf8'));
  const result = await importLegacyCampaign(db, input, flag === '--apply');
  console.log(JSON.stringify(result, null, 2));
  if (result.conflicts) process.exitCode = 1;
} finally {
  await db.end();
}
