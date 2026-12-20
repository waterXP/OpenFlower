import * as mysql from 'mysql2/promise';
import { Logger } from '@nestjs/common';

export async function initDatabase() {
  const database = process.env.DB_DATABASE;
  if (!database || !/^[a-zA-Z0-9_]{1,64}$/.test(database)) {
    throw new Error('DB_DATABASE must contain 1-64 letters, digits or underscores.');
  }
  const conn = await mysql.createConnection({
    host: process.env.DB_HOST,
    user: process.env.DB_USER,
    password: process.env.DB_PASS,
    port: parseInt(process.env.DB_PORT),
  });
  try {
    const [rows] = await conn.query('SELECT SCHEMA_NAME FROM INFORMATION_SCHEMA.SCHEMATA WHERE SCHEMA_NAME = ?', [database]);
    if (Array.isArray(rows) && rows.length === 0) {
      await conn.query(`CREATE DATABASE IF NOT EXISTS ${mysql.escapeId(database)}`);
      Logger.log(`数据库创建成功[${database}]`);
    }
  } finally {
    await conn.end();
  }
}
