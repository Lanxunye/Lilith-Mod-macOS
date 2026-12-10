'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lilith-screen-host-'));
process.env.LILITH_AI_DATA_DIR = root;
const window = {id:'a'.repeat(64), app:'Fixture Editor', title:'PRIVATE_WINDOW_TITLE', foreground:true};
const text = 'SCREEN_OBSERVATION_CANARY Build failed in a fake project';
let requests = [], recall;
const source = {
 availability:() => 'available',
 async run(command) {
  requests.push(command);
  if(command === 'list') return {status:'ready', windows:[window]};
  if(command === 'request') return {status:'ready'};
  if(command === 'capture') return {status:'observed', window, lines:[text]};
  throw Error('unexpected source command');
 }
};

(async () => {
 const {createApp} = require('../src/server');
 const app = createApp({desktopObservationOptions:{autoTick:false, source, recall:async (question, observations) => {
  recall = {question, observations}; return '莉莉丝记得看过一次构建失败。';
 }}, musicOptions:{autoTick:false}, speechOptions:{autoTick:false}, replyPartsOptions:{autoTick:false}, petOptions:{autoTick:false}, weatherOptions:{autoTick:false}, qqOptions:{autoTick:false}});
 try {
  await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${app.server.address().port}`, prefix = '/v1/desktop-observation';
  assert.match(await (await fetch(base + '/ui/settings')).text(), /id="window-observation"/);
  async function request(route = '', method = 'GET', data, auth = true) {
   const headers = {'Content-Type':'application/json'};
   if (auth) headers.Authorization = `Bearer ${app.token}`;
   const result = await fetch(base + prefix + route, {method, headers, ...(data ? {body:JSON.stringify(data)} : {})});
   return {code:result.status, data:await result.json()};
  }
  assert.equal((await request('/windows', 'GET', undefined, false)).code, 401);
  assert.equal((await request('/permission', 'POST', {}, false)).code, 401);
  assert.equal((await request()).data.config.enabled, false);
  assert.deepEqual(requests, [], 'status does not request OS permission or enumerate windows');
  assert.equal((await request('/permission', 'POST', {})).data.status, 'ready');
  assert.equal((await request('/windows')).data.windows[0].title, window.title);
  assert.equal((await request('/grant', 'POST', {id:window.id})).data.grants.length, 1);
  const {data:{record}} = await request('/capture', 'POST', {id:window.id});
  assert.equal(record.summary, text);
  assert(!JSON.stringify((await request()).data).includes(window.title));
  assert.equal((await request('/ask', 'POST', {question:'下午你看到什么？'})).code, 400);
  assert.equal((await request('', 'PATCH', {allow_chat:true})).code, 200);
  assert.match((await request('/ask', 'POST', {question:'下午你看到什么？'})).data.text, /构建失败/);
  assert.equal(recall.observations[0].summary, text);
  for (const table of ['messages','turns','proactive_meta','outbox']) assert.equal(app.store.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n, 0);
  assert.doesNotMatch(app.desktopExperience.context('qq', '屏幕上有什么？'), /SCREEN_OBSERVATION_CANARY/);
  assert.doesNotMatch(app.desktopExperience.context('desktop', '屏幕上有什么？'), /SCREEN_OBSERVATION_CANARY/);
  assert.equal((await request('/revoke', 'POST', {id:window.id})).data.grants.length, 0);
  assert.equal((await request('/forget', 'POST', {id:record.id})).data.records.length, 0);
 } finally {
  await app.desktopObservation.close();
  app.weather.close();
  await app.music?.close();
  app.stopReplyParts();
  await app.tasks.close();
  await app.mediaMonitor.stop();
  await new Promise(resolve => app.server.close(resolve));
  fs.rmSync(root, {recursive:true, force:true});
 }
 console.log('desktop-observation-host: authenticated controls and private recall do not modify shared chat or QQ history');
})().catch(error => { console.error(error); process.exitCode = 1; });
