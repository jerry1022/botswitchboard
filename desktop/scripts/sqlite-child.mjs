import { DatabaseSync } from 'node:sqlite';

const db = new DatabaseSync(':memory:');
db.exec('CREATE TABLE bots (id TEXT)');
const row = db.prepare('SELECT 1 AS ok').get();
if (!row || row.ok !== 1) process.exit(2);
console.log('sqlite-ok');
