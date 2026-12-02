/* クリスマスツリーを つくろう — ミッション（生徒用・先生用で共通）。card-common.js のあとに よみこむ */
'use strict';
var XT_MISSIONS = [
  { id: 'star',  ja: 'てっぺんの ほし',                 en: 'a yellow star',          need: 1 },
  { id: 'tree',  ja: 'おおきさを かえて 3つ',            en: 'three green triangles: big / normal / small', need: 3 },
  { id: 'trunk', ja: 'みき',                           en: 'a brown rectangle',      need: 1 },
  { id: 'ball',  ja: 'オーナメント',                    en: 'two red circles',        need: 2 },
  { id: 'gift',  ja: 'プレゼントの はこ（すきな いろ）', en: 'a square',               need: 1 },
  { id: 'msg',   ja: 'メッセージ',                      en: 'Merry Christmas!',       need: 1 }
];
/* 1まいの カード(state)を しらべて、ミッションごとの できぐあいを かえす */
function xtMissionCheck(st){
  var items = (st && st.items) || [];
  var now = { star: 0, tree: 0, trunk: 0, ball: 0, gift: 0, msg: 0 };
  var sizes = {};
  items.forEach(function(it){
    if(it.type === 'text'){
      if(/merry\s*christmas/i.test(it.text || '')) now.msg = 1;
      return;
    }
    if(it.type !== 'shape') return;
    if(it.shape === 'star' && it.color === 'yellow') now.star++;
    if(it.shape === 'triangle' && it.color === 'green'){ sizes[sizeWord(it) || 'normal'] = 1; }
    if((it.shape === 'rect' || it.shape === 'square') && it.color === 'brown') now.trunk++;
    if(it.shape === 'circle' && it.color === 'red') now.ball++;
    if(it.shape === 'square') now.gift++;
  });
  now.tree = Object.keys(sizes).length;
  var done = 0;
  var rows = XT_MISSIONS.map(function(m){
    var n = Math.min(now[m.id], m.need), ok = n >= m.need;
    if(ok) done++;
    return { m: m, n: n, ok: ok, sizes: m.id === 'tree' ? sizes : null };
  });
  return { rows: rows, done: done, total: XT_MISSIONS.length, clear: done === XT_MISSIONS.length };
}
