export class DatabaseClosedError extends Error {
  constructor(message = 'SQLite database connection has already been closed.') {
    super(message);
    this.name = 'DatabaseClosedError';
  }
}

export class MigrationChecksumMismatchError extends Error {
  constructor(
    public readonly version: string,
    public readonly expectedChecksum: string,
    public readonly actualChecksum: string,
  ) {
    super(
      `Migration ${version} checksum mismatch: applied=${expectedChecksum}, file=${actualChecksum}. Never modify an already-applied migration.`,
    );
    this.name = 'MigrationChecksumMismatchError';
  }
}

export class MigrationExecutionError extends Error {
  constructor(
    public readonly version: string,
    message: string,
    public override readonly cause?: unknown,
  ) {
    super(`Migration ${version} failed: ${message}`);
    this.name = 'MigrationExecutionError';
  }
}

export class SeedSourceNotFoundError extends Error {
  constructor(public readonly missingPath: string) {
    super(`Required seed fixture not found at "${missingPath}". Check MOCK_ASSETS_DIR.`);
    this.name = 'SeedSourceNotFoundError';
  }
}
