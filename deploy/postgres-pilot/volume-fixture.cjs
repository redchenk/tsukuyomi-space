'use strict';

// Generates only synthetic accounts, conversations and money operations on the pilot.
const fs = require('node:fs');
const crypto = require('node:crypto');
const Database = require('better-sqlite3');
const {BillingLedger} = require('../../backend/services/site-wallet-ledger');
const dir='/fixtures';
const dest=dir+'/volume.sqlite';
const file=dir+'/volume-building-'+process.pid+'.sqlite';
if (fs.existsSync(dest)) throw new Error('Synthetic volume fixture already exists');
fs.copyFileSync(dir+'/bootstrap.sqlite',file,fs.constants.COPYFILE_EXCL);
const db=new Database(file);
db.pragma('journal_mode=DELETE');
db.pragma('foreign_keys=ON');
const ledger=new BillingLedger(db);
const seed=db.transaction(()=>{
    const user=db.prepare('INSERT INTO users(id,username,email,password_hash) VALUES(?,?,?,?)');
    const article=db.prepare('INSERT INTO articles(title,slug,content,author_id) VALUES(?,?,?,?)');
    const msg=db.prepare('INSERT INTO room_chat_messages(id,user_id,turn_id,role,content,created_at) VALUES(?,?,?,?,?,?)');
    const stat=db.prepare("INSERT INTO stats(event_type,event_data,visitor_key,visit_day) VALUES('view',?,?,?)");
    const uid=i=>'fixture-user-'+i;
    for(let i=0;i<3334;i++) user.run(uid(i),'fixture-'+i,'fixture-'+i+'@example.invalid','login-disabled');
    for(let i=0;i<310;i++) article.run('试点文章 '+i,'fixture-'+i,'离线验证内容 '+i,uid(i));
    const text='仅供数据库试点｜并发、历史顺序、跨日、精度。'.repeat(145);
    for(let i=0;i<34458;i++) msg.run('fixture-msg-'+i,uid(Math.floor(i/2)%3334),'turn-'+Math.floor(i/2),i%2?'assistant':'user',text+' '+i,'2026-12-01 00:00:00');
    for(let i=0;i<48615;i++) stat.run('{"fixture":true}','visitor:fixture-'+i,'2026-12-01');
    for(let i=0;i<406;i++){
        ledger.createWallet({user_id:uid(i),currency:'CNY'});
        ledger.creditVerifiedEvent({verified:true,source_id:'fixture',order_id:'order-'+i,event_id:'event-'+i,user_id:uid(i),currency:'CNY',money_atoms:i===0?'9007199254740993':'1000000000'});
    }
    const pricing_snapshot={id:'fixture-voice',currency:'CNY',unit:'voice',unit_price_money_atoms:'5000'};
    for(let i=0;i<7074;i++){
        const request_id='req_fixture_'+i;
        const request_fingerprint=crypto.createHash('sha256').update(request_id).digest('hex');
        ledger.reserve({request_id,user_id:uid(i%406),request_fingerprint,hold_atoms:'5000',pricing_snapshot});
        if(i<63)ledger.markUnknown({request_id,request_fingerprint,reason:'upstream_result_uncertain',evidence_ref:'fixture:'+i});
        else ledger.settle({request_id,request_fingerprint,money_atoms:'5000',pricing_snapshot,usage:{voices:'1'},usage_status:'final_usage_observed'});
    }
});
try {seed();db.close();fs.renameSync(file,dest);} catch (error) {if (db.open) db.close();fs.rmSync(file,{force:true});throw error;}
console.log('Synthetic SQLite bytes',fs.statSync(dest).size);
