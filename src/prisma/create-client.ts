import { availableParallelism } from 'node:os';
import { PrismaMariaDb } from '@prisma/adapter-mariadb';
import { PrismaClient } from '@prisma/client';

// Prisma 7 부터 PrismaClient 는 드라이버 어댑터가 있어야 만들어진다(MySQL 은 @prisma/adapter-mariadb).
// 기존 mysql:// 주소와 Prisma 6 풀 기본값(연결 수 CPU*2+1, 연결 5초, 유휴 300초, 대기 10초)을 그대로 유지한다.
// 주소에 Prisma 6 형식 connection_limit·pool_timeout·connect_timeout·socket_timeout(초)이 있으면 mariadb 옵션으로 옮긴다.
const PRISMA6_PARAMS: Record<string, [string, number]> = {
  connection_limit: ['connectionLimit', 1],
  pool_timeout: ['acquireTimeout', 1000],
  connect_timeout: ['connectTimeout', 1000],
  socket_timeout: ['socketTimeout', 1000],
};

export function prismaAdapter(databaseUrl = process.env.DATABASE_URL): PrismaMariaDb {
  if (!databaseUrl) throw new Error('DATABASE_URL is not set');
  const url = new URL(databaseUrl);
  const options: Record<string, number> = { connectionLimit: availableParallelism() * 2 + 1, connectTimeout: 5000, idleTimeout: 300 };
  for (const [name, [option, scale]] of Object.entries(PRISMA6_PARAMS)) {
    const value = url.searchParams.get(name);
    if (value === null) continue;
    url.searchParams.delete(name);
    options[option] = Number(value) * scale;
  }
  for (const [option, value] of Object.entries(options)) if (!url.searchParams.has(option)) url.searchParams.set(option, String(value));
  return new PrismaMariaDb(url.toString());
}

export function createPrismaClient(databaseUrl?: string): PrismaClient {
  return new PrismaClient({ adapter: prismaAdapter(databaseUrl) });
}
