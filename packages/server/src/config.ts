/** Server configuration — reads from environment variables with sensible defaults. */
export const config = {
  port: Number(process.env.PORT ?? 3000),
  host: process.env.HOST ?? '127.0.0.1',
  /**
   * Database driver. Set DB_DRIVER=sqlite to use a local SQLite file
   * (no MySQL installation required). Defaults to 'mysql'.
   */
  dbDriver: (process.env.DB_DRIVER ?? 'mysql') as 'mysql' | 'sqlite',
  db: {
    host:     process.env.DB_HOST     ?? 'localhost',
    port:     Number(process.env.DB_PORT ?? 3306),
    user:     process.env.DB_USER     ?? 'mooo',
    password: process.env.DB_PASSWORD ?? 'mooo',
    database: process.env.DB_NAME     ?? 'mooo',
    /**
     * Path to the SQLite database file when DB_DRIVER=sqlite.
     * Defaults to 'mooo.db' in the current working directory.
     */
    sqliteFile: process.env.SQLITE_FILE ?? 'mooo.db',
  },
} as const;
