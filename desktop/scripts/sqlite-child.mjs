import { DatabaseSync } from 'node:sqlite';

const db = new DatabaseSync(':memory:');
db.exec('CREATE TABLE bots (id TEXT)');
const row = db.prepare('SELECT 1 AS ok').get();
db.close();
if (!row || row.ok !== 1) process.exit(2);
process.stdout.write('sqlite-ok\n', () => {
  process.exit(0);
});
