// 관리 명령(계획서 3.1절). 서버에서 직접 실행한다.
//   npm run admin -- seed "이름1" "이름2" [색1] [색2]
//   npm run admin -- reissue-code "이름"
//   npm run admin -- list-sessions
//   npm run admin -- revoke-session <세션 id>
import path from 'node:path';
import { eq } from 'drizzle-orm';
import { openDb } from './db/index.ts';
import { sessions, users } from './db/schema.ts';
import { env } from './env.ts';
import { reissueCode, seed } from './seed.ts';

const [command, ...args] = process.argv.slice(2);
const db = openDb(path.join(env.dataDir, 'app.db'));

switch (command) {
  case 'seed': {
    const [name1 = '사용자1', name2 = '사용자2', color1 = '#E8735A', color2 = '#3B7FA8'] = args;
    const created = seed(db, [{ name: name1, color: color1 }, { name: name2, color: color2 }]);
    console.log('사용자를 만들었습니다. 초대코드는 지금만 볼 수 있으니 각자에게 따로 전달하세요.\n');
    for (const u of created) console.log(`  ${u.name}: ${u.code}`);
    break;
  }
  case 'reissue-code': {
    const name = args[0];
    if (!name) throw new Error('사용자 이름을 적어 주세요.');
    console.log(`${name}의 새 초대코드: ${reissueCode(db, name)}`);
    console.log('기존 코드와 이 사용자의 로그인은 모두 무효가 됐습니다.');
    break;
  }
  case 'list-sessions': {
    const rows = db
      .select({ id: sessions.id, name: users.name, device: sessions.deviceLabel, lastUsedAt: sessions.lastUsedAt })
      .from(sessions)
      .innerJoin(users, eq(users.id, sessions.userId))
      .all();
    if (rows.length === 0) console.log('로그인한 기기가 없습니다.');
    for (const r of rows) {
      console.log(`${r.id}  ${r.name}  ${r.device}  마지막 사용 ${new Date(r.lastUsedAt).toISOString()}`);
    }
    break;
  }
  case 'revoke-session': {
    const id = args[0];
    if (!id) throw new Error('세션 id를 적어 주세요.');
    const result = db.delete(sessions).where(eq(sessions.id, id)).run();
    console.log(result.changes > 0 ? '세션을 끊었습니다.' : '그런 세션이 없습니다.');
    break;
  }
  default:
    console.log('명령: seed | reissue-code | list-sessions | revoke-session');
    process.exitCode = 1;
}
