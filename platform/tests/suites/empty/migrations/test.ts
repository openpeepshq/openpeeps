import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { sql } from 'drizzle-orm';
import { allpeepDb } from '@openpeepshq/core/db';

const renameThemeBase = readFileSync(
  join(
    dirname(fileURLToPath(import.meta.url)),
    '../../../../core/src/db/pg/sql/0034_rename_legacy_theme_base.sql',
  ),
  'utf8',
);

// The temporary table shadows the real `configs`, which other tests share.
const migrate = async (body: unknown, key = 'openpeeps-community') => {
  const { db } = await allpeepDb();
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`CREATE TEMP TABLE configs (key text, body jsonb) ON COMMIT DROP`,
    );
    await tx.execute(
      sql`INSERT INTO configs VALUES (${key}, ${JSON.stringify(body)}::jsonb)`,
    );
    await tx.execute(sql.raw(renameThemeBase));
    const { rows } = (await tx.execute(
      sql`SELECT body FROM configs`,
    )) as unknown as { rows: { body: unknown }[] };
    return rows[0].body;
  });
};

const withBase = (base: string) => ({
  config: { info: { name: 'Club' }, theme: { base, colors: { a: '#123456' } } },
});

test.describe('0034_rename_legacy_theme_base', () => {
  for (const [from, to] of [
    ['AllPeepDark', 'OpenpeepsDark'],
    ['AllPeepLight', 'OpenpeepsLight'],
    ['OpenpeepsDark', 'OpenpeepsDark'],
    ['OpenpeepsLight', 'OpenpeepsLight'],
  ]) {
    test(`${from} is stored as ${to}, other fields are kept`, async () => {
      expect(await migrate(withBase(from))).toEqual(withBase(to));
    });
  }

  test('a config without a theme is unchanged', async () => {
    const body = { config: { info: { name: 'Club' } } };
    expect(await migrate(body)).toEqual(body);
  });

  test('other configs are unchanged', async () => {
    const body = withBase('AllPeepDark');
    expect(await migrate(body, 'openpeeps-core')).toEqual(body);
  });
});
