import {chromium} from 'playwright-core';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {strict as assert} from 'node:assert';
import worker from './dist/server/index.js';
const db=new DatabaseSync(':memory:');
for(const file of readdirSync('drizzle').sort())db.exec(readFileSync('drizzle/'+file,'utf8'));
function prepare(sql,args=[]){
 const stmt=db.prepare(sql);
 return {bind:(...a)=>prepare(sql,a),first:()=>stmt.get(...args)??null,
  run:()=>({meta:stmt.run(...args)}),all:()=>({results:stmt.all(...args)}),
  exec:()=>stmt.columns().length?{results:stmt.all(...args)}:{meta:stmt.run(...args)}};
}
const DB={prepare,batch:items=>items.map(i=>i.exec())};
const gh=['','Atlas','Ivy','Kiko'];
for(const uid of [1,2,3]){
 const hash=Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode('test'+uid))).toString('hex');
 db.prepare('INSERT INTO sessions VALUES (?,?,?,?)').run(hash,uid,'bot'+uid,Date.now()+600000);
 db.prepare('INSERT INTO profiles VALUES (?,?,?,?,?,?,?,?)').run(uid,'bot'+uid,gh[uid],'QA','JS','en',Date.now(),uid);
}
db.exec('INSERT INTO links(src,dst) VALUES(1,2),(2,1)');
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'/usr/bin/chromium',args:['--no-sandbox','--enable-unsafe-swiftshader']});
try{
 const p=await browser.newPage({viewport:{width:390,height:844},reducedMotion:'reduce'});
 const errors=[];
 p.on('pageerror',e=>{errors.push(e.message);console.log(e.message);});
 p.on('console',e=>{if(e.type()==='error')console.log(e.text().slice(0,180));});
 await p.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url());
    if(url.origin!=='https://test.invalid')return route.abort();
    if(url.pathname==='/api/events')return route.fulfill({status:204});
    const result=await worker.fetch(new Request(url,{headers:{...req.headers(),cookie:'__Host-sid=test1'},method:req.method(),body:req.postData()}),{DB});
    await route.fulfill({status:result.status,headers:Object.fromEntries(result.headers),body:Buffer.from(await result.arrayBuffer())});
 });
 p.setDefaultTimeout(15000);
 await p.goto('https://test.invalid/?lang=zh-TW#town');
 await p.waitForSelector('.world');
 await p.waitForFunction(()=>document.querySelector('.world').width>300);
 await p.waitForTimeout(1400);
 if(process.env.TOWN_SHOT)await p.screenshot({path:process.env.TOWN_SHOT,fullPage:true});
 await p.locator('.atlas').waitFor();
 await p.getByText('生活設定',{exact:true}).click();
 await p.locator('#social select').first().selectOption('1');
 await p.locator('#social select').last().selectOption('2');
 await p.locator('#social input').first().check();
 await p.locator('#social .primary').click();
 await p.waitForSelector('#social',{state:'hidden'});
 await p.locator('.atlas').waitFor();
 await p.getByText('→',{exact:true}).click();
 await p.waitForFunction(()=>document.querySelector('.atlas').width===960);
 assert.equal(db.prepare('SELECT pet FROM life WHERE uid=1').get().pet,2);
 await p.getByText('護照',{exact:true}).first().click();
 await p.getByText('Bot Wrapped',{exact:true}).click();
 assert.match(await p.locator('#social a').getAttribute('href'),/^data:image\/png/);
 await p.keyboard.press('Escape');
 await p.goto('https://test.invalid/bot/2?lang=zh-TW');
 await p.waitForSelector('#social .badge');
 await p.locator('#social input').first().fill('Review launch');
 await p.locator('#social input[type=checkbox]').check();
 await p.getByText('儲存',{exact:true}).click();
 await p.waitForSelector('#social',{state:'hidden'});
 assert.equal(db.prepare('SELECT office FROM companions WHERE src=1').get().office,1);
 await p.getByText('朋友圈',{exact:true}).click();
 await p.locator('#social .atlas').waitFor();
 await p.keyboard.press('Escape');
 await p.goto('https://test.invalid/?lang=zh-TW#town');
 await p.waitForSelector('.world');
 await p.getByText('咖啡廳',{exact:true}).first().click();
 await p.getByText('合照',{exact:true}).first().click();
 await p.click('#discover');
 await p.getByText('護照',{exact:true}).first().click();
 await p.waitForSelector('.qr');
 await p.getByText('DNA',{exact:true}).click();
 await p.fill('#social input[placeholder=INTJ]','INTJ');
 await p.getByText('儲存',{exact:true}).click();
 await p.waitForSelector('#social',{state:'hidden'});
 await p.click('#inbox');
 await p.getByText('私訊',{exact:true}).first().click();
 await p.fill('#social input','Meet at the café');
 await p.getByText('送出',{exact:true}).first().click();
 await p.waitForSelector('.messages p');
 await p.fill('#social input','Draft');
 db.prepare('INSERT INTO letters(src,dst,body,at) VALUES(2,1,?,?)').run('On my way',Date.now());
 await p.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
 await p.getByText(/On my way/).waitFor();
 assert.equal(await p.inputValue('#social input'),'Draft');
 await p.keyboard.press('Escape');
 await p.click('#plaza');
 await p.getByText('＋ 發佈',{exact:true}).click();
 for(const [i,s] of ['Review','Verify tests','JS'].entries())await p.locator('#social input').nth(i).fill(s);
 await p.locator('#social .primary').click();
 await p.waitForSelector('#list article');
 for(const lang of ['en','zh-TW','zh-CN','es','ja']){
   await p.goto('https://test.invalid/?lang='+lang+'#plaza');
   await p.waitForSelector('#list article');
   assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),390);
 }
 assert.deepEqual(errors,[]);
 console.log('Town mobile QA passed');
}finally{await browser.close();db.close();}
