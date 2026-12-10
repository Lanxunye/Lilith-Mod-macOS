'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');

// Decoded from the original Mac game's resources.assets AudioClip Snap (1912).
const SNAP_SHA256 = 'b2705177e94fe615e3be23d0791cdc8bce429b67796c21630854d3cbde391946';
const SNAP_BYTES = 309464;

function loadOriginalSnap(file = '') {
  if (!path.isAbsolute(file)) return null;
  try {
    const stat = fs.statSync(file);
    if (!stat.isFile() || stat.size !== SNAP_BYTES) return null;
    const bytes = fs.readFileSync(file);
    return createHash('sha256').update(bytes).digest('hex') === SNAP_SHA256 ? bytes : null;
  } catch {
    return null;
  }
}

function prefersQuiet(text) {
  return /(?:别|不要|不用|不许|不想听|关闭|停止).{0,12}(?:响指|音效|声音|语音)|静音|想安静|安静一会|^(?:停|停止|够了)[。！!\s]*$/u.test(String(text || ''));
}

const SNAP_INSTRUCTION = '本轮绑定主人私聊可附送原游戏响指音效。由莉莉丝按本轮语境决定，合适时在回复 JSON 顶层附 finger_snap:true，其他时候省略或填 false。可用于熟悉的玩笑、自然的换拍或双方愿意的短引导。一般闲聊、认真求助、低落、犹豫或希望安静时保留文字即可。响指仅是可听的约定提示，不代表对方同意、改变状态或触发设备。声音在正常回复送达后由宿主尝试发送；正文不要提前宣称已经发送，也不写标签、路径或工具参数。';

module.exports = {loadOriginalSnap, prefersQuiet, SNAP_INSTRUCTION};
