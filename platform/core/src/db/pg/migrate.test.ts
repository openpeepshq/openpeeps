import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const execute = vi.fn();
const transaction = vi.fn();
const resetPostgresSchemas = vi.fn();
const logMock = {
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
  fatal: vi.fn(),
  debug: vi.fn(),
};

const sqlFolder = join(dirname(fileURLToPath(import.meta.url)), 'sql');

vi.mock('./client', () => ({
  pgDb: () => ({ execute, transaction }),
  resetPostgresSchemas: (...args: unknown[]) => resetPostgresSchemas(...args),
}));

vi.mock('../../log', () => ({ logger: vi.fn(() => logMock) }));

const {
  applyMigrationsFrom,
  assertSchemaReady,
  getFirstSchemaVersion,
  getLatestSchemaVersion,
  LEGACY_POSTGRES_BACKUP_SCHEMA_VERSION,
  listSchemaVersions,
  migrateToSchemaVersion,
  resolveRestoreSchemaVersion,
  runMigrations,
} = await import('./migrate');

const sqlText = (statement: unknown): string => {
  if (!statement || typeof statement !== 'object') {
    return String(statement);
  }
  const chunks = (statement as { queryChunks?: { value?: string[] }[] })
    .queryChunks;
  if (!Array.isArray(chunks)) {
    return String(statement);
  }
  return chunks
    .map((chunk) => (Array.isArray(chunk.value) ? chunk.value.join('') : ''))
    .join('');
};

const journalEntries = (): { tag: string; when: number }[] => {
  const journal = JSON.parse(
    readFileSync(join(sqlFolder, 'meta', '_journal.json'), 'utf8'),
  ) as { entries: { tag: string; when: number }[] };
  return journal.entries;
};

const hashOf = (tag: string): string =>
  createHash('sha256')
    .update(readFileSync(join(sqlFolder, `${tag}.sql`), 'utf8'))
    .digest('hex');

const executedSql = (): string[] =>
  execute.mock.calls.map((call) => sqlText(call[0]));

type MigrationPhase = {
  /**
   * Journal probe (`SELECT hash FROM …`) before every attempt. The default
   * returns a drifted hash for the journal's first entry, which keeps that
   * migration pending on every attempt — the setup that forces a conflicting
   * re-apply.
   */
  appliedHashes?: () => { rows: unknown };
  /**
   * App-table probe (`to_regclass`), phase-differentiated so a run can start
   * with a missing table (forcing resetAndMigrate) and end with all tables
   * present (letting the run complete).
   */
  appTables: (
    phase: 'pre-reset' | 'post-reset',
    statement: string,
  ) => {
    rows: unknown;
  };
  /** Row-existence probe (`SELECT 1 FROM …`) inside postgresHasAppData. */
  appData?: (statement: string) => { rows: unknown };
  /**
   * Statement executed inside a migration's transaction, phase-differentiated:
   * a throw records that migration as skipped for the phase it ran in.
   */
  apply?: (
    phase: 'pre-reset' | 'post-reset',
    statement: string,
  ) => Promise<unknown>;
};

/**
 * Parameterized `execute` mock shared by the runMigrations phase tests:
 * journal hash probe → app-table probe → row-existence probe → migration
 * statements, with `resetDone` tracking which phase (pre/post-reset) a
 * statement belongs to. Tests that call `execute.mockReset()` themselves must
 * re-run this helper afterwards — a reset drops its implementation.
 */
const mockMigrationsRun = (config: MigrationPhase): void => {
  let resetDone = false;
  execute.mockImplementation(async (statement: unknown) => {
    const text = sqlText(statement);
    const phase = (resetDone ? 'post-reset' : 'pre-reset') as
      | 'pre-reset'
      | 'post-reset';
    if (text.includes('SELECT hash FROM')) {
      return config.appliedHashes?.() ?? { rows: [] };
    }
    if (text.includes('to_regclass')) {
      return config.appTables(phase, text);
    }
    if (text.includes('SELECT 1 FROM')) {
      return config.appData?.(text) ?? { rows: [] };
    }
    return config.apply?.(phase, text) ?? { rows: [] };
  });
  resetPostgresSchemas.mockImplementation(async () => {
    resetDone = true;
  });
};

/** Build a journal + sql folder subset containing only the given tags. */
const buildSubsetFolder = (tags: string[]): string => {
  const folder = mkdtempSync(join(tmpdir(), 'op-migrate-test-'));
  mkdirSync(join(folder, 'meta'));
  const journal = JSON.parse(
    readFileSync(join(sqlFolder, 'meta', '_journal.json'), 'utf8'),
  );
  journal.entries = journal.entries.filter((e: { tag: string }) =>
    tags.includes(e.tag),
  );
  writeFileSync(
    join(folder, 'meta', '_journal.json'),
    JSON.stringify(journal, null, 2),
  );
  for (const tag of tags) {
    writeFileSync(
      join(folder, `${tag}.sql`),
      readFileSync(join(sqlFolder, `${tag}.sql`), 'utf8'),
    );
  }
  return folder;
};

describe('schema version helpers', () => {
  it('lists journal tags in order', () => {
    const tags = listSchemaVersions();
    expect(tags.length).toBeGreaterThan(0);
    expect(tags[0]).toMatch(/^0000_/);
    expect(getFirstSchemaVersion()).toBe(tags[0]);
    expect(getLatestSchemaVersion()).toBe(tags[tags.length - 1]);
  });

  it('keeps journal when timestamps strictly increasing', () => {
    // Journal hygiene: `when` should stay monotonic so tooling that sorts by
    // it behaves. The migrator itself no longer relies on this — it matches
    // applied migrations by hash — but a non-monotonic journal was the setup
    // that made the old timestamp rule skip migrations forever.
    const journal = journalEntries();
    for (let i = 1; i < journal.length; i++) {
      const prev = journal[i - 1]!;
      const next = journal[i]!;
      expect(
        next.when,
        `${next.tag} when (${next.when}) must be > ${prev.tag} (${prev.when})`,
      ).toBeGreaterThan(prev.when);
    }
  });

  it('keeps the snapshot chain linear (no forks after rebase)', () => {
    // drizzle-kit reads the LATEST snapshot to diff against the current
    // schema. If two snapshots both claimed the same `prevId` (a fork), the
    // latest one would not know about the table the earlier branch created,
    // and a future migration could regenerate/drop it. So for every pair of
    // consecutive journal entries that both have a snapshot, the later one's
    // `prevId` must equal the earlier one's `id`.
    const all = JSON.parse(
      readFileSync(join(sqlFolder, 'meta', '_journal.json'), 'utf8'),
    ) as { entries: { idx: number; tag: string }[] };

    const snapshotPath = (idx: number) =>
      join(sqlFolder, `meta/${String(idx).padStart(4, '0')}_snapshot.json`);

    const withSnapshots = all.entries.filter((e) =>
      existsSync(snapshotPath(e.idx)),
    );

    for (let i = 1; i < withSnapshots.length; i++) {
      const prev = JSON.parse(
        readFileSync(snapshotPath(withSnapshots[i - 1]!.idx), 'utf8'),
      ) as { id: string };
      const next = JSON.parse(
        readFileSync(snapshotPath(withSnapshots[i]!.idx), 'utf8'),
      ) as { id: string; prevId: string; tables: Record<string, unknown> };
      expect(
        next.prevId,
        `${withSnapshots[i]!.tag} must be a child of ${withSnapshots[i - 1]!.tag}`,
      ).toBe(prev.id);
    }

    // The latest snapshot must carry every table an earlier snapshot in the
    // chain introduced (here: `audit_logs` from 0020), not just its own diff.
    const latest = JSON.parse(
      readFileSync(
        snapshotPath(withSnapshots[withSnapshots.length - 1]!.idx),
        'utf8',
      ),
    ) as { tables: Record<string, unknown> };
    expect(latest.tables).toHaveProperty('public.audit_logs');
  });

  it('resolves restore targets for postgres backups', () => {
    expect(resolveRestoreSchemaVersion()).toBe(
      LEGACY_POSTGRES_BACKUP_SCHEMA_VERSION,
    );
    expect(LEGACY_POSTGRES_BACKUP_SCHEMA_VERSION).toBe('0007_shallow_oracle');
    expect(resolveRestoreSchemaVersion(getLatestSchemaVersion())).toBe(
      getLatestSchemaVersion(),
    );
  });

  it('rejects unknown postgres schemaVersion tags', () => {
    expect(() => resolveRestoreSchemaVersion('9999_does_not_exist')).toThrow(
      /Unknown Postgres schema version/,
    );
  });

  it('makes last_activity_at schema changes retry-safe', () => {
    const sql = readFileSync(
      join(sqlFolder, '0012_posts_last_activity_at.sql'),
      'utf8',
    );
    expect(sql).toContain('ADD COLUMN IF NOT EXISTS "last_activity_at"');
    expect(sql).toContain(
      'CREATE INDEX IF NOT EXISTS "posts_last_activity_id_idx"',
    );
  });

  it('creates the unique directed blocks edge', () => {
    const sql = readFileSync(
      join(sqlFolder, '0013_add_blocks_edge.sql'),
      'utf8',
    );
    expect(sql).toContain('CREATE TABLE "blocks"');
    expect(sql).toContain('CREATE UNIQUE INDEX "blocks_from_to_unique"');
  });
});

describe('applyMigrationsFrom', () => {
  beforeEach(() => {
    execute.mockReset();
    transaction.mockReset();
    // Run the transaction body against the same execute mock.
    transaction.mockImplementation(
      async (fn: (tx: { execute: typeof execute }) => Promise<unknown>) =>
        fn({ execute }),
    );
  });

  it('applies migrations whose journal `when` predates an applied row', async () => {
    // Regression: the fleet journal had 0022 applied with a created_at newer
    // than 0019/0020/0021, so drizzle-orm's timestamp rule skipped them
    // forever while the journal reported "migrations complete". Pending
    // detection must be by hash, not by `when` vs. the latest created_at.
    execute.mockImplementation(async (statement: unknown) => {
      const text = sqlText(statement);
      if (text.includes('SELECT hash FROM')) {
        // Simulate a DB whose newest applied row is 0022 (newer when than
        // 0019/0020/0021, exactly the fleet state before the repair).
        return { rows: [{ hash: hashOf('0022_add_article_slug_indexes') }] };
      }
      return { rows: [] };
    });

    await applyMigrationsFrom(
      buildSubsetFolder([
        '0019_posts_published_at',
        '0020_add_audit_logs',
        '0021_jam_occurrence_recurrence_id',
        '0022_add_article_slug_indexes',
      ]),
    );

    const all = executedSql().join('\n');
    // The previously-skipped migrations must have been applied.
    expect(all).toContain('"published_at"'); // 0019
    expect(all).toContain('"audit_logs"'); // 0020
    expect(all).toContain('"recurrence_id"'); // 0021
    // The already-applied 0022 must NOT be re-run.
    expect(all).not.toContain(hashOf('0022_add_article_slug_indexes'));
    // A journal row must be recorded for each applied migration.
    expect(all).toContain(hashOf('0019_posts_published_at'));
    expect(all).toContain(hashOf('0020_add_audit_logs'));
    expect(all).toContain(hashOf('0021_jam_occurrence_recurrence_id'));
  });

  it('is a no-op when every migration is already applied', async () => {
    const folder = buildSubsetFolder([
      '0019_posts_published_at',
      '0022_add_article_slug_indexes',
    ]);
    const allHashes = journalEntries()
      .filter((e) =>
        ['0019_posts_published_at', '0022_add_article_slug_indexes'].includes(
          e.tag,
        ),
      )
      .map((e) => hashOf(e.tag));
    execute.mockImplementation(async (statement: unknown) => {
      const text = sqlText(statement);
      if (text.includes('SELECT hash FROM')) {
        return { rows: allHashes.map((hash) => ({ hash })) };
      }
      return { rows: [] };
    });

    const report = await applyMigrationsFrom(folder);

    expect(transaction).not.toHaveBeenCalled();
    const all = executedSql().join('\n');
    expect(all).not.toContain('INSERT INTO "drizzle"."__drizzle_migrations"');
    expect(report.applied).toEqual([]);
    expect(report.skipped).toEqual([]);
  });

  it('applies a fresh DB migration-by-migration, each in its own transaction', async () => {
    const tags = ['0019_posts_published_at', '0022_add_article_slug_indexes'];
    execute.mockImplementation(async () => ({ rows: [] }));

    await applyMigrationsFrom(buildSubsetFolder(tags));

    expect(transaction).toHaveBeenCalledTimes(tags.length);
    const inserts = executedSql().filter((s) =>
      s.includes('INSERT INTO "drizzle"."__drizzle_migrations"'),
    );
    expect(inserts.length).toBe(tags.length);
    for (const tag of tags) {
      expect(inserts.some((s) => s.includes(hashOf(tag)))).toBe(true);
    }
  });

  it('resumes after a mid-run failure, re-applying only the remaining migrations', async () => {
    const tags = [
      '0019_posts_published_at',
      '0020_add_audit_logs',
      '0022_add_article_slug_indexes',
    ];
    const hashes = tags.map(hashOf);
    const folder = buildSubsetFolder(tags);
    // Stateful journal: hash rows accumulate as each migration's INSERT runs,
    // so a re-run sees exactly what the crashed run committed.
    const applied: string[] = [];
    const statefulExecute = async (statement: unknown) => {
      const text = sqlText(statement);
      if (text.includes('SELECT hash FROM')) {
        return { rows: applied.map((hash) => ({ hash })) };
      }
      if (text.includes('INSERT INTO "drizzle"."__drizzle_migrations"')) {
        applied.push(hashes.find((hash) => text.includes(hash))!);
      }
      return { rows: [] };
    };

    // First run: 0019/0020 commit; the run fails inside 0022's transaction
    // (its journal row is rolled back with the statements). The failure is
    // reported, not fatal.
    execute.mockImplementation(async (statement: unknown) => {
      const text = sqlText(statement);
      if (text.includes('posts_slug_profile_unique')) {
        throw new Error('simulated crash');
      }
      return statefulExecute(statement);
    });
    const firstReport = await applyMigrationsFrom(folder);
    expect(firstReport.applied).toEqual([
      '0019_posts_published_at',
      '0020_add_audit_logs',
    ]);
    expect(firstReport.skipped.map((failure) => failure.tag)).toEqual([
      '0022_add_article_slug_indexes',
    ]);
    expect(applied).toEqual([hashes[0], hashes[1]]);

    // Second run: only 0022 is pending, and neither 0019 nor 0020 may re-run.
    let secondRunSql = '';
    execute.mockImplementation(async (statement: unknown) => {
      const text = sqlText(statement);
      if (text.includes('"published_at"') || text.includes('"audit_logs"')) {
        throw new Error('already-applied migration was re-run');
      }
      secondRunSql += text;
      return statefulExecute(statement);
    });
    await applyMigrationsFrom(folder);

    expect(applied).toEqual(hashes);
    expect(secondRunSql).toContain('posts_slug_profile_unique');
  });

  it('applies the remaining migrations after a failed re-apply (content drift)', async () => {
    // A database migrated with older file content: its journal carries a
    // stale hash matching no current file, so the drifted entry is pending
    // again and its re-apply conflicts. That failure must not strand the
    // migrations after it.
    const folder = buildSubsetFolder([
      '0019_posts_published_at',
      '0020_add_audit_logs',
      '0022_add_article_slug_indexes',
    ]);
    execute.mockImplementation(async (statement: unknown) => {
      const text = sqlText(statement);
      if (text.includes('SELECT hash FROM')) {
        // Every recorded row is stale: none matches a current file, so all
        // three entries are pending again.
        return { rows: [{ hash: 'stale-hash-from-older-file-content' }] };
      }
      if (text.includes('"published_at"')) {
        throw Object.assign(new Error('column already exists'), {
          code: '42701',
        });
      }
      return { rows: [] };
    });

    const report = await applyMigrationsFrom(folder);

    expect(report.skipped.map((failure) => failure.tag)).toEqual([
      '0019_posts_published_at',
    ]);
    expect(report.applied).toEqual([
      '0020_add_audit_logs',
      '0022_add_article_slug_indexes',
    ]);
    const inserts = executedSql().filter((s) =>
      s.includes('INSERT INTO "drizzle"."__drizzle_migrations"'),
    );
    expect(inserts).toHaveLength(2);
  });
});

describe('assertSchemaReady', () => {
  beforeEach(() => {
    execute.mockReset();
    resetPostgresSchemas.mockReset();
    transaction.mockReset();
  });

  it('passes when every app table exists', async () => {
    execute.mockImplementation(async (statement: unknown) => {
      const text = sqlText(statement);
      if (text.includes('to_regclass')) {
        const table = /public\.(\w+)/.exec(text)?.[1] ?? 'unknown';
        return { rows: [{ regclass: `public.${table}` }] };
      }
      return { rows: [] };
    });

    await expect(assertSchemaReady()).resolves.toBeUndefined();
  });

  it('fails when any app table is missing', async () => {
    execute.mockImplementation(async (statement: unknown) => {
      const text = sqlText(statement);
      if (text.includes('to_regclass')) {
        if (text.includes('public.accounts')) {
          return { rows: [{ regclass: null }] };
        }
        return { rows: [{ regclass: 'public.x' }] };
      }
      return { rows: [] };
    });

    await expect(assertSchemaReady()).rejects.toThrow(
      /schema incomplete.*accounts/i,
    );
  });
});

describe('runMigrations', () => {
  beforeEach(() => {
    execute.mockReset();
    resetPostgresSchemas.mockReset().mockResolvedValue(undefined);
    logMock.info.mockClear();
    logMock.warn.mockClear();
    logMock.error.mockClear();
    logMock.debug.mockClear();
    transaction.mockReset();
    transaction.mockImplementation(
      async (fn: (tx: { execute: typeof execute }) => Promise<unknown>) =>
        fn({ execute }),
    );
  });

  it('refuses DROP SCHEMA heal when application data exists', async () => {
    execute.mockImplementation(async (statement: unknown) => {
      const text = sqlText(statement);
      if (text.includes('to_regclass')) {
        // Simulate a half-applied schema: accounts missing, profiles present.
        if (text.includes('public.accounts')) {
          return { rows: [{ regclass: null }] };
        }
        return { rows: [{ regclass: 'public.profiles' }] };
      }
      if (text.includes('SELECT 1 FROM')) {
        if (text.includes('"profiles"')) {
          return { rows: [{ n: '1' }] };
        }
        return { rows: [] };
      }
      return { rows: [] };
    });

    await expect(runMigrations()).rejects.toThrow(/refusing to DROP SCHEMA/);
    expect(resetPostgresSchemas).not.toHaveBeenCalled();
  });

  it('heals empty incomplete schema by resetting', async () => {
    let healed = false;

    execute.mockImplementation(async (statement: unknown) => {
      const text = sqlText(statement);
      if (text.includes('to_regclass')) {
        if (!healed && text.includes('public.accounts')) {
          return { rows: [{ regclass: null }] };
        }
        const table = /public\.(\w+)/.exec(text)?.[1] ?? 'unknown';
        return { rows: [{ regclass: `public.${table}` }] };
      }
      if (text.includes('SELECT 1 FROM')) {
        return { rows: [] };
      }
      return { rows: [] };
    });

    resetPostgresSchemas.mockImplementation(async () => {
      healed = true;
    });

    const report = await runMigrations();
    expect(resetPostgresSchemas).toHaveBeenCalledOnce();
    expect(report.applied.length).toBeGreaterThan(0);
    expect(report.skipped).toEqual([]);
  });

  it('continues when duplicate_column fires but app tables exist', async () => {
    execute.mockImplementation(async (statement: unknown) => {
      const text = sqlText(statement);
      // Simulate the migrate applied-hash read hitting a schema conflict.
      if (text.includes('SELECT hash FROM')) {
        throw Object.assign(new Error('column already exists'), {
          cause: { code: '42701' },
        });
      }
      if (text.includes('to_regclass')) {
        const table = /public\.(\w+)/.exec(text)?.[1] ?? 'unknown';
        return { rows: [{ regclass: `public.${table}` }] };
      }
      return { rows: [] };
    });

    const report = await runMigrations();
    expect(resetPostgresSchemas).not.toHaveBeenCalled();
    expect(report.skipped).toEqual([]);
  });

  it('applies migrations stranded behind a conflicting re-apply', async () => {
    // The staging-w2 shape: one stale journal row (content drifted since the
    // database was last migrated) plus missing rows for 0019 and 0022. 0019
    // is first in journal order and its re-apply conflicts; the old runner
    // died there, reported "migrations complete", and 0022 never ran. The
    // new runner must apply 0022.
    const stranded = [
      '0019_posts_published_at',
      '0022_add_article_slug_indexes',
    ];
    execute.mockImplementation(async (statement: unknown) => {
      const text = sqlText(statement);
      if (text.includes('SELECT hash FROM')) {
        return {
          rows: [
            { hash: 'stale-hash-from-older-file-content' },
            ...journalEntries()
              .filter((entry) => !stranded.includes(entry.tag))
              .map((entry) => ({ hash: hashOf(entry.tag) })),
          ],
        };
      }
      if (text.includes('"published_at"')) {
        throw Object.assign(new Error('column already exists'), {
          code: '42701',
        });
      }
      if (text.includes('to_regclass')) {
        const table = /public\.(\w+)/.exec(text)?.[1] ?? 'unknown';
        return { rows: [{ regclass: `public.${table}` }] };
      }
      return { rows: [] };
    });

    const report = await runMigrations();
    expect(
      executedSql().some((s) => s.includes('posts_slug_profile_unique')),
    ).toBe(true);
    expect(resetPostgresSchemas).not.toHaveBeenCalled();
    expect(report.applied).toEqual(['0022_add_article_slug_indexes']);
    expect(report.skipped.map((failure) => failure.tag)).toEqual([
      '0019_posts_published_at',
    ]);
  });

  it('reports the post-reset retry, not the pre-reset attempt', async () => {
    // Regression (review of PR #2417, suggestion 1): after a successful
    // reset-and-remigrate, the pre-reset attempt's skipped list must not
    // leak into the final report/warning. The pre-reset run here fails 0019
    // (its drifted re-apply conflicts) and leaves app tables missing, so
    // runMigrations resets; the retry applies everything — including 0019.
    // The report the run returns (and warns from) must be the retry's.
    let resetSawPublishedAt = false;
    mockMigrationsRun({
      appliedHashes: () => ({
        // Drifted journal row → the full journal is pending on every attempt.
        rows: [{ hash: 'stale-hash-from-older-file-content' }],
      }),
      appTables: (phase, text) => ({
        rows: [
          {
            regclass:
              phase === 'pre-reset' && text.includes('public.accounts')
                ? null
                : (text.match(/public\.(\w+)/)?.[1] ?? 'unknown'),
          },
        ],
      }),
      apply: (phase, text) => {
        if (text.includes('"published_at"')) {
          if (phase === 'pre-reset') {
            // Pre-reset: 0019's re-apply conflicts.
            throw Object.assign(new Error('column already exists'), {
              code: '42701',
            });
          }
          resetSawPublishedAt = true;
        }
        return { rows: [] };
      },
    });

    const report = await runMigrations();
    expect(resetPostgresSchemas).toHaveBeenCalledOnce();
    expect(resetSawPublishedAt).toBe(true);
    // The retry re-applied the entire journal, including 0019 which failed
    // before the reset — the reported run is a complete migration set.
    expect(report.applied).toEqual(journalEntries().map((entry) => entry.tag));
    expect(report.skipped).toEqual([]);
  });

  it('reports the post-reset retry when it fails a different migration', async () => {
    // The complementary shape: pre-reset 0019 conflicts and the retry fails
    // 0020 instead. The final report must name the retry's failure (0020),
    // not the pre-reset attempt's (0019), and must show 0019 as applied.
    mockMigrationsRun({
      appliedHashes: () => ({
        // Drifted journal row → the full journal is pending on every attempt.
        rows: [{ hash: 'stale-hash-from-older-file-content' }],
      }),
      appTables: (phase, text) => ({
        rows: [
          {
            regclass:
              phase === 'pre-reset' && text.includes('public.accounts')
                ? null
                : (text.match(/public\.(\w+)/)?.[1] ?? 'unknown'),
          },
        ],
      }),
      apply: (phase, text) => {
        if (phase === 'pre-reset' && text.includes('"published_at"')) {
          // Pre-reset: 0019's re-apply conflicts.
          throw Object.assign(new Error('column already exists'), {
            code: '42701',
          });
        }
        if (phase === 'post-reset' && text.includes('"audit_logs"')) {
          // Post-reset: 0020 fails where the earlier attempt saw it succeed.
          throw Object.assign(new Error('relation already exists'), {
            code: '42P07',
          });
        }
        return { rows: [] };
      },
    });

    const report = await runMigrations();
    expect(resetPostgresSchemas).toHaveBeenCalledOnce();
    expect(report.skipped.map((failure) => failure.tag)).toEqual([
      '0020_add_audit_logs',
    ]);
    expect(report.applied).toContain('0019_posts_published_at');
    expect(report.applied).not.toContain('0020_add_audit_logs');
    // The final log is what operators see: one warning, naming the retry's
    // failure only, and no false "complete".
    const skipWarning =
      'Postgres migration run finished with unapplied migrations: %s';
    expect(
      logMock.warn.mock.calls.filter(([message]) => message === skipWarning),
    ).toEqual([[skipWarning, '0020_add_audit_logs']]);
    expect(logMock.info).not.toHaveBeenCalledWith(
      'Postgres migrations complete',
    );
  });
});

describe('migrateToSchemaVersion', () => {
  beforeEach(() => {
    execute.mockReset();
    transaction.mockReset();
    transaction.mockImplementation(
      async (fn: (tx: { execute: typeof execute }) => Promise<unknown>) =>
        fn({ execute }),
    );
  });

  it('fails the restore when a migration in the target range fails', async () => {
    execute.mockImplementation(async (statement: unknown) => {
      const text = sqlText(statement);
      if (text.includes('SELECT hash FROM')) {
        return { rows: [] };
      }
      if (text.includes('"published_at"')) {
        throw new Error('simulated restore failure');
      }
      return { rows: [] };
    });

    await expect(migrateToSchemaVersion('0020_add_audit_logs')).rejects.toThrow(
      /failed to apply: 0019_posts_published_at/,
    );
    // The migration after the failure was still attempted before the abort.
    expect(executedSql().some((s) => s.includes('"audit_logs"'))).toBe(true);
  });
});

describe('migrate command wiring', () => {
  it('start.sh exposes migrate → bootMigrate.js', () => {
    const startSh = join(
      dirname(fileURLToPath(import.meta.url)),
      '../../../../../docker/prod/start.sh',
    );
    const contents = readFileSync(startSh, 'utf8');
    expect(contents).toMatch(/migrate\)/);
    expect(contents).toMatch(/bootMigrate\.js/);
  });

  it('bootMigrate entry reuses initDb', () => {
    const bootMigrate = join(
      dirname(fileURLToPath(import.meta.url)),
      '../bootMigrate.ts',
    );
    const contents = readFileSync(bootMigrate, 'utf8');
    expect(contents).toMatch(/initDb/);
    expect(contents).toMatch(/closePostgres/);
  });
});
