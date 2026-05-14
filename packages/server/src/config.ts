/** Server configuration — reads from environment variables with sensible defaults. */
export const config = {
  port: Number(process.env.PORT ?? 3000),
  host: process.env.HOST ?? '127.0.0.1',
  db: {
    host:     process.env.DB_HOST     ?? 'localhost',
    port:     Number(process.env.DB_PORT ?? 3306),
    user:     process.env.DB_USER     ?? 'mooo',
    password: process.env.DB_PASSWORD ?? 'mooo',
    database: process.env.DB_NAME     ?? 'mooo',
  },
} as const;
