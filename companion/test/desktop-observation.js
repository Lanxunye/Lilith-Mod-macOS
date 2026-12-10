'use strict';
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const { DesktopObservation, chooseSlots } = require('../src/desktop-observation');

const minute = 60_000;
const allowed = { id:'a'.repeat(64), app:'Editor', title:'Synthetic project', foreground:true };
const other = { id:'b'.repeat(64), app:'Browser', title:'Synthetic other window', foreground:true };
const demoText = 'Build failed in the synthetic regression fixture';
const store = { ownerId:'screen-fixture', db:new DatabaseSync(':memory:') };
const start = new Date(2026, 10, 19, 8).getTime();
const today = new Date(2026, 10, 19, 9).getTime();
let now = start, front = other, status = 'ready', lines = [demoText], origin = 'https://vision.test', visionCalls = 0;
let captureGate = null;
const calls = [];
const source = {
 availability:() => 'available',
 async run(command, args = []) {
  calls.push([command, args]);
  if (command === 'request') return {status:'permission_required'};
  if (status !== 'ready') return {status};
  if (command === 'list') return {status:'ready', windows:[{...allowed, foreground:front.id === allowed.id}, {...other, foreground:front.id === other.id}]};
  const frame = {...(args[0] === allowed.id ? allowed : other), foreground:front.id === args[0]};
  if (captureGate) await captureGate;
  return {status:'observed', window:frame, lines, image:args.includes('--image') ? 'AAECAw==' : undefined};
 }
};
const recall = async (question, observations) => {
 assert.match(question, /之前/);
 assert(observations.some(r => r.summary === demoText));
 assert(!observations.some(r => Object.hasOwn(r, 'image') || Object.hasOwn(r, 'title')));
 return '莉莉丝之前见过一次构建失败。';
};
const create = () => new DesktopObservation({store, source, now:() => now, draw:() => 0,
  visionDestination:() => origin, vision:async bytes => { assert.equal(bytes.length, 4); visionCalls++; return 'A synthetic chart with a blue trend line.'; },
  recall, autoTick:false});
const focusThrough = async (observer, due, window) => {
 front = window;
 for (now = due - minute; now <= due; now += 10_000) await observer.tick();
};

(async () => {
 const slots = chooseSlots(start, {start:'09:00', end:'18:00'}, n => n - 1);
 assert(slots[0] >= today && slots[1] - slots[0] >= 60 * minute);
 assert.equal(chooseSlots(start, {start:'09:00', end:'09:10'}, () => 0).length, 1);
 let observer = create();
 try {
  await observer.tick();
  assert.deepEqual(calls, [], 'disabled by default, including window metadata');
  assert.equal((await observer.windows(true)).status, 'permission_required');
  await observer.grant(allowed.id);
  observer.settings({enabled:true});
  await observer.tick();
  assert.deepEqual(observer.status().slots, ['pending','pending']);

  await focusThrough(observer, today, other);
  assert.equal(observer.status().slots[0], 'no_allowed_foreground');
  assert(!calls.some(([command]) => command === 'capture'));
  await observer.close();
  observer = create();
  await focusThrough(observer, today + 60 * minute, allowed);
  assert.deepEqual(observer.status().slots, ['no_allowed_foreground','observed'], 'restart preserves the draw');
  assert.equal(observer.history().length, 1);
  assert.equal(observer.history()[0].summary, demoText);
  assert.deepEqual(calls.find(([command]) => command === 'capture')[1], [allowed.id, '--foreground']);
  await assert.rejects(() => observer.ask('之前你看到了什么？'), {code:'desktop_observation_chat_unavailable'});
  observer.settings({allow_chat:true});
  assert.match((await observer.ask('之前你看到了什么？')).text, /构建失败/);
  assert.equal((await observer.ask('昨天看到了什么？')).status, 'no_observations');

  status = 'locked_or_inactive';
  assert.equal((await observer.capture(allowed.id)).status, status);
  status = 'ready';
  lines = ['API key: synthetic credential'];
  observer.settings({allow_vision:true});
  assert.equal((await observer.capture(allowed.id)).status, 'sensitive_text');
  assert.equal(visionCalls, 0);
  lines = [];
  origin = 'https://different.test';
  assert.equal((await observer.capture(allowed.id)).status, 'no_readable_content');
  assert.equal(visionCalls, 0, 'new image destination is unapproved');
  observer.settings({allow_vision:true});
  assert.equal((await observer.capture(allowed.id)).record.destination, origin);
  assert.equal(visionCalls, 1);

  let release;
  captureGate = new Promise(resolve => { release = resolve; });
  const flight = observer.capture(allowed.id, 'random');
  observer.revoke(allowed.id);
  release();
  assert.equal((await flight).status, 'cancelled');
  assert.equal(visionCalls, 1, 'revocation between capture and processing cancels the call');
  captureGate = null;
  const removed = observer.history().at(-1).id;
  observer.forget(removed);
  assert(!observer.history().some(record => record.id === removed));

  // The next day, miss the first slot and reach the second without continuous focus.
  now = new Date(2026, 10, 20, 8).getTime();
  await observer.grant(allowed.id);
  await observer.tick();
  now = new Date(2026, 10, 20, 9, 10).getTime();
  await observer.tick();
  now = new Date(2026, 10, 20, 10).getTime();
  await observer.tick();
  assert.deepEqual(observer.status().slots, ['missed','window_unstable']);
  assert.equal(visionCalls, 1);
 } finally {
  await observer.close();
  store.db.close();
 }
 console.log('desktop-observation: opt-in, window stability, persisted daily lottery, expiry, local OCR, destination pinning, revocation and recall passed');
})().catch(error => { console.error(error); process.exitCode = 1; });
