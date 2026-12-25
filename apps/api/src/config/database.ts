import { DataSourceOptions } from 'typeorm';
import { databaseSynchronizeEnabled } from './runtime-security';

function numberFromEnv(key: string, fallback: number): number {
  const value = Number(process.env[key]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

const config: DataSourceOptions = {
  type: 'mysql',
  port: parseInt(process.env.DB_PORT),
  host: process.env.DB_HOST,
  username: process.env.DB_USER,
  password: process.env.DB_PASS,
  database: process.env.DB_DATABASE,
  entities: [__dirname + '/../**/*.entity{.ts,.js}'],
  migrations: [__dirname + '/../migrations/!(*.spec){.ts,.js}'],
  logging: false,
  synchronize: databaseSynchronizeEnabled(),
  migrationsRun: process.env.NODE_ENV === 'production',
  charset: 'utf8mb4',
  // timezone: 'Z',
  timezone: '+08:00',
  extra: {
    connectionLimit: numberFromEnv('MYSQL_CONNECTION_LIMIT', 17),
    connectTimeout: numberFromEnv('MYSQL_CONNECT_TIMEOUT', 10000),
    waitForConnections: true,
    queueLimit: numberFromEnv('MYSQL_QUEUE_LIMIT', 500),
    enableKeepAlive: true,
    keepAliveInitialDelay: 0,
  },
  maxQueryExecutionTime: numberFromEnv('MYSQL_SLOW_QUERY_MS', 1000),
};
export default config;
