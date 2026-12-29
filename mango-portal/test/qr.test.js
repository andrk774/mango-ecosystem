import {test} from 'node:test';
import assert from 'node:assert/strict';
import {classify,compareOrder} from '../public/footprint-qr.js';

test('Wi-Fi escapes do not leak passwords, ambiguous network names are rejected',()=>{
  const network=classify('WIFI:T:WPA2;S:Guest\\; South;P:hidden\\;S:second-name;;');
  assert.equal(network.who,'Guest; South');
  assert.match(network.advice[0],/WPA2/);
  assert.doesNotMatch(JSON.stringify(network),/hidden|second-name/);
  assert.throws(()=>classify('WIFI:T:WPA;S:A;S:B;P:hidden;;'));
  assert.match(classify('WIFI:S:Guest;T:nopass;;').advice[0],/Открытая/);
});

test('payment amounts compare integer minor units and avoid exposing account data',()=>{
  const row=classify('ST00012|Name=МАГАЗИН|PersonalAcc=redacted|Sum=19705');
  assert.doesNotMatch(JSON.stringify(row),/redacted/);
  assert.match(compareOrder(row,'магазин','197,05','RUB'),/Названия совпадают. Сумма и валюта совпадают/);
  assert.match(compareOrder(row,'Магазин','197.05','EUR'),/EUR.+RUB/);
  assert.match(compareOrder(row,'Другой','197','RUB'),/различаются.+197,00 RUB.+197,05 RUB/);
  assert.match(compareOrder(row,'','-1','RUB'),/Введите/);
  assert.throws(()=>classify('ST00012|Name=A|Name=B|Sum=88'));
  assert.equal(classify('ST00012|Name=A|Sum=-1').price,'');
});

test('SBP URL does not infer a merchant from bank name or default a missing currency',()=>{
  const inspect=()=>({host:'qr.nspk.ru',warnings:[]});
  const item=classify('https://qr.nspk.ru/hidden?sum=105&cur=RUB&bank=redacted',inspect);
  assert.equal(item.price,'1,05 RUB');
  assert.equal(item.seller,'');
  assert.doesNotMatch(JSON.stringify(item),/hidden|redacted/);
  assert.equal(classify('https://qr.nspk.ru/?sum=105',inspect).price,'');
  assert.throws(()=>classify('https://qr.nspk.ru/?sum=1&sum=2&cur=RUB',inspect));
  assert.equal(classify('https://qr.nspk.ru.invalid/?sum=9',inspect).payment,undefined);
});

test('no automatic action for SMS, contacts, authentication and unsupported protocols',()=>{
  const sms=classify('sms:+70000000000?body=Test%20message');
  assert.equal(sms.text,'Test message');
  assert.match(sms.advice[0],/плата/);
  assert.equal(classify('SMSTO:1234:Hello').text,'Hello');
  assert.match(classify('BEGIN:VCARD\nFN:Mango\nEND:VCARD').advice[0],/не подтверждена/);
  assert.doesNotMatch(JSON.stringify(classify('otpauth://totp/test?secret=hidden')),/hidden/);
  for(const raw of ['blob:abc','javascript:alert(1)','sms:300:abc%0Adef','a'.repeat(4097)])assert.throws(()=>classify(raw));
});
