'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {createHmac} = require('node:crypto');
const {loadOriginalSnap} = require('../src/original-snap');

// Run with the locally extracted, verified asset and the two preview JSONs.
const snap = loadOriginalSnap(process.env.LILITH_FINGER_SNAP_FILE);
assert.ok(snap, 'LILITH_FINGER_SNAP_FILE must point to the verified original Snap WAV');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lilith-snap-'));
process.env.LILITH_AI_DATA_DIR = root;
process.env.LILITH_AI_CONFIG = path.join(root, 'config.json');
fs.writeFileSync(process.env.LILITH_AI_CONFIG, JSON.stringify({
  mock_mode: false, media: {enabled: false}, integrations: {dsh: {executable: process.execPath}}
}));

const owner = '111111', bot = '222222', group = '333333', secret = 'test-secret';
const prompts = [], sends = [];
let app, sequence = 0, clock = Date.now(), afterProbe, recordSupported = true, loseReceipt = false;

function inbound(text, {user = owner, inGroup = false, id = ++sequence} = {}) {
  const message = [{type: 'text', data: {text}}];
  if (inGroup) message.unshift({type: 'at', data: {qq: bot}});
  const raw = JSON.stringify({
    post_type: 'message', message_type: inGroup ? 'group' : 'private', sub_type: 'friend',
    self_id: bot, user_id: user, group_id: group, message_id: id, message
  });
  return app.qq.accept(raw, 'sha1=' + createHmac('sha1', secret).update(raw).digest('hex'));
}

const jobs = () => app.store.db.prepare("SELECT state FROM qq_speech_jobs WHERE kind='finger_snap' ORDER BY rowid").all().map(row => row.state);
const lastPromptOffersSnap = () => prompts.at(-1).includes('顶层附 finger_snap:true');
const tick = async (advance = 1100) => { clock += advance; await app.qq.tick(); };

async function main() {
  const {createApp} = require('../src/server');
  app = createApp({
    dshConversationOptions: {
      workspace: path.join(root, 'workspace'),
      prepareProfile: () => ({profile: 'fixture', env: {}, status: {}}),
      runtimeFactory: options => ({
        ready: Promise.resolve(),
        async run(id, prompt) {
          let reply = {excerpts: []};
          const context = prompt.split('\n').find(line => line.startsWith('{"recent_visible_conversation":'));
          if (context) {
            const current = JSON.parse(context).current_user_message;
            prompts.push(prompt);
            reply = {text: '好呀，慢慢说。', emotion: 'neutral', finger_snap: current.includes('只回文字') ? false : current.includes('类型错误') ? 'true' : true};
          }
          options.onEvent('session.event', {sessionId: id, event: {type: 'assistant/message', data: {content: JSON.stringify(reply)}}});
          options.onEvent('session.event', {sessionId: id, event: {type: 'turn/end', data: {reason: {kind: 'completed'}}}});
        },
        async close() {}
      })
    },
    qqOptions: {
      autoTick: false, now: () => new Date(clock), decide: async () => ({action: 'reply'}),
      request: async (url, init) => {
        const action = new URL(url).pathname.slice(1);
        let data;
        if (action === 'get_login_info') data = {user_id: bot};
        else if (action === 'can_send_record') {
          afterProbe?.();
          afterProbe = null;
          data = {yes: recordSupported};
        } else {
          assert.ok(['send_private_msg', 'send_group_msg'].includes(action));
          sends.push({action, ...JSON.parse(init.body)});
          data = loseReceipt ? {} : {message_id: sends.length};
        }
        return Response.json({status: 'ok', retcode: 0, data});
      }
    }
  });
  await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  app.qq.configure({enabled: true, paused: false, owner_qq: owner, bot_qq: bot, api_token: 'fixture', event_secret: secret,
    group_enabled: true, group_ids: [group], voice_enabled: true, mirror_desktop: false, min_interval_ms: 1000, max_per_minute: 20});
  assert.equal(inbound('也试试响指', {user: '444444'}).accepted, false);
  assert.equal(inbound('我们换个节奏', {id: 1000}).accepted, true);
  await tick();
  assert.ok(lastPromptOffersSnap());
  assert.match(prompts.at(-1), /从容、会带节奏的大姐姐/);
  assert.match(prompts.at(-1), /expression\.hypnotist-preview/);
  assert.deepEqual(jobs(), ['pending']);
  assert.deepEqual(sends[0].message.map(item => item.type), ['text']);
  assert.doesNotMatch(app.store.db.prepare("SELECT result FROM turns WHERE request_id LIKE '%:1000'").get().result, /finger_snap/);
  await tick();
  assert.equal(sends[1].user_id, owner);
  assert.equal(sends[1].action, 'send_private_msg');
  assert.deepEqual(sends[1].message.map(item => item.type), ['record']);
  assert.deepEqual(Buffer.from(sends[1].message[0].data.file.slice('base64://'.length), 'base64'), snap);
  assert.equal(inbound('我们换个节奏', {id: 1000}).duplicate, true);
  inbound('冷却期间'); await tick(); assert.equal(lastPromptOffersSnap(), false);
  assert.deepEqual(jobs(), ['sent']);

  for (const [text, offers] of [['只回文字', true], ['类型错误', true], ['不要发响指', false]]) {
    inbound(text); await tick(61000); assert.equal(lastPromptOffersSnap(), offers);
    assert.deepEqual(jobs(), ['sent']);
  }
  inbound('在群里打招呼', {inGroup: true}); await tick();
  assert.equal(lastPromptOffersSnap(), false);
  assert.equal(sends.at(-1).action, 'send_group_msg');
  const desktop = await fetch('http://127.0.0.1:' + app.server.address().port + '/v1/session/' + app.qq.sessionId + '/message', {
    method: 'POST', headers: {Authorization: 'Bearer ' + app.token, 'Content-Type': 'application/json'},
    body: JSON.stringify({message: '桌面换个节奏', _qq_snap_candidate: true})
  });
  assert.equal((await desktop.json()).finger_snap, undefined);
  assert.equal(lastPromptOffersSnap(), false);

  inbound('旧的私聊'); inbound('想安静一会');
  await tick(); assert.equal(lastPromptOffersSnap(), false);
  await tick(); assert.equal(lastPromptOffersSnap(), false);
  assert.deepEqual(jobs(), ['sent']);
  inbound('又想换个节奏'); await tick(); assert.equal(jobs().at(-1), 'pending');
  afterProbe = () => inbound('停');
  await tick(); assert.equal(jobs().at(-1), 'cancelled');
  await tick(); assert.equal(lastPromptOffersSnap(), false);

  inbound('另一个节奏'); await tick(); assert.equal(jobs().at(-1), 'pending');
  app.qq.configure({voice_enabled: false});
  await tick(); assert.equal(jobs().at(-1), 'cancelled');
  app.qq.configure({voice_enabled: true});
  inbound('这次音效能力不可用'); await tick();
  recordSupported = false;
  await tick(); assert.equal(jobs().at(-1), 'failed');
  assert.equal(app.qq.status().paused, false);
  recordSupported = true;
  inbound('这次等得太久'); await tick();
  await tick(121000); assert.equal(jobs().at(-1), 'cancelled');
  inbound('这次响指回执丢失'); await tick();
  loseReceipt = true;
  await tick(); assert.equal(jobs().at(-1), 'unknown');
  loseReceipt = false;
  await tick(); assert.equal(jobs().at(-1), 'unknown');
  assert.equal(sends.filter(send => send.message.some(item => item.type === 'record')).length, 2);
  const jobCount = jobs().length;
  inbound('正文缺少送达回执'); loseReceipt = true;
  await tick(61000);
  assert.equal(jobs().length, jobCount);
  console.log('qq-finger-snap: preview prompts, bound private scope, optional strict boolean, original audio after reply, mute, cooldown, supersession, expiry and unknown receipt passed (fake OneBot)');
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
}).finally(async () => {
  if (app) {
    app.stopReplyParts();
    app.artwork.close();
    app.weather?.close();
    await Promise.allSettled([app.qq.close(), app.dsh.close(), app.tasks.close(), app.mediaMonitor.stop(),
      app.speakUp?.close(), app.bili?.close(), app.music?.close(), new Promise(resolve => app.server.close(resolve))]);
  }
  fs.rmSync(root, {recursive: true, force: true});
});
