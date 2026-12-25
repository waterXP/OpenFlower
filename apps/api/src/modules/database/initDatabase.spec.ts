import * as mysql from 'mysql2/promise';
import { initDatabase } from './initDatabase';

jest.mock('mysql2/promise', () => ({ createConnection: jest.fn(), escapeId: (name: string) => '`' + name + '`' }));

describe('database bootstrap', () => {
  const original = process.env;
  beforeEach(() => { process.env = { ...original, DB_DATABASE: 'openflower_test' }; jest.clearAllMocks(); });
  afterEach(() => { process.env = original; });

  it('awaits initialization and closes the connection', async () => {
    const connection = { query: jest.fn().mockResolvedValue([[]]), end: jest.fn() };
    (mysql.createConnection as jest.Mock).mockResolvedValue(connection);
    await initDatabase();
    expect(connection.query).toHaveBeenNthCalledWith(1, expect.stringContaining('SCHEMA_NAME = ?'), ['openflower_test']);
    expect(connection.query).toHaveBeenNthCalledWith(2, 'CREATE DATABASE IF NOT EXISTS `openflower_test`');
    expect(connection.end).toHaveBeenCalledTimes(1);
  });

  it('only queries metadata when the named database already exists', async () => {
    const connection = { query: jest.fn().mockResolvedValue([[{ SCHEMA_NAME: 'openflower_test' }]]), end: jest.fn() };
    (mysql.createConnection as jest.Mock).mockResolvedValue(connection);
    await initDatabase();
    expect(connection.query).toHaveBeenCalledTimes(1);
    expect(connection.query).toHaveBeenCalledWith(expect.stringContaining('SCHEMA_NAME = ?'), ['openflower_test']);
    expect(connection.end).toHaveBeenCalledTimes(1);
  });

  it('fails startup and closes the connection on SQL errors', async () => {
    const connection = { query: jest.fn().mockRejectedValue(new Error('database unavailable')), end: jest.fn() };
    (mysql.createConnection as jest.Mock).mockResolvedValue(connection);
    await expect(initDatabase()).rejects.toThrow('database unavailable');
    expect(connection.end).toHaveBeenCalledTimes(1);
  });

  it.each(['db`;DROP DATABASE db;--', '', 'a'.repeat(65)])('rejects invalid database identifier %s before connecting', async (name) => {
    process.env.DB_DATABASE = name;
    await expect(initDatabase()).rejects.toThrow('DB_DATABASE');
    expect(mysql.createConnection).not.toHaveBeenCalled();
  });
});
