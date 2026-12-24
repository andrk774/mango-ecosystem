const {spawnSync}=require('node:child_process');
const {resolve}=require('node:path');
const db=new URL(process.env.TEST_DATABASE_URL||'postgres://localhost/');
if(!['localhost','127.0.0.1','[::1]'].includes(db.hostname)||!/^\/(mango_audit_\w+|\w+_test)$/.test(db.pathname)||![...db.searchParams.keys()].every(k=>k==='sslmode'))throw Error('Set TEST_DATABASE_URL for a disposable local database ending in _test');
const r=spawnSync('go',['test','-count=1','-v','./internal/mangodocs','-run','^TestCreateInSharedFolderPostgres$'],{cwd:resolve(__dirname,'..'),encoding:'utf8'});
if(r.error)throw r.error;
process.stdout.write(r.stdout);process.stderr.write(r.stderr);
if(r.status!==0||!/^--- PASS: TestCreateInSharedFolderPostgres /m.test(r.stdout))process.exitCode=1;
