// Prisma 7: 연결 주소는 schema 가 아니라 여기서 읽는다. .env 는 자동으로 읽지 않으므로 DATABASE_URL 은 실행 환경에서 넘긴다.
// generate 처럼 DB가 필요 없는 명령도 돌도록 비어 있으면 빈 문자열을 둔다(env() 는 값이 없으면 예외).
import { defineConfig } from 'prisma/config';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations', seed: 'ts-node prisma/seed.ts' },
  datasource: { url: process.env.DATABASE_URL ?? '' },
});
