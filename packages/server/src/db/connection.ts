import mysql from 'mysql2/promise';
import { config } from '../config.js';

/**
 * Shared mysql2 connection pool.
 * Import `pool` and call pool.execute() / pool.query() directly.
 */
export const pool = mysql.createPool({
  host:     config.db.host,
  port:     config.db.port,
  user:     config.db.user,
  password: config.db.password,
  database: config.db.database,
  waitForConnections: true,
  connectionLimit: 10,
});
