'use strict';

const assert = require('node:assert/strict');
const {fork} = require('node:child_process');
const {once} = require('node:events');
const db = require('../../backend/db');
const {BillingLedger} = require('../../backend/services/site-wallet-ledger');
const ledger = new BillingLedger(db);
const pricing_snapshot={id:'pilot-concurrency',currency:'CNY',unit:'voice',unit_price_money_atoms:'80'};
const fp='b'.repeat(64);
const user_id='pilot-race-account';
const credit=(id,n)=>ledger.creditVerifiedEvent({verified:true,source_id:'fixture',event_id:id,order_id:id,user_id,currency:'CNY',money_atoms:n});
const reserve=id=>ledger.reserve({request_id:id,user_id,request_fingerprint:fp,hold_atoms:'80',pricing_snapshot});
const settle=id=>ledger.settle({request_id:id,request_fingerprint:fp,money_atoms:'80',pricing_snapshot,usage:{voices:'1'},usage_status:'final_usage_observed'});

if (db.dialect!=='postgres' || !/^site_verify_wallet_/.test(db.query('SELECT current_database() AS name').rows[0].name)) throw new Error('Dedicated wallet verification database required');
if (process.argv[2]==='worker') {
    process.send('ready');
    process.once('message',({action,id})=>{
        try {
            if(action==='credit') credit(id,'10');
            else if(action==='reserve') reserve(id);
            else settle(id);
            process.send({ok:true},()=>{db.close();process.disconnect();});
        } catch(error) {
            process.send({ok:false,code:error.code,reason:error.message},()=>{db.close();process.disconnect();});
        }
    });
} else {
    async function race(actions) {
        const children=actions.map(()=>fork(__filename,['worker'],{stdio:['ignore','inherit','inherit','ipc']}));
        try {
            await Promise.all(children.map(child=>once(child,'message')));
            const results=children.map(child=>once(child,'message'));
            children.forEach((child,i)=>child.send(actions[i]));
            return (await Promise.all(results)).map(([value])=>value);
        } finally {
            for(const child of children) if(child.connected) child.disconnect();
        }
    }
    (async()=>{
        ledger.createWallet({user_id,currency:'CNY'});credit('initial','100');
        let results=await race([1,2,3,4].map(i=>({action:'reserve',id:'req_compete_'+i})));
        assert.equal(results.filter(r=>r.ok).length,1,JSON.stringify(results));
        const winning=db.query("SELECT request_id FROM billing_requests WHERE user_id=$1 AND state='reserved'",[user_id]).rows[0]?.request_id;
        assert.ok(winning);
        results=await race([1,2,3,4].map(()=>({action:'settle',id:winning})));
        assert.ok(results.every(r=>r.ok),JSON.stringify(results));
        results=await race([1,2,3,4].map(()=>({action:'credit',id:'same-order'})));
        assert.ok(results.every(r=>r.ok),JSON.stringify(results));
        const balance=db.query('SELECT balance_atoms,held_atoms FROM billing_wallets WHERE user_id=$1',[user_id],true).rows[0];
        assert.equal(balance.balance_atoms,30n);assert.equal(balance.held_atoms,0n);
        const count=op=>Number(db.query('SELECT count(*) n FROM billing_wallet_entries WHERE user_id=$1 AND operation=$2',[user_id,op]).rows[0].n);
        assert.equal(count('reserve'),1);assert.equal(count('settle'),1);assert.equal(count('credit'),2);
        console.log('PASS four independent connections per race; 100 funded, 80 settled once, duplicate recharge credited 10 once; exact final balance 30 and hold 0.');
    })().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>db.close());
}
