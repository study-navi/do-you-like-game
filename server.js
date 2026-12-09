/*
 * Do you like ...? ゲーム - 教室内リアルタイム連携サーバー
 *
 * 追加パッケージなしで動きます（Node.js の標準機能のみ使用）。
 * 使い方は README.md を見てください。
 */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');
const os = require('os');

const PORT = process.env.PORT || 3000;
const DATA_FILE = path.join(__dirname, 'students.json');
const ROOMS_FILE = path.join(__dirname, 'rooms.json');
const BINGO_FILE = path.join(__dirname, 'bingo_rooms.json');
const BINGO_STUDENTS_FILE = path.join(__dirname, 'bingo_students.json');
const PUBLIC_DIR = path.join(__dirname, 'public');
const MAX_BODY_BYTES = 8 * 1024 * 1024; // 8MB (写真データ用の余裕)

let students = {};
let rooms = {}; // room名 -> { finished: boolean, finishedAt: number }
let bingoRooms = {}; // room名 -> { size: 3, calledWords: [] }
let bingoStudents = {}; // id -> { id, room, photo, lineCount, bingoAt, registeredAt, updatedAt }

function normalizeRoom(room){
  if(typeof room !== 'string') return 'default';
  const r = room.trim().toLowerCase().slice(0, 30);
  return r || 'default';
}

function getQueryParam(queryString, key){
  if(!queryString) return '';
  const parts = queryString.split('&');
  for(let i = 0; i < parts.length; i++){
    const kv = parts[i].split('=');
    if(decodeURIComponent(kv[0] || '') === key){
      try{ return decodeURIComponent(kv[1] || ''); }catch(e){ return ''; }
    }
  }
  return '';
}

function loadData(){
  try{
    const raw = fs.readFileSync(DATA_FILE, 'utf8');
    students = JSON.parse(raw);
  }catch(e){
    students = {};
  }
}
function saveData(){
  try{
    fs.writeFileSync(DATA_FILE, JSON.stringify(students));
  }catch(e){
    console.error('保存に失敗しました:', e.message);
  }
}
loadData();

function loadRooms(){
  try{
    const raw = fs.readFileSync(ROOMS_FILE, 'utf8');
    rooms = JSON.parse(raw);
  }catch(e){
    rooms = {};
  }
}
function saveRooms(){
  try{
    fs.writeFileSync(ROOMS_FILE, JSON.stringify(rooms));
  }catch(e){
    console.error('保存に失敗しました:', e.message);
  }
}
loadRooms();

function isRoomFinished(room){
  return !!(rooms[room] && rooms[room].finished);
}

function loadBingo(){
  try{
    const raw = fs.readFileSync(BINGO_FILE, 'utf8');
    bingoRooms = JSON.parse(raw);
  }catch(e){
    bingoRooms = {};
  }
}
function saveBingo(){
  try{
    fs.writeFileSync(BINGO_FILE, JSON.stringify(bingoRooms));
  }catch(e){
    console.error('保存に失敗しました:', e.message);
  }
}
loadBingo();

function loadBingoStudents(){
  try{
    const raw = fs.readFileSync(BINGO_STUDENTS_FILE, 'utf8');
    bingoStudents = JSON.parse(raw);
  }catch(e){
    bingoStudents = {};
  }
}
function saveBingoStudents(){
  try{
    fs.writeFileSync(BINGO_STUDENTS_FILE, JSON.stringify(bingoStudents));
  }catch(e){
    console.error('保存に失敗しました:', e.message);
  }
}
loadBingoStudents();

function getBingoRoom(room){
  if(!bingoRooms[room]){
    bingoRooms[room] = { size: 3, calledWords: [] };
  }
  if(!bingoRooms[room].size) bingoRooms[room].size = 3;
  if(!bingoRooms[room].calledWords) bingoRooms[room].calledWords = [];
  if(!bingoRooms[room].round) bingoRooms[room].round = 1;
  return bingoRooms[room];
}

function publicBingoList(room){
  const list = Object.keys(bingoStudents).filter(function(id){
    return normalizeRoom(bingoStudents[id].room) === room;
  }).map(function(id){
    const s = bingoStudents[id];
    return {
      id: id,
      no: s.no || null,
      role: s.role || "student",
      photo: s.photo ? "/api/bingo/photo?id=" + id : null,
      lineCount: s.lineCount || 0,
      bingoAt: s.bingoAt || null,
      score: s.score || 0,
      lastPts: s.lastPts || 0,
      registeredAt: s.registeredAt,
      updatedAt: s.updatedAt
    };
  }).sort(function(a, b){
    // ビンゴ達成ずみの人を、達成が早かった順に先頭へ。まだの人はライン数が多い順。
    if(a.bingoAt && b.bingoAt) return a.bingoAt - b.bingoAt;
    if(a.bingoAt && !b.bingoAt) return -1;
    if(!a.bingoAt && b.bingoAt) return 1;
    if(b.lineCount !== a.lineCount) return b.lineCount - a.lineCount;
    return a.registeredAt - b.registeredAt;
  });
  list.forEach(function(s, idx){ s.rank = idx + 1; });
  return list;
}


/* ===== What do you like? ゲーム（Unit5）用データ ===== */
const WHAT_STUDENTS_FILE = path.join(__dirname, 'what_students.json');
const WHAT_ROOMS_FILE = path.join(__dirname, 'what_rooms.json');
let whatStudents = {};
let whatRooms = {};
try{ whatStudents = JSON.parse(fs.readFileSync(WHAT_STUDENTS_FILE, 'utf8')); }catch(e){ whatStudents = {}; }
try{ whatRooms = JSON.parse(fs.readFileSync(WHAT_ROOMS_FILE, 'utf8')); }catch(e){ whatRooms = {}; }
function saveWhatStudents(){
  try{ fs.writeFileSync(WHAT_STUDENTS_FILE, JSON.stringify(whatStudents)); }catch(e){ console.error('保存に失敗しました:', e.message); }
}
function saveWhatRooms(){
  try{ fs.writeFileSync(WHAT_ROOMS_FILE, JSON.stringify(whatRooms)); }catch(e){ console.error('保存に失敗しました:', e.message); }
}
function publicWhatList(room){
  const list = Object.keys(whatStudents).filter(function(id){
    return normalizeRoom(whatStudents[id].room) === room;
  }).map(function(id){
    const s = whatStudents[id];
    return {
      id: id, no: s.no || null, role: s.role || "student", photo: s.photo ? "/api/what/photo?id=" + id : null, score: s.score, streak: s.streak, best: s.best,
      used: s.used, total: s.total, status: s.status,
      updatedAt: s.updatedAt, registeredAt: s.registeredAt
    };
  }).sort(function(a, b){
    if(b.score !== a.score) return b.score - a.score;
    return a.registeredAt - b.registeredAt;
  });
  list.forEach(function(s, idx){ s.rank = idx + 1; });
  return list;
}

/* ===== Do you like ...? ゲーム（新方式）用データ ===== */
const DYL_STUDENTS_FILE = path.join(__dirname, 'dyl_students.json');
const DYL_ROOMS_FILE = path.join(__dirname, 'dyl_rooms.json');
let dylStudents = {};
let dylRooms = {};
try{ dylStudents = JSON.parse(fs.readFileSync(DYL_STUDENTS_FILE, 'utf8')); }catch(e){ dylStudents = {}; }
try{ dylRooms = JSON.parse(fs.readFileSync(DYL_ROOMS_FILE, 'utf8')); }catch(e){ dylRooms = {}; }
function saveDylStudents(){
  try{ fs.writeFileSync(DYL_STUDENTS_FILE, JSON.stringify(dylStudents)); }catch(e){ console.error('保存に失敗しました:', e.message); }
}
function saveDylRooms(){
  try{ fs.writeFileSync(DYL_ROOMS_FILE, JSON.stringify(dylRooms)); }catch(e){ console.error('保存に失敗しました:', e.message); }
}
function publicDylList(room){
  const list = Object.keys(dylStudents).filter(function(id){
    return normalizeRoom(dylStudents[id].room) === room;
  }).map(function(id){
    const s = dylStudents[id];
    return {
      id: id, no: s.no || null, role: s.role || "student", photo: s.photo ? "/api/dyl/photo?id=" + id : null, score: s.score, streak: s.streak, best: s.best,
      used: s.used, total: s.total, status: s.status,
      updatedAt: s.updatedAt, registeredAt: s.registeredAt
    };
  }).sort(function(a, b){
    if(b.score !== a.score) return b.score - a.score;
    return a.registeredAt - b.registeredAt;
  });
  list.forEach(function(s, idx){ s.rank = idx + 1; });
  return list;
}

/* ===== 大文字ビンゴ（Unit6 ALPHABET）用データ ===== */
const ALPHABET_FILE = path.join(__dirname, 'alphabet_rooms.json');
const ALPHABET_STUDENTS_FILE = path.join(__dirname, 'alphabet_students.json');
let alphabetRooms = {}; // room名 -> { size: 3, calledWords: [] }
let alphabetStudents = {}; // id -> { id, room, photo, lineCount, bingoAt, registeredAt, updatedAt }
function loadAlphabet(){
  try{
    const raw = fs.readFileSync(ALPHABET_FILE, 'utf8');
    alphabetRooms = JSON.parse(raw);
  }catch(e){
    alphabetRooms = {};
  }
}
function saveAlphabet(){
  try{
    fs.writeFileSync(ALPHABET_FILE, JSON.stringify(alphabetRooms));
  }catch(e){
    console.error('保存に失敗しました:', e.message);
  }
}
loadAlphabet();

function loadAlphabetStudents(){
  try{
    const raw = fs.readFileSync(ALPHABET_STUDENTS_FILE, 'utf8');
    alphabetStudents = JSON.parse(raw);
  }catch(e){
    alphabetStudents = {};
  }
}
function saveAlphabetStudents(){
  try{
    fs.writeFileSync(ALPHABET_STUDENTS_FILE, JSON.stringify(alphabetStudents));
  }catch(e){
    console.error('保存に失敗しました:', e.message);
  }
}
loadAlphabetStudents();

function getAlphabetRoom(room){
  if(!alphabetRooms[room]){
    alphabetRooms[room] = { size: 3, calledWords: [] };
  }
  if(!alphabetRooms[room].size) alphabetRooms[room].size = 3;
  if(!alphabetRooms[room].calledWords) alphabetRooms[room].calledWords = [];
  return alphabetRooms[room];
}

function publicAlphabetList(room){
  const list = Object.keys(alphabetStudents).filter(function(id){
    return normalizeRoom(alphabetStudents[id].room) === room;
  }).map(function(id){
    const s = alphabetStudents[id];
    return {
      id: id,
      no: s.no || null,
      role: s.role || "student",
      photo: s.photo ? "/api/alphabet/photo?id=" + id : null,
      lineCount: s.lineCount || 0,
      bingoAt: s.bingoAt || null,
      registeredAt: s.registeredAt,
      updatedAt: s.updatedAt
    };
  }).sort(function(a, b){
    // ビンゴ達成ずみの人を、達成が早かった順に先頭へ。まだの人はライン数が多い順。
    if(a.bingoAt && b.bingoAt) return a.bingoAt - b.bingoAt;
    if(a.bingoAt && !b.bingoAt) return -1;
    if(!a.bingoAt && b.bingoAt) return 1;
    if(b.lineCount !== a.lineCount) return b.lineCount - a.lineCount;
    return a.registeredAt - b.registeredAt;
  });
  list.forEach(function(s, idx){ s.rank = idx + 1; });
  return list;
}


/* ============================================================
 * アルファベット なかまわけ（大文字を自分でグループ分けして、グループごとにみんなに共有するゲーム）
 *   /sort（生徒用）/sort-teacher（先生用）/sort-tv（TV用）
 *   room -> { phase: 'making' | 'open', picks: [{sid, gid}]（TVの一覧に のせるグループ。空ならぜんぶ）, hideTitles: bool（ほかの人のグループ名を かくす／初期ON）,
 *             spot: {sid, gid} | null（TVに出しているグループ）, revealed: bool（spotのグループ名を出す）,
 *             queue: [{sid, gid}] | null（いいね上位のクイズ）, qi: 出題中の番号 }
 *   生徒 -> { groups: [{ gid, name, letters:[A-Z], at, likes:[いいねした生徒id] }]（みせているグループ） }
 * ============================================================ */

/* ---- グリーティングカード: おみせ（ざいりょうの やりとり） ----
 * 生徒は自分の「おみせ」(ざいりょう14こ)を持ち、友だちの おみせに行って
 * What do you want? / ～, please. / How about ～? / Here you are. / Thank you. / You're welcome.
 * のやりとりで ざいりょう(かたち・いろ・おおきさ)を もらう。
 */
const CARD_EX_FILE = path.join(__dirname, 'card_exchange.json');
let cardEx = { shops: {}, deals: {}, saves: {} };
try{ cardEx = JSON.parse(fs.readFileSync(CARD_EX_FILE, 'utf8')); }catch(e){ cardEx = { shops: {}, deals: {}, saves: {} }; }
if(!cardEx.saves) cardEx.saves = {};
if(!cardEx.shops) cardEx.shops = {};
if(!cardEx.deals) cardEx.deals = {};
if(!cardEx.modes) cardEx.modes = {};
if(!cardEx.gacha) cardEx.gacha = {};
if(!cardEx.reflects) cardEx.reflects = {};
if(!cardEx.fk) cardEx.fk = {};
if(!cardEx.gifts) cardEx.gifts = {};
function cardModeOf(room){ return cardEx.modes[room] === 'free' ? 'free' : 'material'; }
let cardExTimer = null;
function saveCardExNow(){
  cardExTimer = null;
  try{ fs.writeFileSync(CARD_EX_FILE, JSON.stringify(cardEx)); }catch(e){ console.error('ファイル保存に失敗しました:', e.message); }
  cardStoreFlush();
}
/* 全員分を毎回書き直さないよう、5秒に1回にまとめる */
function saveCardEx(){
  if(cardExTimer) return;
  cardExTimer = setTimeout(saveCardExNow, 5000);
}
['SIGTERM', 'SIGINT'].forEach(function(sig){
  process.on(sig, function(){
    if(cardExTimer){ clearTimeout(cardExTimer); cardExTimer = null; }
    try{ fs.writeFileSync(CARD_EX_FILE, JSON.stringify(cardEx)); }catch(e){}
    var done = false; function bye(){ if(!done){ done = true; process.exit(0); } }
    setTimeout(bye, 4000);
    cardStoreFlush().then(bye, bye);
  });
});
const CARD_SHAPES = ['circle', 'triangle', 'square', 'rect', 'star', 'heart', 'diamond', 'oval'];
const CARD_SIZES = ['big', 'small'];
const CARD_COLORS = ['red', 'orange', 'yellow', 'green', 'lblue', 'lgreen', 'blue', 'purple', 'pink', 'brown', 'white', 'black'];
function cardRand(n){ return crypto.randomBytes(2).readUInt16BE(0) % n; }
function cardStockSummary(stock){
  const m = {}, out = [];
  (stock || []).forEach(function(it){ const k = it.shape + '|' + it.color; if(!m[k]){ m[k] = { shape: it.shape, color: it.color, n: 0 }; out.push(m[k]); } m[k].n++; });
  return out;
}
function makeCardStock(){
  const list = [];
  for(let i = 0; i < 14; i++){
    list.push({
      id: crypto.randomBytes(3).toString('hex'),
      shape: CARD_SHAPES[cardRand(CARD_SHAPES.length)],
      size: 'big',   /* おおきさは こうかんに かんけいなし（カードの うえで じぶんで かえる） */
      color: CARD_COLORS[cardRand(CARD_COLORS.length)]
    });
  }
  return list;
}
function cardKey(label){ return String(label || '').trim().slice(0, 12).toLowerCase(); }
function cardValidWant(w){
  return w && CARD_SHAPES.indexOf(w.shape) >= 0 && CARD_SIZES.indexOf(w.size) >= 0 && CARD_COLORS.indexOf(w.color) >= 0;
}
function cardSame(a, b){ return a && b && a.shape === b.shape && a.size === b.size && a.color === b.color; }
function cardDealsOf(room){
  if(!cardEx.deals[room]) cardEx.deals[room] = [];
  return cardEx.deals[room];
}
const CARD_PAIR_MAX = 10;
/* ALT の せんせいの おみせ: ぜんぶの かたち・いろ・おおきさが ある。1にんに つき 1にちに 3かいまで（1かいで 10こまで） */
const CARD_ALT_KEY = 'alt', CARD_ALT_TIMES = 3, CARD_ALT_QTY = 10;
/* 日本時間の「きょう」（ALT の 3かいは 1にち ごとに もどる） */
function cardDayOf(t){ return Math.floor(((t || 0) + 9 * 3600 * 1000) / 86400000); }
function cardAltUsed(room, customerKey){
  let n = 0;
  const day = cardDayOf(Date.now());
  cardDealsOf(room).forEach(function(d){ if(d.shopKey === CARD_ALT_KEY && d.customerKey === customerKey && d.gaveQty && cardDayOf(d.updatedAt) === day) n++; });
  return n;
}
/* ガチャ: こうりゅうした ともだち 3にんごとに 1かい（ALT は かぞえない）。けっかは サーバーが きめる */
const CARD_GACHA_EVERY = 3;
function cardPartnerKeys(room, key){
  const set = {};
  cardDealsOf(room).forEach(function(d){
    if(!d.gaveQty) return;
    const other = d.customerKey === key ? d.shopKey : (d.shopKey === key ? d.customerKey : null);
    if(other && other !== key) set[other] = 1;   /* ALT の せんせいも 1にん と かぞえる */
  });
  return Object.keys(set);
}
function cardPartners(room, key){ return cardPartnerKeys(room, key).length; }
function cardGachaOf(room, key){
  const pulls = ((cardEx.gacha[room] || {})[key]) || [];
  const n = cardPartners(room, key);
  return { partners: n, pulled: pulls.length, tickets: Math.max(0, Math.floor(n / CARD_GACHA_EVERY) - pulls.length), next: CARD_GACHA_EVERY - (n % CARD_GACHA_EVERY), history: pulls.slice(-12) };
}
function cardEnsureAlt(room){
  if(!cardEx.shops[room]) cardEx.shops[room] = {};
  if(!cardEx.shops[room][CARD_ALT_KEY]) cardEx.shops[room][CARD_ALT_KEY] = { label: 'ALT', alt: true, stock: [], openedAt: Date.now() };
}
/* shopKey が customerKey に これまでに あげた こすう（やめた やりとりは かぞえない） */
function cardGaveTo(room, shopKey, customerKey){
  let n = 0;
  cardDealsOf(room).forEach(function(d){ if(d.shopKey === shopKey && d.customerKey === customerKey && d.gaveQty) n += d.gaveQty; });
  return n;
}
/* もらった ざいりょうを おなじ かたち・いろ・おおきさで まとめて こすうを だす（むかしの 1こずつの ざいりょうも のこす） */
function cardInvOf(room, key){
  const map = {}, order = [];
  cardDealsOf(room).forEach(function(d){
    if(d.customerKey !== key || !d.item) return;
    if(d.gaveQty){
      /* おきゃくさんが「Thank you.」を おして うけとったら、ぜんぶの こすうが いっぺんに BOX に はいる */
      if(!d.log.some(function(e){ return e.who === 'customer' && e.text === 'Thank you.'; })) return;
      const id = 'm_' + d.item.shape + '_' + d.item.size + '_' + d.item.color;
      if(!map[id]){ map[id] = { id: id, shape: d.item.shape, size: d.item.size, color: d.item.color, qty: 0 }; order.push(id); }
      map[id].qty += d.gaveQty;
    }else if(d.item.id && (d.state === 'given' || d.state === 'thanked' || d.state === 'done') && d.qty === undefined){
      map[d.item.id] = { id: d.item.id, shape: d.item.shape, size: d.item.size, color: d.item.color, qty: 1 }; order.push(d.item.id);
    }
  });
  (((cardEx.gacha || {})[room] || {})[key] || []).forEach(function(g){
    const id = 'm_' + g.shape + '_' + g.size + '_' + g.color;
    if(!map[id]){ map[id] = { id: id, shape: g.shape, size: g.size, color: g.color, qty: 0 }; order.push(id); }
    map[id].qty += (g.qty || 1);
  });
  return order.map(function(id){ return map[id]; });
}
/* サーバーの けいさんと ほぞんされた ざいりょうを あわせる（おなじ id は こすうが おおきい ほう） */
function cardMergeInv(lists){
  const merged = {}, order = [];
  lists.forEach(function(list){
    (list || []).forEach(function(it){
      const q = Math.max(1, Math.min(99, Math.floor(Number(it.qty) || 1)));
      if(!merged[it.id]){ merged[it.id] = { id: it.id, shape: it.shape, size: it.size, color: it.color, qty: q }; order.push(it.id); }
      else if(q > merged[it.id].qty) merged[it.id].qty = q;
    });
  });
  return order.map(function(id){ return merged[id]; });
}
function cardAct(room, deal, me, act, body){
  const isShop = deal.shopKey === me, isCust = deal.customerKey === me;
  const shop = cardEx.shops[room] && cardEx.shops[room][deal.shopKey];
  function say(who, text){ deal.log.push({ who: who, text: text, at: Date.now() }); }
  function nameOf(it){ return it.size + ' ' + it.color + ' ' + it.shape; }
  deal.updatedAt = Date.now();
  if(act === 'ask' && isShop && deal.state === 'start'){
    deal.state = 'asked'; say('shop', 'What do you want?'); return true;
  }
  if(act === 'want' && isCust && (deal.state === 'asked' || deal.state === 'offered')){
    if(!cardValidWant(body.want)) return false;
    deal.want = { shape: body.want.shape, size: body.want.size, color: body.want.color };
    deal.offer = null; deal.state = 'wanted';
    say('customer', 'wanted:' + nameOf(deal.want)); return true;
  }
  if(act === 'offer' && isShop && deal.state === 'wanted'){
    const it = shop && shop.stock.filter(function(x){ return x.id === body.itemId; })[0];
    if(!it || cardSame(it, deal.want)) return false;
    deal.offer = it; deal.state = 'offered';
    say('shop', 'offer:' + nameOf(it)); return true;
  }
  if(act === 'accept' && isCust && deal.state === 'offered'){
    deal.state = 'accepted'; say('customer', 'OK.'); return true;
  }
  /* ざいりょうは なんこでも あげられる（おみせの ざいりょうは へらない）。
     おなじ あいてには ぜんぶで 10こまで。ほしい かずは "How many?" → "Three, please." で きめる */
  if(act === 'howmany' && isShop && (deal.state === 'wanted' || deal.state === 'accepted')){
    let it = null;
    if(shop && shop.alt){
      if(deal.state !== 'wanted' || !cardValidWant(deal.want)) return false;
      if(cardAltUsed(room, deal.customerKey) >= CARD_ALT_TIMES) return false;
      it = { id: 'alt', shape: deal.want.shape, size: deal.want.size, color: deal.want.color };
    }else{
      if(deal.state === 'accepted') it = shop && shop.stock.filter(function(x){ return deal.offer && x.id === deal.offer.id; })[0];
      else it = shop && shop.stock.filter(function(x){ return x.id === body.itemId; })[0];
      if(!it) return false;
      if(deal.state === 'wanted' && !cardSame(it, deal.want)) return false;
      if(cardGaveTo(room, deal.shopKey, deal.customerKey) >= CARD_PAIR_MAX) return false;
    }
    deal.item = { id: it.id, shape: it.shape, size: it.size, color: it.color };
    deal.qty = 0; deal.state = 'howmany';
    say('shop', 'How many?'); return true;
  }
  if(act === 'qty' && isCust && deal.state === 'howmany'){
    const n = Math.floor(Number(body.qty));
    const left = deal.shopKey === CARD_ALT_KEY ? CARD_ALT_QTY : CARD_PAIR_MAX - cardGaveTo(room, deal.shopKey, deal.customerKey);
    if(!(n >= 1) || n > left) return false;
    deal.qty = n; deal.state = 'qtyset';
    say('customer', 'qty:' + n); return true;
  }
  if(act === 'give' && isShop && deal.state === 'qtyset'){
    if(!deal.item || !(deal.qty >= 1)) return false;
    deal.gaveQty = deal.qty;
    deal.state = 'given';
    say('shop', 'Here you are.'); return true;
  }
  if(act === 'thanks' && isCust && deal.state === 'given'){
    deal.state = 'thanked'; say('customer', 'Thank you.'); return true;
  }
  if(act === 'welcome' && isShop && deal.state === 'thanked'){
    deal.state = 'done'; say('shop', "You're welcome."); return true;
  }
  if(act === 'cancel' && (isShop || isCust) && deal.state !== 'done'){
    deal.state = 'done'; say(isShop ? 'shop' : 'customer', 'cancel'); return true;
  }
  return false;
}
function cardPublicDeal(d){
  return { id: d.id, shop: d.shop, customer: d.customer, state: d.state, want: d.want || null, offer: d.offer || null, item: d.item || null, qty: d.qty || 0, gaveQty: d.gaveQty || 0, log: d.log, updatedAt: d.updatedAt };
}
const CARD_SHARES_FILE = path.join(__dirname, 'card_shares.json');
let cardShares = {};
try{ cardShares = JSON.parse(fs.readFileSync(CARD_SHARES_FILE, 'utf8')); }catch(e){ cardShares = {}; }
function saveCardShares(){
  try{ fs.writeFileSync(CARD_SHARES_FILE, JSON.stringify(cardShares)); }catch(e){ console.error('ファイル保存に失敗しました:', e.message); }
  saveCardEx();
}
/* ===== Supabase に ほぞん（デプロイや スリープで きえない） =====
 * Render の 環境変数 SUPABASE_URL / SUPABASE_SERVICE_KEY が あるときだけ つかう。
 * テーブル card_kv(k text primary key, v jsonb, updated_at timestamptz)
 *   ex:<room> = { shops, deals, saves, mode } / sh:<room> = クラスに おくった カード
 * へんこうが あった クラス(room)だけ 5びょうに 1かい まとめて かきこむ。 */
const SB_URL = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
const SB_KEY = process.env.SUPABASE_SERVICE_KEY || '';
const SB_ON = !!(SB_URL && SB_KEY);
const sbSig = {};      // key -> 最後に かきこめた ないようの署名
let sbBusy = null, sbRetry = null;
function sbHeaders(extra){
  return Object.assign({ apikey: SB_KEY, Authorization: 'Bearer ' + SB_KEY, 'Content-Type': 'application/json' }, extra || {});
}
function cardStoreRows(){
  const rooms = {};
  [cardEx.shops, cardEx.deals, cardEx.saves, cardEx.modes, cardEx.gacha, cardEx.reflects, cardEx.fk, cardEx.gifts, cardShares].forEach(function(o){ Object.keys(o || {}).forEach(function(r){ rooms[r] = 1; }); });
  const rows = {};
  Object.keys(rooms).forEach(function(r){
    rows['ex:' + r] = { shops: cardEx.shops[r] || {}, deals: cardEx.deals[r] || [], saves: cardEx.saves[r] || {}, mode: cardEx.modes[r] || null, gacha: (cardEx.gacha || {})[r] || {}, reflects: (cardEx.reflects || {})[r] || {}, fk: (cardEx.fk || {})[r] || null, gifts: (cardEx.gifts || {})[r] || {} };
    if(cardShares[r]) rows['sh:' + r] = cardShares[r];
  });
  return rows;
}
async function cardStoreLoad(){
  if(!SB_ON){ console.log('[card] Supabase 未設定: ファイル保存のみ（Render の ディスクは きえる ことが あります）'); return; }
  try{
    const res = await fetch(SB_URL + '/rest/v1/card_kv?select=k,v&limit=10000', { headers: sbHeaders() });
    if(!res.ok) throw new Error('HTTP ' + res.status + ' ' + (await res.text()).slice(0, 200));
    const rows = await res.json();
    if(rows.length){
      cardEx = { shops: {}, deals: {}, saves: {}, modes: {}, gacha: {}, reflects: {}, fk: {}, gifts: {} }; cardShares = {};
      rows.forEach(function(row){
        const room = row.k.slice(3), v = row.v || {};
        if(row.k.indexOf('ex:') === 0){
          cardEx.shops[room] = v.shops || {}; cardEx.deals[room] = v.deals || []; cardEx.saves[room] = v.saves || {};
          if(v.mode) cardEx.modes[room] = v.mode;
          cardEx.gacha[room] = v.gacha || {}; cardEx.reflects[room] = v.reflects || {}; if(v.fk) cardEx.fk[room] = v.fk; cardEx.gifts[room] = v.gifts || {};
        }else if(row.k.indexOf('sh:') === 0){ cardShares[room] = v; }
        sbSig[row.k] = JSON.stringify(v);
      });
      console.log('[card] Supabase から ' + rows.length + ' けん よみこみ');
    }else{
      console.log('[card] Supabase は からっぽ（さいしょの 5びょう あとに かきこみ）');
      saveCardEx();
    }
  }catch(e){ console.error('[card] Supabase よみこみ しっぱい:', e.message); }
}
function cardStoreFlush(){
  if(!SB_ON) return Promise.resolve();
  if(sbBusy) return sbBusy.then(cardStoreFlush);
  const rows = cardStoreRows(), out = [];
  Object.keys(rows).forEach(function(k){
    const sig = JSON.stringify(rows[k]);
    if(sbSig[k] !== sig) out.push({ k: k, v: rows[k], sig: sig });
  });
  if(!out.length) return Promise.resolve();
  sbBusy = (async function(){
    try{
      for(let i = 0; i < out.length; i += 20){
        const chunk = out.slice(i, i + 20);
        const res = await fetch(SB_URL + '/rest/v1/card_kv?on_conflict=k', {
          method: 'POST',
          headers: sbHeaders({ Prefer: 'resolution=merge-duplicates,return=minimal' }),
          body: JSON.stringify(chunk.map(function(r){ return { k: r.k, v: r.v, updated_at: new Date().toISOString() }; }))
        });
        if(!res.ok) throw new Error('HTTP ' + res.status + ' ' + (await res.text()).slice(0, 200));
        chunk.forEach(function(r){ sbSig[r.k] = r.sig; });
      }
    }catch(e){
      console.error('[card] Supabase かきこみ しっぱい（30びょう あとに やりなおし）:', e.message);
      if(!sbRetry){ sbRetry = setTimeout(function(){ sbRetry = null; saveCardEx(); }, 30000); }
    }
    sbBusy = null;
  })();
  return sbBusy;
}
const SORT_ROOMS_FILE = path.join(__dirname, 'sort_rooms.json');
const SORT_STUDENTS_FILE = path.join(__dirname, 'sort_students.json');
let sortRooms = {};
let sortStudents = {};
function loadSort(){
  try{ sortRooms = JSON.parse(fs.readFileSync(SORT_ROOMS_FILE, 'utf8')); }catch(e){ sortRooms = {}; }
  try{ sortStudents = JSON.parse(fs.readFileSync(SORT_STUDENTS_FILE, 'utf8')); }catch(e){ sortStudents = {}; }
  // 古い形式（まとめて共有）からの引きつぎ
  Object.keys(sortStudents).forEach(function(id){
    const s = sortStudents[id];
    if(!Array.isArray(s.groups)){
      s.groups = (s.shared && Array.isArray(s.shared.groups) ? s.shared.groups : []).map(function(g){
        return { gid: crypto.randomBytes(4).toString('hex'), name: g.name || '', letters: g.letters || [], at: s.shared.at || Date.now(), likes: [] };
      });
    }
    delete s.shared; delete s.likes;
  });
  Object.keys(sortRooms).forEach(function(k){ delete sortRooms[k].spotlight; });
}
function saveSortRooms(){
  try{ fs.writeFileSync(SORT_ROOMS_FILE, JSON.stringify(sortRooms)); }catch(e){ console.error('保存に失敗しました:', e.message); }
}
function saveSortStudents(){
  try{ fs.writeFileSync(SORT_STUDENTS_FILE, JSON.stringify(sortStudents)); }catch(e){ console.error('保存に失敗しました:', e.message); }
}
loadSort();

const SORT_MAX_GROUPS = 8;
function sortFindGroup(room, sid, gid){
  const s = sortStudents[sid];
  if(!s || normalizeRoom(s.room) !== room || !Array.isArray(s.groups)) return null;
  for(let i = 0; i < s.groups.length; i++){ if(s.groups[i].gid === gid) return s.groups[i]; }
  return null;
}
function getSortRoom(room){
  if(!sortRooms[room]) sortRooms[room] = { phase: 'making', hideTitles: true, spot: null, revealed: false, queue: null, qi: 0, picks: [] };
  const r = sortRooms[room];
  if(r.phase !== 'open') r.phase = 'making';
  r.hideTitles = r.hideTitles !== false;
  if(Array.isArray(r.queue)){
    const cur = r.queue[r.qi || 0];
    r.queue = r.queue.filter(function(q){ return !!sortFindGroup(room, q.sid, q.gid); });
    if(!r.queue.length) r.queue = null;
    else if(cur){
      const idx = r.queue.findIndex(function(q){ return q.sid === cur.sid && q.gid === cur.gid; });
      r.qi = idx >= 0 ? idx : Math.min(r.qi || 0, r.queue.length - 1);
    }
  } else { r.queue = null; }
  if(r.queue){ r.spot = { sid: r.queue[r.qi].sid, gid: r.queue[r.qi].gid }; }
  if(!r.spot || !sortFindGroup(room, r.spot.sid, r.spot.gid)){ r.spot = null; }
  if(!r.spot) r.revealed = false;
  r.revealed = !!r.revealed;
  r.picks = (Array.isArray(r.picks) ? r.picks : []).filter(function(q){ return q && !!sortFindGroup(room, q.sid, q.gid); });
  return r;
}

function cleanSortGroup(raw){
  if(!raw || typeof raw !== 'object') return null;
  const gid = typeof raw.gid === 'string' && /^[a-z0-9]{4,20}$/.test(raw.gid) ? raw.gid : '';
  if(!gid) return null;
  const name = String(typeof raw.name === 'string' ? raw.name : '').replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, 24);
  const letters = [];
  (Array.isArray(raw.letters) ? raw.letters : []).forEach(function(L){
    if(typeof L === 'string' && /^[A-Z]$/.test(L) && letters.indexOf(L) < 0) letters.push(L);
  });
  if(!letters.length) return null;
  return { gid: gid, name: name, letters: letters };
}

function sortPlayers(room){
  return Object.keys(sortStudents).filter(function(id){ return normalizeRoom(sortStudents[id].room) === room; });
}

function publicSortItem(id, me){
  const s = sortStudents[id];
  const groups = (s.groups || []).map(function(g){
    const likes = Array.isArray(g.likes) ? g.likes : [];
    const hards = Array.isArray(g.hards) ? g.hards : [];
    return { gid: g.gid, name: g.name, letters: g.letters, at: g.at, likes: likes.length, liked: !!(me && likes.indexOf(me) >= 0), hards: hards.length, hard: !!(me && hards.indexOf(me) >= 0) };
  });
  let latest = 0;
  groups.forEach(function(g){ if(g.at > latest) latest = g.at; });
  return {
    id: id,
    no: s.no || null,
    role: s.role || 'student',
    photo: s.photo ? '/api/sort/photo?id=' + id : null,
    groups: groups,
    sharedAt: latest || null
  };
}

function sortRanking(room){
  const list = [];
  sortPlayers(room).forEach(function(sid){
    (sortStudents[sid].groups || []).forEach(function(g){
      list.push({ sid: sid, gid: g.gid, likes: (g.likes || []).length, at: g.at || 0 });
    });
  });
  list.sort(function(a, b){ return b.likes - a.likes || a.at - b.at; });
  return list;
}

function publicSortState(room, me, anon){
  const r = getSortRoom(room);
  const ids = sortPlayers(room);
  const sharers = ids.filter(function(id){ return (sortStudents[id].groups || []).length > 0; });
  let groupCount = 0;
  sharers.forEach(function(id){ groupCount += sortStudents[id].groups.length; });
  const out = {
    room: room,
    phase: r.phase,
    hideTitles: r.hideTitles,
    spot: r.spot,
    picks: r.picks,
    revealed: r.revealed,
    quiz: r.queue ? { n: r.queue.length, i: r.qi } : null,
    total: ids.length,
    sharedCount: sharers.length,
    groupCount: groupCount
  };
  if(me){
    const st = sortStudents[me];
    out.exists = !!(st && normalizeRoom(st.room) === room);
    out.me = out.exists ? publicSortItem(me, me) : null;
    // 先生が ひらくまでは、ほかの人の わけかたは 見えない（じぶんの ぶんだけ）
    out.items = (r.phase === 'open') ? sharers.map(function(id){ return publicSortItem(id, me); }) : [];
  } else {
    out.items = sharers.map(function(id){ return publicSortItem(id, ''); });
    out.students = ids.map(function(id){
      const s = sortStudents[id];
      return { id: id, no: s.no || null, role: s.role || 'student', photo: s.photo ? '/api/sort/photo?id=' + id : null, shared: (s.groups || []).length > 0, registeredAt: s.registeredAt };
    }).sort(function(a, b){ return (a.registeredAt || 0) - (b.registeredAt || 0); });
  }
  // せんにゅうかん をなくすため、みせる段階では 出席番号・写真を ふせる（自分のぶんと、TVに出している発表のぶんは 出す）
  if(me || anon){
    out.items = out.items.map(function(it){
      const own = !!me && it.id === me;
      const presenting = !!(r.spot && r.spot.sid === it.id);
      if(own || presenting) return it;
      return { id: it.id, no: null, role: 'student', photo: null, anon: true, groups: it.groups, sharedAt: it.sharedAt };
    });
  }
  out.items.sort(function(a, b){ return (b.sharedAt || 0) - (a.sharedAt || 0); });
  // TVに出している問題と、おなじ・にている わけかたを した人も TVに出す（先生・TV用）
  out.similar = [];
  if(!me && r.spot){
    const base = sortFindGroup(room, r.spot.sid, r.spot.gid);
    if(base){
      const A = base.letters || [];
      sortPlayers(room).forEach(function(sid){
        if(sid === r.spot.sid) return;
        (sortStudents[sid].groups || []).forEach(function(g){
          const B = g.letters || [];
          let inter = 0;
          A.forEach(function(L){ if(B.indexOf(L) >= 0) inter++; });
          const uni = A.length + B.length - inter;
          const sim = uni ? inter / uni : 0;
          if(sim >= 0.5){
            const st = sortStudents[sid];
            out.similar.push({ sid: sid, gid: g.gid, no: st.no || null, role: st.role || 'student', photo: st.photo ? '/api/sort/photo?id=' + sid : null, name: g.name, letters: g.letters, same: sim === 1, sim: sim });
          }
        });
      });
      out.similar.sort(function(a, b){ return b.sim - a.sim; });
    }
  }
  return out;
}


/* ============================================================
 * ハロウィン カードあつめ（交換して「ずかん」をコンプリートするゲーム）
 *   /halloween-card（生徒用）/halloween-card-teacher（先生用）/halloween-card-tv（TV用）
 *   room -> { phase: 'waiting' | 'playing', stage: 1|2, handSize: 3|4|5, dealtAt }
 *   生徒 -> { hand:[てふだ], book:[ずかん（いちど持ったカード）], stageDone:{ステージ: {at, ms, rank}} }
 * ============================================================ */
const HWC = require('./public/halloween-card-data.js');
const HWC_ROOMS_FILE = path.join(__dirname, 'hwcard_rooms.json');
const HWC_STUDENTS_FILE = path.join(__dirname, 'hwcard_students.json');
let hwcRooms = {};
let hwcStudents = {};
function loadHwc(){
  try{ hwcRooms = JSON.parse(fs.readFileSync(HWC_ROOMS_FILE, 'utf8')); }catch(e){ hwcRooms = {}; }
  try{ hwcStudents = JSON.parse(fs.readFileSync(HWC_STUDENTS_FILE, 'utf8')); }catch(e){ hwcStudents = {}; }
}
function saveHwcRooms(){
  try{ fs.writeFileSync(HWC_ROOMS_FILE, JSON.stringify(hwcRooms)); }catch(e){ console.error('保存に失敗しました:', e.message); }
}
function saveHwcStudents(){
  try{ fs.writeFileSync(HWC_STUDENTS_FILE, JSON.stringify(hwcStudents)); }catch(e){ console.error('保存に失敗しました:', e.message); }
}
loadHwc();

const hwcOffers = {}; // 依頼した人の id -> { id, room, from, to, give, want, at }
const HWC_OFFER_TTL = 90 * 1000;

function getHwcRoom(room){
  let r = hwcRooms[room];
  if(!r) r = hwcRooms[room] = { phase: 'waiting', stage: 3, handSize: 5, goal: 12, dealtAt: null };
  if(r.phase !== 'playing') r.phase = 'waiting';
  if(!HWC.sets[r.stage]) r.stage = 3;
  if([3, 4, 5, 6, 8, 10].indexOf(r.handSize) < 0) r.handSize = 5;
  if([12, 16, 20, 24].indexOf(r.goal) < 0) r.goal = 12;
  return r;
}
// コンプリートに必要なまいすう（ぜんぶのカードのうち、いくつ集めるか）
function hwcGoal(r){ return Math.min(r.goal || 12, hwcSet(r.stage).cards.length); }
function hwcSet(stage){ return HWC.sets[stage] || HWC.sets[3]; }
function hwcShuffle(a){
  for(let i = a.length - 1; i > 0; i--){
    const j = Math.floor(Math.random() * (i + 1));
    const t = a[i]; a[i] = a[j]; a[j] = t;
  }
  return a;
}
function hwcUnique(a){ return a.filter(function(v, i){ return a.indexOf(v) === i; }); }

// 全員ぶんのカードの山をつくる。★レアは少なめ、どのカードも最低1まいは入れる。
function hwcDeck(total, stage, regularOnly){
  const cards = hwcSet(stage).cards.filter(function(c){ return !regularOnly || !c.rare; });
  const n = cards.length;
  if(total < n){
    return hwcShuffle(cards.map(function(c){ return c.id; })).slice(0, total);
  }
  const w = cards.map(function(c){ return c.rare ? 0.5 : 1; });
  const sw = w.reduce(function(a, b){ return a + b; }, 0);
  const minCopies = total >= n * 2 ? 2 : 1;
  const copies = w.map(function(x){ return Math.max(minCopies, Math.floor(total * x / sw)); });
  let sum = copies.reduce(function(a, b){ return a + b; }, 0);
  let i = 0, guard = 0;
  while(sum < total && guard++ < 100000){
    const k = i++ % n;
    if(!cards[k].rare){ copies[k]++; sum++; }
  }
  guard = 0;
  while(sum > total && guard++ < 100000){
    let mi = 0;
    for(let k = 1; k < n; k++){ if(copies[k] > copies[mi]) mi = k; }
    if(copies[mi] <= minCopies) break;
    copies[mi]--; sum--;
  }
  const deck = [];
  copies.forEach(function(c, k){ for(let m = 0; m < c; m++) deck.push(cards[k].id); });
  return hwcShuffle(deck);
}
// あとから入った子には、ランダムに配る（★レアは出にくい）
function hwcRandomHand(stage, size){
  const all = hwcSet(stage).cards;
  const rareCards = all.filter(function(c){ return c.rare; });
  const cards = rareCards.length ? all.filter(function(c){ return !c.rare; }) : all;
  const w = cards.map(function(c){ return c.rare ? 0.5 : 1; });
  const sw = w.reduce(function(a, b){ return a + b; }, 0);
  const hand = [];
  for(let m = 0; m < size; m++){
    let x = Math.random() * sw, k = 0;
    while(k < cards.length - 1 && x >= w[k]){ x -= w[k]; k++; }
    hand.push(cards[k].id);
  }
  if(rareCards.length){
    hand[Math.floor(Math.random() * size)] = rareCards[Math.floor(Math.random() * rareCards.length)].id;
  }
  return hand;
}
function hwcPlayers(room){
  return Object.keys(hwcStudents).filter(function(id){ return normalizeRoom(hwcStudents[id].room) === room; });
}
function hwcDealRoom(room){
  const r = getHwcRoom(room);
  const ids = hwcPlayers(room);
  // 全員に★レアを1まいは ひとつ確定でくばる（のこりは ふつうのカード）
  const rares = hwcSet(r.stage).cards.filter(function(c){ return c.rare; }).map(function(c){ return c.id; });
  const nRare = rares.length ? 1 : 0;
  const deck = hwcDeck(ids.length * (r.handSize - nRare), r.stage, nRare > 0);
  let rarePool = [];
  ids.forEach(function(id, i){
    const s = hwcStudents[id];
    if(nRare){
      if(!rarePool.length) rarePool = hwcShuffle(rares.slice());
      const k = r.handSize - 1;
      s.hand = hwcShuffle([rarePool.pop()].concat(deck.slice(i * k, (i + 1) * k)));
    } else {
      s.hand = deck.slice(i * r.handSize, (i + 1) * r.handSize);
    }
    s.book = hwcUnique(s.hand);
    if(s.stageDone) delete s.stageDone[r.stage];
    s.swaps = 0;
    s.notice = null;
    s.updatedAt = Date.now();
  });
  Object.keys(hwcOffers).forEach(function(k){ if(hwcOffers[k].room === room) delete hwcOffers[k]; });
  r.phase = 'playing';
  r.dealtAt = Date.now();
  saveHwcRooms();
  saveHwcStudents();
}
function hwcName(st){ return { no: st.no || null, role: st.role || 'student' }; }
function pruneHwcOffers(){
  const now = Date.now();
  Object.keys(hwcOffers).forEach(function(k){
    const o = hwcOffers[k];
    const a = hwcStudents[o.from], b = hwcStudents[o.to];
    if(!a || !b){ delete hwcOffers[k]; return; }
    if(now - o.at > HWC_OFFER_TTL){
      a.notice = { kind: 'expired', at: now, withNo: b.no || null, withRole: b.role || 'student' };
      delete hwcOffers[k];
    }
  });
}
// ずかん（book）が全部そろったらコンプリート
function hwcCheckDone(st, now){
  const room = normalizeRoom(st.room);
  const r = getHwcRoom(room);
  const n = hwcGoal(r);
  if(st.stageDone && st.stageDone[r.stage]) return false;
  if(!Array.isArray(st.book) || st.book.length < n) return false;
  if(!st.stageDone) st.stageDone = {};
  let rank = null;
  if(st.role !== 'teacher'){
    rank = 1 + hwcPlayers(room).filter(function(id){
      const x = hwcStudents[id];
      return x.role !== 'teacher' && x.stageDone && x.stageDone[r.stage];
    }).length;
  }
  st.stageDone[r.stage] = { at: now, ms: now - (r.dealtAt || now), rank: rank };
  return true;
}
function hwcSwap(a, give, b, want, now){
  const ai = a.hand.indexOf(give), bi = b.hand.indexOf(want);
  a.hand[ai] = want;
  b.hand[bi] = give;
  const aNew = a.book.indexOf(want) < 0;
  const bNew = b.book.indexOf(give) < 0;
  if(aNew) a.book.push(want);
  if(bNew) b.book.push(give);
  a.swaps = (a.swaps || 0) + 1;
  b.swaps = (b.swaps || 0) + 1;
  a.updatedAt = now; b.updatedAt = now;
  const doneA = hwcCheckDone(a, now);
  const doneB = hwcCheckDone(b, now);
  a.notice = { kind: 'done', at: now, withNo: b.no || null, withRole: b.role || 'student', got: want, gave: give, isNew: aNew, complete: doneA };
  b.notice = { kind: 'done', at: now, withNo: a.no || null, withRole: a.role || 'student', got: give, gave: want, isNew: bNew, complete: doneB };
  return { aNew: aNew, bNew: bNew, doneA: doneA, doneB: doneB };
}
function hwcMe(st){
  pruneHwcOffers();
  const room = normalizeRoom(st.room);
  const r = getHwcRoom(room);
  const set = hwcSet(r.stage);
  const hand = Array.isArray(st.hand) ? st.hand : [];
  const book = Array.isArray(st.book) ? st.book : [];
  const incoming = [];
  Object.keys(hwcOffers).forEach(function(k){
    const o = hwcOffers[k];
    const from = hwcStudents[o.from];
    if(o.to === st.id && from){
      incoming.push({
        id: o.id, from: o.from, fromNo: from.no || null, fromRole: from.role || 'student',
        fromPhoto: from.photo ? '/api/hwcard/photo?id=' + from.id : null,
        give: o.give, want: o.want,
        haveWant: hand.indexOf(o.want) >= 0,
        giveIsNew: book.indexOf(o.give) < 0
      });
    }
  });
  const mine = hwcOffers[st.id];
  const outTo = mine ? hwcStudents[mine.to] : null;
  const outgoing = (mine && outTo) ? { id: mine.id, to: mine.to, toNo: outTo.no || null, toRole: outTo.role || 'student', give: mine.give, want: mine.want } : null;
  return {
    exists: true,
    id: st.id,
    room: room,
    phase: r.phase,
    stage: r.stage,
    stageTitle: set.title,
    handSize: r.handSize,
    goal: r.goal,
    dealtAt: r.dealtAt,
    total: hwcGoal(r),
    cardCount: set.cards.length,
    hand: hand,
    book: book,
    swaps: st.swaps || 0,
    done: (st.stageDone && st.stageDone[r.stage]) || null,
    stageDone: st.stageDone || {},
    incoming: incoming,
    outgoing: outgoing,
    notice: (st.notice && Date.now() - st.notice.at < 30000) ? st.notice : null,
    players: hwcPlayers(room).length,
    serverNow: Date.now()
  };
}
function hwcPublicState(room){
  const r = getHwcRoom(room);
  const set = hwcSet(r.stage);
  const counts = {};
  set.cards.forEach(function(c){ counts[c.id] = 0; });
  const students = hwcPlayers(room).map(function(id){
    const s = hwcStudents[id];
    (Array.isArray(s.hand) ? s.hand : []).forEach(function(t){ if(counts[t] !== undefined) counts[t]++; });
    return {
      id: id,
      no: s.no || null,
      role: s.role || 'student',
      photo: s.photo ? '/api/hwcard/photo?id=' + id : null,
      bookCount: Array.isArray(s.book) ? s.book.length : 0,
      done: (s.stageDone && s.stageDone[r.stage]) || null,
      stageDone: s.stageDone || {},
      swaps: s.swaps || 0,
      dealt: Array.isArray(s.hand),
      registeredAt: s.registeredAt,
      updatedAt: s.updatedAt
    };
  });
  return {
    room: room,
    phase: r.phase,
    stage: r.stage,
    stageTitle: set.title,
    handSize: r.handSize,
    goal: r.goal,
    dealtAt: r.dealtAt,
    total: hwcGoal(r),
    cardCount: set.cards.length,
    counts: counts,
    students: students,
    serverNow: Date.now()
  };
}


/* ============================================================
 * クリスマス カードあつめ（交換して「ずかん」をコンプリートするゲーム）
 *   /christmas-card（生徒用）/christmas-card-teacher（先生用）/christmas-card-tv（TV用）
 *   room -> { phase: 'waiting' | 'playing', stage: 1|2, handSize: 3|4|5, dealtAt }
 *   生徒 -> { hand:[てふだ], book:[ずかん（いちど持ったカード）], stageDone:{ステージ: {at, ms, rank}} }
 * ============================================================ */
const XMC = require('./public/christmas-card-data.js');
const XMC_ROOMS_FILE = path.join(__dirname, 'xmcard_rooms.json');
const XMC_STUDENTS_FILE = path.join(__dirname, 'xmcard_students.json');
let xmcRooms = {};
let xmcStudents = {};
function loadXmc(){
  try{ xmcRooms = JSON.parse(fs.readFileSync(XMC_ROOMS_FILE, 'utf8')); }catch(e){ xmcRooms = {}; }
  try{ xmcStudents = JSON.parse(fs.readFileSync(XMC_STUDENTS_FILE, 'utf8')); }catch(e){ xmcStudents = {}; }
}
function saveXmcRooms(){
  try{ fs.writeFileSync(XMC_ROOMS_FILE, JSON.stringify(xmcRooms)); }catch(e){ console.error('保存に失敗しました:', e.message); }
}
function saveXmcStudents(){
  try{ fs.writeFileSync(XMC_STUDENTS_FILE, JSON.stringify(xmcStudents)); }catch(e){ console.error('保存に失敗しました:', e.message); }
}
loadXmc();

const xmcOffers = {}; // 依頼した人の id -> { id, room, from, to, give, want, at }
const XMC_OFFER_TTL = 90 * 1000;

function getXmcRoom(room){
  let r = xmcRooms[room];
  if(!r) r = xmcRooms[room] = { phase: 'waiting', stage: 3, handSize: 5, goal: 12, dealtAt: null };
  if(r.phase !== 'playing') r.phase = 'waiting';
  if(!XMC.sets[r.stage]) r.stage = 3;
  if([3, 4, 5, 6, 8, 10].indexOf(r.handSize) < 0) r.handSize = 5;
  if([12, 16, 20, 24].indexOf(r.goal) < 0) r.goal = 12;
  return r;
}
// コンプリートに必要なまいすう（ぜんぶのカードのうち、いくつ集めるか）
function xmcGoal(r){ return Math.min(r.goal || 12, xmcSet(r.stage).cards.length); }
function xmcSet(stage){ return XMC.sets[stage] || XMC.sets[3]; }
function xmcShuffle(a){
  for(let i = a.length - 1; i > 0; i--){
    const j = Math.floor(Math.random() * (i + 1));
    const t = a[i]; a[i] = a[j]; a[j] = t;
  }
  return a;
}
function xmcUnique(a){ return a.filter(function(v, i){ return a.indexOf(v) === i; }); }

// 全員ぶんのカードの山をつくる。★レアは少なめ、どのカードも最低1まいは入れる。
function xmcDeck(total, stage, regularOnly){
  const cards = xmcSet(stage).cards.filter(function(c){ return !regularOnly || !c.rare; });
  const n = cards.length;
  if(total < n){
    return xmcShuffle(cards.map(function(c){ return c.id; })).slice(0, total);
  }
  const w = cards.map(function(c){ return c.rare ? 0.5 : 1; });
  const sw = w.reduce(function(a, b){ return a + b; }, 0);
  const minCopies = total >= n * 2 ? 2 : 1;
  const copies = w.map(function(x){ return Math.max(minCopies, Math.floor(total * x / sw)); });
  let sum = copies.reduce(function(a, b){ return a + b; }, 0);
  let i = 0, guard = 0;
  while(sum < total && guard++ < 100000){
    const k = i++ % n;
    if(!cards[k].rare){ copies[k]++; sum++; }
  }
  guard = 0;
  while(sum > total && guard++ < 100000){
    let mi = 0;
    for(let k = 1; k < n; k++){ if(copies[k] > copies[mi]) mi = k; }
    if(copies[mi] <= minCopies) break;
    copies[mi]--; sum--;
  }
  const deck = [];
  copies.forEach(function(c, k){ for(let m = 0; m < c; m++) deck.push(cards[k].id); });
  return xmcShuffle(deck);
}
// あとから入った子には、ランダムに配る（★レアは出にくい）
function xmcRandomHand(stage, size){
  const all = xmcSet(stage).cards;
  const rareCards = all.filter(function(c){ return c.rare; });
  const cards = rareCards.length ? all.filter(function(c){ return !c.rare; }) : all;
  const w = cards.map(function(c){ return c.rare ? 0.5 : 1; });
  const sw = w.reduce(function(a, b){ return a + b; }, 0);
  const hand = [];
  for(let m = 0; m < size; m++){
    let x = Math.random() * sw, k = 0;
    while(k < cards.length - 1 && x >= w[k]){ x -= w[k]; k++; }
    hand.push(cards[k].id);
  }
  if(rareCards.length){
    hand[Math.floor(Math.random() * size)] = rareCards[Math.floor(Math.random() * rareCards.length)].id;
  }
  return hand;
}
function xmcPlayers(room){
  return Object.keys(xmcStudents).filter(function(id){ return normalizeRoom(xmcStudents[id].room) === room; });
}
function xmcDealRoom(room){
  const r = getXmcRoom(room);
  const ids = xmcPlayers(room);
  // 全員に★レアを1まいは ひとつ確定でくばる（のこりは ふつうのカード）
  const rares = xmcSet(r.stage).cards.filter(function(c){ return c.rare; }).map(function(c){ return c.id; });
  const nRare = rares.length ? 1 : 0;
  const deck = xmcDeck(ids.length * (r.handSize - nRare), r.stage, nRare > 0);
  let rarePool = [];
  ids.forEach(function(id, i){
    const s = xmcStudents[id];
    if(nRare){
      if(!rarePool.length) rarePool = xmcShuffle(rares.slice());
      const k = r.handSize - 1;
      s.hand = xmcShuffle([rarePool.pop()].concat(deck.slice(i * k, (i + 1) * k)));
    } else {
      s.hand = deck.slice(i * r.handSize, (i + 1) * r.handSize);
    }
    s.book = xmcUnique(s.hand);
    if(s.stageDone) delete s.stageDone[r.stage];
    s.swaps = 0;
    s.notice = null;
    s.updatedAt = Date.now();
  });
  Object.keys(xmcOffers).forEach(function(k){ if(xmcOffers[k].room === room) delete xmcOffers[k]; });
  r.phase = 'playing';
  r.dealtAt = Date.now();
  saveXmcRooms();
  saveXmcStudents();
}
function xmcName(st){ return { no: st.no || null, role: st.role || 'student' }; }
function pruneXmcOffers(){
  const now = Date.now();
  Object.keys(xmcOffers).forEach(function(k){
    const o = xmcOffers[k];
    const a = xmcStudents[o.from], b = xmcStudents[o.to];
    if(!a || !b){ delete xmcOffers[k]; return; }
    if(now - o.at > XMC_OFFER_TTL){
      a.notice = { kind: 'expired', at: now, withNo: b.no || null, withRole: b.role || 'student' };
      delete xmcOffers[k];
    }
  });
}
// ずかん（book）が全部そろったらコンプリート
function xmcCheckDone(st, now){
  const room = normalizeRoom(st.room);
  const r = getXmcRoom(room);
  const n = xmcGoal(r);
  if(st.stageDone && st.stageDone[r.stage]) return false;
  if(!Array.isArray(st.book) || st.book.length < n) return false;
  if(!st.stageDone) st.stageDone = {};
  let rank = null;
  if(st.role !== 'teacher'){
    rank = 1 + xmcPlayers(room).filter(function(id){
      const x = xmcStudents[id];
      return x.role !== 'teacher' && x.stageDone && x.stageDone[r.stage];
    }).length;
  }
  st.stageDone[r.stage] = { at: now, ms: now - (r.dealtAt || now), rank: rank };
  return true;
}
function xmcSwap(a, give, b, want, now){
  const ai = a.hand.indexOf(give), bi = b.hand.indexOf(want);
  a.hand[ai] = want;
  b.hand[bi] = give;
  const aNew = a.book.indexOf(want) < 0;
  const bNew = b.book.indexOf(give) < 0;
  if(aNew) a.book.push(want);
  if(bNew) b.book.push(give);
  a.swaps = (a.swaps || 0) + 1;
  b.swaps = (b.swaps || 0) + 1;
  a.updatedAt = now; b.updatedAt = now;
  const doneA = xmcCheckDone(a, now);
  const doneB = xmcCheckDone(b, now);
  a.notice = { kind: 'done', at: now, withNo: b.no || null, withRole: b.role || 'student', got: want, gave: give, isNew: aNew, complete: doneA };
  b.notice = { kind: 'done', at: now, withNo: a.no || null, withRole: a.role || 'student', got: give, gave: want, isNew: bNew, complete: doneB };
  return { aNew: aNew, bNew: bNew, doneA: doneA, doneB: doneB };
}
function xmcMe(st){
  pruneXmcOffers();
  const room = normalizeRoom(st.room);
  const r = getXmcRoom(room);
  const set = xmcSet(r.stage);
  const hand = Array.isArray(st.hand) ? st.hand : [];
  const book = Array.isArray(st.book) ? st.book : [];
  const incoming = [];
  Object.keys(xmcOffers).forEach(function(k){
    const o = xmcOffers[k];
    const from = xmcStudents[o.from];
    if(o.to === st.id && from){
      incoming.push({
        id: o.id, from: o.from, fromNo: from.no || null, fromRole: from.role || 'student',
        fromPhoto: from.photo ? '/api/xmcard/photo?id=' + from.id : null,
        give: o.give, want: o.want,
        haveWant: hand.indexOf(o.want) >= 0,
        giveIsNew: book.indexOf(o.give) < 0
      });
    }
  });
  const mine = xmcOffers[st.id];
  const outTo = mine ? xmcStudents[mine.to] : null;
  const outgoing = (mine && outTo) ? { id: mine.id, to: mine.to, toNo: outTo.no || null, toRole: outTo.role || 'student', give: mine.give, want: mine.want } : null;
  return {
    exists: true,
    id: st.id,
    room: room,
    phase: r.phase,
    stage: r.stage,
    stageTitle: set.title,
    handSize: r.handSize,
    goal: r.goal,
    dealtAt: r.dealtAt,
    total: xmcGoal(r),
    cardCount: set.cards.length,
    hand: hand,
    book: book,
    swaps: st.swaps || 0,
    done: (st.stageDone && st.stageDone[r.stage]) || null,
    stageDone: st.stageDone || {},
    incoming: incoming,
    outgoing: outgoing,
    notice: (st.notice && Date.now() - st.notice.at < 30000) ? st.notice : null,
    players: xmcPlayers(room).length,
    serverNow: Date.now()
  };
}
function xmcPublicState(room){
  const r = getXmcRoom(room);
  const set = xmcSet(r.stage);
  const counts = {};
  set.cards.forEach(function(c){ counts[c.id] = 0; });
  const students = xmcPlayers(room).map(function(id){
    const s = xmcStudents[id];
    (Array.isArray(s.hand) ? s.hand : []).forEach(function(t){ if(counts[t] !== undefined) counts[t]++; });
    return {
      id: id,
      no: s.no || null,
      role: s.role || 'student',
      photo: s.photo ? '/api/xmcard/photo?id=' + id : null,
      bookCount: Array.isArray(s.book) ? s.book.length : 0,
      done: (s.stageDone && s.stageDone[r.stage]) || null,
      stageDone: s.stageDone || {},
      swaps: s.swaps || 0,
      dealt: Array.isArray(s.hand),
      registeredAt: s.registeredAt,
      updatedAt: s.updatedAt
    };
  });
  return {
    room: room,
    phase: r.phase,
    stage: r.stage,
    stageTitle: set.title,
    handSize: r.handSize,
    goal: r.goal,
    dealtAt: r.dealtAt,
    total: xmcGoal(r),
    cardCount: set.cards.length,
    counts: counts,
    students: students,
    serverNow: Date.now()
  };
}



/* ============================================================
 * イニシャルカード交換ゲーム（Let's Try! 1 Unit6 ALPHABET）
 *   /initial（生徒用）/initial-teacher（先生用）/initial-tv（TV用）
 *   room -> { phase: 'making' | 'playing', dealtAt }
 *   生徒 -> { made:[苗字,名前のイニシャル], hand:[2枚], dealt:[配布時の2枚], ... }
 * ============================================================ */
const INITIAL_ROOMS_FILE = path.join(__dirname, 'initial_rooms.json');
const INITIAL_STUDENTS_FILE = path.join(__dirname, 'initial_students.json');
let initialRooms = {};
let initialStudents = {};
function loadInitial(){
  try{ initialRooms = JSON.parse(fs.readFileSync(INITIAL_ROOMS_FILE, 'utf8')); }catch(e){ initialRooms = {}; }
  try{ initialStudents = JSON.parse(fs.readFileSync(INITIAL_STUDENTS_FILE, 'utf8')); }catch(e){ initialStudents = {}; }
}
function saveInitialRooms(){
  try{ fs.writeFileSync(INITIAL_ROOMS_FILE, JSON.stringify(initialRooms)); }catch(e){ console.error('保存に失敗しました:', e.message); }
}
function saveInitialStudents(){
  try{ fs.writeFileSync(INITIAL_STUDENTS_FILE, JSON.stringify(initialStudents)); }catch(e){ console.error('保存に失敗しました:', e.message); }
}
loadInitial();

function getInitialRoom(room){
  if(!initialRooms[room]) initialRooms[room] = { phase: 'making', dealtAt: null };
  // mode: 'endless'=先生が終了を押すまで何周でも / 'single'=全員が1周クリアしたら自動で終了
  if(initialRooms[room].mode !== 'single') initialRooms[room].mode = 'endless';
  if(initialRooms[room].phase !== 'playing' && initialRooms[room].phase !== 'finished') initialRooms[room].phase = 'making';
  return initialRooms[room];
}
// ひらがな（カタカナ・のばす棒・空白もOK）だけの名前か。最大12文字。
function cleanKanaName(v){
  if(typeof v !== 'string') return '';
  const t = v.replace(/[\s\u3000]+/g, '').slice(0, 12);
  return /^[\u3041-\u3096\u30A1-\u30FA\u30FC]+$/.test(t) ? t : '';
}
function initialNameOf(st){
  if(st.role === 'teacher' && !st.family && !st.given) return '';
  const f = st.family || '', g = st.given || '';
  return (f && g) ? (f + ' ' + g) : (f || g || '');
}
function isInitialLetter(v){ return typeof v === 'string' && /^[A-Z]$/.test(v); }
function isInitialPair(a){ return Array.isArray(a) && a.length === 2 && isInitialLetter(a[0]) && isInitialLetter(a[1]); }
// 自分のイニシャルのうち、手元にそろっている枚数（0〜2）
function initialMatchCount(made, hand){
  if(!isInitialPair(made) || !isInitialPair(hand)) return 0;
  const rest = hand.slice();
  let n = 0;
  made.forEach(function(c){
    const i = rest.indexOf(c);
    if(i >= 0){ n++; rest.splice(i, 1); }
  });
  return n;
}
// いま集めている目標のカード（1周め=自分のイニシャル、2周め以降=ともだちのイニシャル）
function initialTarget(st){ return isInitialPair(st.target) ? st.target : st.made; }
function initialLapCount(st){ return Array.isArray(st.laps) ? st.laps.length : 0; }
function initialTargetFrom(st){
  const o = st.targetFrom && initialStudents[st.targetFrom] ? initialStudents[st.targetFrom] : st;
  return {
    id: o.id,
    self: o.id === st.id,
    no: o.no || null,
    role: o.role || 'student',
    name: initialNameOf(o),
    photo: o.photo ? '/api/initial/photo?id=' + o.id : null
  };
}
// 交換の依頼（メモリ上のみ。再起動で消えてよい）。生徒id -> { id, room, from, to, giveIdx, give, at }
const initialOffers = {};
const INITIAL_OFFER_TTL = 90 * 1000;
function pruneInitialOffers(){
  const now = Date.now();
  Object.keys(initialOffers).forEach(function(k){
    const o = initialOffers[k];
    const a = initialStudents[o.from], b = initialStudents[o.to];
    if(!a || !b){ delete initialOffers[k]; return; }
    if(now - o.at > INITIAL_OFFER_TTL){
      a.notice = { kind: 'expired', at: now, no: b.no || null, role: b.role || 'student', name: initialNameOf(b) };
      delete initialOffers[k];
    }
  });
}
function initialLabel(st){
  return { no: st.no || null, role: st.role || 'student' };
}
function initialMe(st){
  pruneInitialOffers();
  const incoming = [];
  Object.keys(initialOffers).forEach(function(k){
    const o = initialOffers[k];
    if(o.to === st.id && initialStudents[o.from]){
      incoming.push({ id: o.id, from: o.from, fromNo: initialStudents[o.from].no || null, fromRole: initialStudents[o.from].role || 'student', fromName: initialNameOf(initialStudents[o.from]), give: o.give });
    }
  });
  const mine = initialOffers[st.id];
  const outgoing = mine && initialStudents[mine.to]
    ? { id: mine.id, to: mine.to, toNo: initialStudents[mine.to].no || null, toRole: initialStudents[mine.to].role || 'student', toName: initialNameOf(initialStudents[mine.to]), giveIdx: mine.giveIdx }
    : null;
  return {
    incoming: incoming,
    outgoing: outgoing,
    notice: (st.notice && Date.now() - st.notice.at < 30000) ? st.notice : null,
    name: initialNameOf(st),
    family: st.family || '',
    given: st.given || '',
    made: isInitialPair(st.made) ? st.made : null,
    target: isInitialPair(initialTarget(st)) ? initialTarget(st) : null,
    targetFrom: initialTargetFrom(st),
    hand: isInitialPair(st.hand) ? st.hand : null,
    matched: initialMatchCount(initialTarget(st), st.hand),
    laps: initialLapCount(st),
    clearedAt: st.clearedAt || null
  };
}
// クリアしたら、つぎの周へ（配った順にならんだ「ともだち」のイニシャルを、つぎの目標にする）
function advanceInitialRound(st){
  const r = initialRooms[normalizeRoom(st.room)];
  const order = r && Array.isArray(r.order) ? r.order : null;
  const k = order ? order.indexOf(st.id) : -1;
  if(k < 0) return false;
  const n = order.length;
  let round = st.round || 1;
  for(let t = 0; t < n; t++){
    round++;
    const ownerId = order[(k + round - 1) % n];
    const o = initialStudents[ownerId];
    if(!o || !isInitialPair(o.made)) continue;
    if(initialMatchCount(o.made, st.hand) === 2) continue; // もう手元にそろっている目標はとばす
    st.round = round;
    st.target = o.made.slice();
    st.targetFrom = ownerId;
    return true;
  }
  return false;
}
// 手札が目標とそろっていたら1周クリアとして記録して、つぎの周へ進める
function checkInitialLap(st, now){
  if(!isInitialPair(st.made) || !isInitialPair(st.hand)) return false;
  if(initialMatchCount(initialTarget(st), st.hand) !== 2) return false;
  if(!Array.isArray(st.laps)) st.laps = [];
  const room = normalizeRoom(st.room);
  if(getInitialRoom(room).mode === 'single'){
    // 1周で終了モード：最初のクリアだけ記録（クリア後は、ほかの友だちのために交換だけつづける）
    if(st.laps.length > 0) return false;
    st.laps.push({ round: 1, at: now });
    if(!st.clearedAt) st.clearedAt = now;
    st.pendingAdvance = true;
    maybeAutoFinishInitial(room);
    return true;
  }
  st.laps.push({ round: st.laps.length + 1, at: now });
  if(!st.clearedAt) st.clearedAt = now;
  advanceInitialRound(st);
  return true;
}
// 1周で終了モード：全員が1周クリアしたら、じどうでゲームを終了する
function maybeAutoFinishInitial(room){
  const r = getInitialRoom(room);
  if(r.mode !== 'single' || r.phase !== 'playing') return false;
  const order = Array.isArray(r.order) ? r.order : [];
  const players = order.filter(function(id){
    const x = initialStudents[id];
    return x && isInitialPair(x.made) && isInitialPair(x.hand);
  });
  if(players.length < 2) return false;
  const all = players.every(function(id){ return initialLapCount(initialStudents[id]) >= 1; });
  if(!all) return false;
  r.phase = 'finished';
  r.finishedAt = Date.now();
  r.autoFinished = true;
  saveInitialRooms();
  return true;
}
function publicInitialList(room){
  const list = Object.keys(initialStudents).filter(function(id){
    return normalizeRoom(initialStudents[id].room) === room;
  }).map(function(id){
    const s = initialStudents[id];
    const laps = initialLapCount(s);
    return {
      id: id,
      no: s.no || null,
      role: s.role || 'student',
      name: initialNameOf(s),
      photo: s.photo ? '/api/initial/photo?id=' + id : null,
      made: isInitialPair(s.made) ? s.made : null,
      target: isInitialPair(initialTarget(s)) ? initialTarget(s) : null,
      targetFrom: initialTargetFrom(s),
      hand: isInitialPair(s.hand) ? s.hand : null,
      matched: initialMatchCount(initialTarget(s), s.hand),
      lapCount: laps,
      lastLapAt: laps ? s.laps[laps - 1].at : null,
      exchanges: s.exchanges || 0,
      hints: s.hints || 0,
      clearedAt: s.clearedAt || null,
      registeredAt: s.registeredAt,
      updatedAt: s.updatedAt
    };
  }).sort(function(a, b){
    // 周回数が多い順。同じなら、早くその周回数に届いた順。まだの人はそろった枚数が多い順。
    if(b.lapCount !== a.lapCount) return b.lapCount - a.lapCount;
    if(a.lapCount && b.lapCount) return a.lastLapAt - b.lastLapAt;
    if(b.matched !== a.matched) return b.matched - a.matched;
    return a.registeredAt - b.registeredAt;
  });
  list.forEach(function(s, idx){ s.rank = idx + 1; });
  return list;
}
// 2人のカードを、同時に1枚ずつ入れかえる（カードの総数は変わらない）
function swapInitialCards(a, ai, b, bi, now){
  const tmp = a.hand[ai];
  a.hand[ai] = b.hand[bi];
  b.hand[bi] = tmp;
  a.exchanges = (a.exchanges || 0) + 1;
  b.exchanges = (b.exchanges || 0) + 1;
  a.updatedAt = now; b.updatedAt = now;
  // 手札が変わった2人が出していた依頼は無効にする
  delete initialOffers[a.id];
  delete initialOffers[b.id];
  const lapA = checkInitialLap(a, now);
  const lapB = checkInitialLap(b, now);
  return { lapA: lapA, lapB: lapB };
}
// 全員のカードを集めてシャッフルし、2枚ずつ配りなおす。最初から自分のイニシャルがそろう人が出ないようにする（できる範囲で）。
function dealInitialCards(room){
  const ids = Object.keys(initialStudents).filter(function(id){
    const s = initialStudents[id];
    return normalizeRoom(s.room) === room && isInitialPair(s.made);
  });
  if(ids.length < 2) return { ok: false, count: ids.length };
  const pool = [];
  ids.forEach(function(id){ pool.push(initialStudents[id].made[0], initialStudents[id].made[1]); });
  function shuffle(a){
    for(let i = a.length - 1; i > 0; i--){
      const j = Math.floor(Math.random() * (i + 1));
      const t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  // 配られたカードが、その人自身のイニシャルと同じ文字になる「もったいない」位置の数
  function ownCount(p){
    let c = 0;
    for(let k = 0; k < ids.length; k++){
      const m = initialStudents[ids[k]].made;
      if(m.indexOf(p[k * 2]) >= 0) c++;
      if(m.indexOf(p[k * 2 + 1]) >= 0) c++;
    }
    return c;
  }
  function isOwn(p, pos){
    return initialStudents[ids[pos >> 1]].made.indexOf(p[pos]) >= 0;
  }
  // できるだけ、2枚とも自分のイニシャルではないカードを配る（ランダム配置から、ぶつかった位置を入れかえて直す）
  let best = null, bestCost = Infinity;
  for(let t = 0; t < 20 && bestCost > 0; t++){
    const p = shuffle(pool.slice());
    let cost = ownCount(p);
    for(let it = 0; it < 3000 && cost > 0; it++){
      const bad = [];
      for(let pos = 0; pos < p.length; pos++){ if(isOwn(p, pos)) bad.push(pos); }
      if(bad.length === 0) break;
      const a = bad[Math.floor(Math.random() * bad.length)];
      const b = Math.floor(Math.random() * p.length);
      if(a === b) continue;
      const before = (isOwn(p, a) ? 1 : 0) + (isOwn(p, b) ? 1 : 0);
      const tmp = p[a]; p[a] = p[b]; p[b] = tmp;
      const after = (isOwn(p, a) ? 1 : 0) + (isOwn(p, b) ? 1 : 0);
      if(after <= before){ cost += after - before; } else { const t2 = p[a]; p[a] = p[b]; p[b] = t2; }
    }
    if(cost < bestCost){ best = p.slice(); bestCost = cost; }
  }
  // 万一、最初からクリアになる人が出てしまう場合は、ランダムで引きなおして減らす
  function clearedCount(p){
    let c = 0;
    ids.forEach(function(id, k){
      if(initialMatchCount(initialStudents[id].made, [p[k * 2], p[k * 2 + 1]]) === 2) c++;
    });
    return c;
  }
  if(clearedCount(best) > 0){
    for(let t = 0; t < 300; t++){
      const p = shuffle(pool.slice());
      if(clearedCount(p) < clearedCount(best)){ best = p; }
      if(clearedCount(best) === 0) break;
    }
  }
  const now = Date.now();
  ids.forEach(function(id, k){
    const s = initialStudents[id];
    s.hand = [best[k * 2], best[k * 2 + 1]];
    s.dealt = s.hand.slice();
    s.exchanges = 0;
    s.hints = 0;
    s.clearedAt = null;
    s.laps = [];
    s.pendingAdvance = false;
    s.round = 1;
    s.target = s.made.slice();
    s.targetFrom = id;
    s.updatedAt = now;
  });
  getInitialRoom(room).order = ids.slice();
  Object.keys(initialOffers).forEach(function(k){ if(initialOffers[k].room === room) delete initialOffers[k]; });
  ids.forEach(function(id){ checkInitialLap(initialStudents[id], now); });
  // カードを作っていない人（あとから来た人など）は、配りなおされるまで待つ
  Object.keys(initialStudents).forEach(function(id){
    const s = initialStudents[id];
    if(normalizeRoom(s.room) === room && ids.indexOf(id) < 0){
      s.hand = null; s.dealt = null; s.exchanges = 0; s.clearedAt = null; s.laps = []; s.round = 1; s.target = null; s.targetFrom = null;
    }
  });
  const r = getInitialRoom(room);
  r.phase = 'playing';
  r.autoFinished = false;
  r.dealtAt = now;
  saveInitialRooms();
  saveInitialStudents();
  return { ok: true, count: ids.length };
}

/* ---------- 🎯 イニシャルクイズ（先生が出題 → 児童がタップ → はやいほど高ポイント） ---------- */
const initialQuizzes = {};   // room -> quiz（メモリ上のみ）
function getInitialQuiz(room){
  if(!initialQuizzes[room]){
    initialQuizzes[room] = { state: 'idle', qid: 0, duration: 15, startedAt: 0, ansId: null, letters: null, choices: [], answers: {}, seen: {}, scores: {}, used: [] };
  }
  const q = initialQuizzes[room];
  // 制限時間がすぎても、おそく こたえた人も ポイントが入る（100点）。猶予（30びょう）のあと、じどうで「こたえ合わせ」へ
  if(q.state === 'question' && Date.now() >= q.startedAt + (q.duration + 30) * 1000) q.state = 'reveal';
  return q;
}
function quizEligible(room){
  return Object.keys(initialStudents).filter(function(id){
    const x = initialStudents[id];
    return normalizeRoom(x.room) === room && x.role !== 'teacher' && isInitialPair(x.made) && initialNameOf(x);
  });
}
function quizShuffle(a){
  for(let i = a.length - 1; i > 0; i--){
    const j = Math.floor(Math.random() * (i + 1));
    const t = a[i]; a[i] = a[j]; a[j] = t;
  }
  return a;
}
function startInitialQuiz(room, seconds){
  const q = getInitialQuiz(room);
  const ids = quizEligible(room);
  if(ids.length < 3) return { ok: false, count: ids.length };
  let pool = ids.filter(function(id){ return q.used.indexOf(id) < 0; });
  if(!pool.length){ q.used = []; pool = ids.slice(); }
  const ansId = pool[Math.floor(Math.random() * pool.length)];
  const key = initialStudents[ansId].made.join('');
  const seen = {}; seen[key] = 1;
  const ds = [];
  quizShuffle(ids.slice()).forEach(function(id){
    const k = initialStudents[id].made.join('');
    if(ds.length < 3 && id !== ansId && !seen[k]){ seen[k] = 1; ds.push(id); }
  });
  if(!ds.length) return { ok: false, count: ids.length, same: true };
  q.used.push(ansId);
  q.qid++;
  q.state = 'question';
  q.duration = [10, 15, 20, 30].indexOf(seconds) >= 0 ? seconds : 15;
  q.startedAt = Date.now();
  q.ansId = ansId;
  q.letters = initialStudents[ansId].made.slice();
  q.choices = quizShuffle([ansId].concat(ds));
  q.answers = {};
  q.seen = {};
  return { ok: true };
}
// こたえた人数／こたえられる人数（こたえの本人も、こたえられる）
function quizCounts(room, q){
  const ids = quizEligible(room);
  let n = 0;
  ids.forEach(function(id){ if(q.answers[id]) n++; });
  return { answered: n, players: ids.length };
}
function quizPoints(elapsedSec, duration){
  const e = Math.max(0, Math.min(duration, elapsedSec));
  return Math.max(100, Math.round(1000 - 900 * e / duration));
}
function quizRanking(room, q){
  const list = quizEligible(room).map(function(id){
    const x = initialStudents[id];
    const sc = q.scores[id] || { points: 0, correct: 0, played: 0 };
    return { id: id, no: x.no || null, name: initialNameOf(x), points: sc.points, correct: sc.correct, played: sc.played };
  }).sort(function(a, b){
    if(b.points !== a.points) return b.points - a.points;
    if(b.correct !== a.correct) return b.correct - a.correct;
    return (a.no || 999) - (b.no || 999);
  });
  list.forEach(function(r, i){ r.rank = (i > 0 && list[i - 1].points === r.points) ? list[i - 1].rank : i + 1; });
  return list;
}
function quizChoicesPublic(q){
  return q.choices.map(function(id){ return { id: id, name: initialStudents[id] ? initialNameOf(initialStudents[id]) : '' }; });
}
// 先生・TV用（こたえも入っている。TVは こたえ合わせまで表示しない）
function quizTeacherView(room){
  const q = getInitialQuiz(room);
  const c = quizCounts(room, q);
  const ans = q.ansId && initialStudents[q.ansId] ? initialStudents[q.ansId] : null;
  const dist = {};
  Object.keys(q.answers).forEach(function(id){ const ch = q.answers[id].choice; dist[ch] = (dist[ch] || 0) + 1; });
  return {
    state: q.state, qid: q.qid, duration: q.duration,
    remainingMs: q.state === 'question' ? Math.max(0, q.startedAt + q.duration * 1000 - Date.now()) : 0,
    letters: q.letters, choices: quizChoicesPublic(q),
    answer: ans ? { id: ans.id, name: initialNameOf(ans), no: ans.no || null, photo: ans.photo ? '/api/initial/photo?id=' + ans.id : null } : null,
    answered: c.answered, players: c.players, dist: dist,
    eligible: quizEligible(room).length,
    ranking: quizRanking(room, q).slice(0, 10)
  };
}
// 児童用
function quizStudentView(room, st){
  const q = getInitialQuiz(room);
  if(q.state === 'idle' || !q.qid) return null;
  const mine = q.answers[st.id] || null;
  const isAns = q.ansId === st.id;
  if(q.state === 'question'){
    if(!q.seen[st.id]) q.seen[st.id] = Date.now();   // この子の画面に、もんだいが出た時刻（通信のおくれで ふりにならないように）
    return { state: 'question', qid: q.qid, duration: q.duration, remainingMs: Math.max(0, q.startedAt + q.duration * 1000 - Date.now()), letters: q.letters, choices: quizChoicesPublic(q), mine: mine ? mine.choice : null, isAns: isAns };
  }
  const rk = quizRanking(room, q);
  const me = rk.filter(function(r){ return r.id === st.id; })[0];
  const ans = initialStudents[q.ansId];
  return {
    state: 'reveal', qid: q.qid, letters: q.letters, choices: quizChoicesPublic(q),
    correctId: q.ansId, correctName: ans ? initialNameOf(ans) : '', correctPhoto: ans && ans.photo ? '/api/initial/photo?id=' + ans.id : null,
    mine: mine ? mine.choice : null, gained: mine ? mine.points : 0, isAns: isAns,
    total: me ? me.points : 0, rank: me ? me.rank : null, players: rk.length,
    top: rk.slice(0, 3).map(function(r){ return { name: r.name, points: r.points, rank: r.rank }; })
  };
}
function quizAnswer(room, st, choiceId, qid){
  const q = getInitialQuiz(room);
  if(q.state !== 'question' || q.qid !== qid) return { ok: false, reason: 'closed' };
  if(st.role === 'teacher') return { ok: false, reason: 'teacher' };
  if(q.answers[st.id]) return { ok: true, already: true };
  if(q.choices.indexOf(choiceId) < 0) return { ok: false, reason: 'bad' };
  const now = Date.now();
  const from = q.seen[st.id] || q.startedAt;
  const good = choiceId === q.ansId;
  const points = good ? quizPoints((now - from) / 1000, q.duration) : 0;
  q.answers[st.id] = { choice: choiceId, at: now, points: points };
  const sc = q.scores[st.id] || (q.scores[st.id] = { points: 0, correct: 0, played: 0 });
  sc.points += points; sc.played++; if(good) sc.correct++;
  // みんな こたえたら、じどうで「こたえ合わせ」
  const c = quizCounts(room, q);
  if(c.answered >= c.players) q.state = 'reveal';
  return { ok: true, points: points };
}
function remapInitialQuizId(room, oldId, newId){
  const q = initialQuizzes[room];
  if(!q) return;
  ['answers', 'seen', 'scores'].forEach(function(k){
    if(q[k] && q[k][oldId] !== undefined){ q[k][newId] = q[k][oldId]; delete q[k][oldId]; }
  });
  if(q.ansId === oldId) q.ansId = newId;
  q.choices = q.choices.map(function(x){ return x === oldId ? newId : x; });
  q.used = q.used.map(function(x){ return x === oldId ? newId : x; });
}

function sendJson(res, status, obj){
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Content-Length': Buffer.byteLength(body)
  });
  res.end(body);
}

function serveFile(res, filePath, contentType){
  fs.readFile(filePath, function(err, data){
    if(err){
      sendJson(res, 404, { error: 'not found' });
      return;
    }
    res.writeHead(200, { 'Content-Type': contentType });
    res.end(data);
  });
}

function readJsonBody(req, cb){
  const chunks = [];
  let size = 0;
  let tooLarge = false;
  req.on('data', function(chunk){
    size += chunk.length;
    if(size > MAX_BODY_BYTES){
      tooLarge = true;
      req.destroy();
      return;
    }
    chunks.push(chunk);
  });
  req.on('end', function(){
    if(tooLarge){ cb(null); return; }
    const raw = Buffer.concat(chunks).toString('utf8');
    let json = null;
    try{ json = raw ? JSON.parse(raw) : {}; }catch(e){ json = null; }
    cb(json);
  });
  req.on('error', function(){ cb(null); });
}

function publicList(room){
  const list = Object.keys(students).filter(function(id){
    return normalizeRoom(students[id].room) === room;
  }).map(function(id){
    const s = students[id];
    return {
      id: id,
      photo: s.photo,
      score: s.score,
      streak: s.streak,
      best: s.best,
      used: s.used,
      total: s.total,
      status: s.status,
      updatedAt: s.updatedAt,
      registeredAt: s.registeredAt
    };
  }).sort(function(a, b){
    // 合計ポイント(スコア)順。同点の場合は先に登録した人を上にする（れんぞく記録では並び替えない）
    if(b.score !== a.score) return b.score - a.score;
    return a.registeredAt - b.registeredAt;
  });
  list.forEach(function(s, idx){ s.rank = idx + 1; });
  return list;
}

const server = http.createServer(function(req, res){
  const fullUrl = req.url || '/';
  const url = fullUrl.split('?')[0];
  const queryString = fullUrl.indexOf('?') >= 0 ? fullUrl.slice(fullUrl.indexOf('?') + 1) : '';

  if(req.method === 'OPTIONS'){
    res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type' });
    res.end();
    return;
  }

  if(req.method === 'GET' && url === '/'){
    serveFile(res, path.join(PUBLIC_DIR, 'game.html'), 'text/html; charset=utf-8');
    return;
  }
  if(req.method === 'GET' && url === '/teacher'){
    serveFile(res, path.join(PUBLIC_DIR, 'teacher.html'), 'text/html; charset=utf-8');
    return;
  }
  if(req.method === 'GET' && url === '/tv'){
    serveFile(res, path.join(PUBLIC_DIR, 'tv.html'), 'text/html; charset=utf-8');
    return;
  }
  if(req.method === 'GET' && url === '/bingo'){
    serveFile(res, path.join(PUBLIC_DIR, 'bingo.html'), 'text/html; charset=utf-8');
    return;
  }
  if(req.method === 'GET' && url === '/bingo-teacher'){
    serveFile(res, path.join(PUBLIC_DIR, 'bingo-teacher.html'), 'text/html; charset=utf-8');
    return;
  }
  if(req.method === 'GET' && url === '/bingo-tv'){
    serveFile(res, path.join(PUBLIC_DIR, 'bingo-tv.html'), 'text/html; charset=utf-8');
    return;
  }
  if(req.method === 'GET' && url === '/halloween-bingo'){
    serveFile(res, path.join(PUBLIC_DIR, 'halloween-bingo.html'), 'text/html; charset=utf-8');
    return;
  }
  if(req.method === 'GET' && url === '/halloween-bingo-teacher'){
    serveFile(res, path.join(PUBLIC_DIR, 'halloween-bingo-teacher.html'), 'text/html; charset=utf-8');
    return;
  }
  if(req.method === 'GET' && url === '/halloween-bingo-tv'){
    serveFile(res, path.join(PUBLIC_DIR, 'halloween-bingo-tv.html'), 'text/html; charset=utf-8');
    return;
  }
  if(req.method === 'GET' && url === '/christmas-bingo'){
    serveFile(res, path.join(PUBLIC_DIR, 'christmas-bingo.html'), 'text/html; charset=utf-8');
    return;
  }
  if(req.method === 'GET' && url === '/christmas-bingo-teacher'){
    serveFile(res, path.join(PUBLIC_DIR, 'christmas-bingo-teacher.html'), 'text/html; charset=utf-8');
    return;
  }
  if(req.method === 'GET' && url === '/christmas-bingo-tv'){
    serveFile(res, path.join(PUBLIC_DIR, 'christmas-bingo-tv.html'), 'text/html; charset=utf-8');
    return;
  }

  if(req.method === 'GET' && url === '/api/state'){
    const room = normalizeRoom(getQueryParam(queryString, 'room'));
    sendJson(res, 200, { students: publicList(room), room: room, finished: isRoomFinished(room) });
    return;
  }

  if(req.method === 'POST' && url === '/api/register'){
    readJsonBody(req, function(body){
      if(!body){ sendJson(res, 400, { error: 'invalid body' }); return; }
      const room = normalizeRoom(body.room);
      const id = crypto.randomBytes(4).toString('hex');
      students[id] = {
        id: id,
        room: room,
        photo: typeof body.photo === 'string' ? body.photo : null,
        score: 0,
        streak: 0,
        best: 0,
        used: 0,
        total: typeof body.total === 'number' ? body.total : 0,
        status: 'とうろくしました',
        updatedAt: Date.now(),
        registeredAt: Date.now()
      };
      saveData();
      sendJson(res, 200, { id: id, room: room });
    });
    return;
  }

  if(req.method === 'POST' && url === '/api/event'){
    readJsonBody(req, function(body){
      if(!body || !body.id || !students[body.id]){
        sendJson(res, 404, { error: 'unknown student' });
        return;
      }
      const s = students[body.id];
      if(typeof body.score === 'number') s.score = body.score;
      if(typeof body.streak === 'number') s.streak = body.streak;
      if(typeof body.best === 'number') s.best = body.best;
      if(typeof body.used === 'number') s.used = body.used;
      if(typeof body.total === 'number') s.total = body.total;
      if(typeof body.status === 'string') s.status = body.status;
      s.updatedAt = Date.now();
      saveData();
      sendJson(res, 200, { ok: true });
    });
    return;
  }

  if(req.method === 'POST' && url === '/api/reset'){
    readJsonBody(req, function(body){
      const room = normalizeRoom(body && body.room);
      Object.keys(students).forEach(function(id){
        if(normalizeRoom(students[id].room) === room) delete students[id];
      });
      delete rooms[room];
      saveData();
      saveRooms();
      sendJson(res, 200, { ok: true, room: room });
    });
    return;
  }

  if(req.method === 'POST' && url === '/api/finish'){
    readJsonBody(req, function(body){
      const room = normalizeRoom(body && body.room);
      rooms[room] = { finished: true, finishedAt: Date.now() };
      saveRooms();
      sendJson(res, 200, { ok: true, room: room, finished: true });
    });
    return;
  }

  if(req.method === 'POST' && url === '/api/resume'){
    readJsonBody(req, function(body){
      const room = normalizeRoom(body && body.room);
      rooms[room] = { finished: false };
      saveRooms();
      sendJson(res, 200, { ok: true, room: room, finished: false });
    });
    return;
  }

  if(req.method === 'GET' && url === '/api/bingo/photo'){
    const st = bingoStudents[getQueryParam(queryString, 'id')];
    const m = st && typeof st.photo === 'string' ? st.photo.match(/^data:(image\/[a-z]+);base64,(.+)$/) : null;
    if(!m){ sendJson(res, 404, { error: 'not found' }); return; }
    const buf = Buffer.from(m[2], 'base64');
    res.writeHead(200, { 'Content-Type': m[1], 'Content-Length': buf.length, 'Cache-Control': 'public, max-age=604800, immutable', 'Access-Control-Allow-Origin': '*' });
    res.end(buf);
    return;
  }

  if(req.method === 'GET' && url === '/api/bingo/state' && getQueryParam(queryString, 'me')){
    const room = normalizeRoom(getQueryParam(queryString, 'room'));
    const me = getQueryParam(queryString, 'me');
    const b = getBingoRoom(room);
    const exists = !!(bingoStudents[me] && normalizeRoom(bingoStudents[me].room) === room);
    sendJson(res, 200, { room: room, size: b.size, round: b.round, calledWords: b.calledWords, exists: exists });
    return;
  }

  if(req.method === 'POST' && url === '/api/bingo/remove'){
    readJsonBody(req, function(body){
      const room = normalizeRoom(body && body.room);
      const id = body && typeof body.id === 'string' ? body.id : '';
      if(id && bingoStudents[id] && normalizeRoom(bingoStudents[id].room) === room){
        delete bingoStudents[id];
        saveBingoStudents();
      }
      sendJson(res, 200, { ok: true });
    });
    return;
  }

  if(req.method === 'GET' && url === '/api/bingo/state'){
    const room = normalizeRoom(getQueryParam(queryString, 'room'));
    const b = getBingoRoom(room);
    sendJson(res, 200, { room: room, size: b.size, round: b.round, calledWords: b.calledWords, students: publicBingoList(room) });
    return;
  }

  if(req.method === 'POST' && url === '/api/bingo/size'){
    readJsonBody(req, function(body){
      const room = normalizeRoom(body && body.room);
      const size = (body && [3, 4, 5].indexOf(body.size) >= 0) ? body.size : 3;
      bingoRooms[room] = { size: size, calledWords: [], round: getBingoRoom(room).round };
      saveBingo();
      sendJson(res, 200, { ok: true, room: room, size: size });
    });
    return;
  }

  if(req.method === 'POST' && url === '/api/bingo/call'){
    readJsonBody(req, function(body){
      const room = normalizeRoom(body && body.room);
      const pool = (body && Array.isArray(body.pool)) ? body.pool : [];
      const b = getBingoRoom(room);
      const remaining = pool.filter(function(w){ return b.calledWords.indexOf(w) < 0; });
      if(remaining.length === 0){
        sendJson(res, 200, { room: room, size: b.size, round: b.round, calledWords: b.calledWords, done: true });
        return;
      }
      const pick = remaining[Math.floor(Math.random() * remaining.length)];
      b.calledWords.push(pick);
      saveBingo();
      sendJson(res, 200, { room: room, size: b.size, round: b.round, calledWords: b.calledWords, word: pick, done: false });
    });
    return;
  }

  // ラウンド制（ハロウィンビンゴ用）: ポイントを集計して次のラウンドへ。生徒の登録は残す。
  // ラウンドの点数 = ライン数 + はやくビンゴした3人にボーナス(3/2/1点)
  if(req.method === 'POST' && url === '/api/bingo/newround'){
    readJsonBody(req, function(body){
      const room = normalizeRoom(body && body.room);
      const b = getBingoRoom(room);
      const ids = Object.keys(bingoStudents).filter(function(id){
        return normalizeRoom(bingoStudents[id].room) === room;
      });
      const ranked = ids.filter(function(id){
        const s = bingoStudents[id];
        return s.role !== 'teacher' && s.bingoAt && (s.lineCount || 0) >= 1;
      }).sort(function(x, y){ return bingoStudents[x].bingoAt - bingoStudents[y].bingoAt; });
      const bonus = [3, 2, 1];
      ids.forEach(function(id){
        const s = bingoStudents[id];
        if(s.role !== 'teacher'){
          const pts = (s.lineCount || 0) + (bonus[ranked.indexOf(id)] || 0);
          s.score = (s.score || 0) + pts;
          s.lastPts = pts;
        }
        s.lineCount = 0;
        s.bingoAt = null;
        s.updatedAt = Date.now();
      });
      const size = (body && [3, 4, 5].indexOf(body.size) >= 0) ? body.size : b.size;
      bingoRooms[room] = { size: size, calledWords: [], round: b.round + 1 };
      saveBingo();
      saveBingoStudents();
      sendJson(res, 200, { ok: true, room: room, size: size, round: bingoRooms[room].round });
    });
    return;
  }

  if(req.method === 'POST' && url === '/api/bingo/reset'){
    readJsonBody(req, function(body){
      const room = normalizeRoom(body && body.room);
      const b = getBingoRoom(room);
      bingoRooms[room] = { size: b.size, calledWords: [] };
      saveBingo();
      Object.keys(bingoStudents).forEach(function(id){
        if(normalizeRoom(bingoStudents[id].room) === room) delete bingoStudents[id];
      });
      saveBingoStudents();
      sendJson(res, 200, { ok: true, room: room, size: bingoRooms[room].size });
    });
    return;
  }

  if(req.method === 'POST' && url === '/api/bingo/register'){
    readJsonBody(req, function(body){
      if(!body){ sendJson(res, 400, { error: 'invalid body' }); return; }
      const room = normalizeRoom(body.room);
      if(typeof body.replaceId === 'string' && bingoStudents[body.replaceId] && normalizeRoom(bingoStudents[body.replaceId].room) === room){
        delete bingoStudents[body.replaceId];
      }
      const deviceId = typeof body.deviceId === 'string' ? body.deviceId.slice(0, 40) : '';
      if(deviceId){
        Object.keys(bingoStudents).forEach(function(k){
          if(bingoStudents[k].deviceId === deviceId && normalizeRoom(bingoStudents[k].room) === room) delete bingoStudents[k];
        });
      }
      const id = crypto.randomBytes(4).toString('hex');
      bingoStudents[id] = {
        id: id,
        room: room,
        deviceId: deviceId,
        role: body.role === 'teacher' ? 'teacher' : 'student',
        no: (body.role !== 'teacher' && typeof body.no === 'number' && body.no >= 1 && body.no <= 99) ? Math.floor(body.no) : null,
        photo: typeof body.photo === 'string' ? body.photo : null,
        lineCount: 0,
        bingoAt: null,
        registeredAt: Date.now(),
        updatedAt: Date.now()
      };
      saveBingoStudents();
      sendJson(res, 200, { id: id, room: room });
    });
    return;
  }

  if(req.method === 'POST' && url === '/api/bingo/progress'){
    readJsonBody(req, function(body){
      if(!body || !body.id || !bingoStudents[body.id]){
        sendJson(res, 404, { error: 'unknown student' });
        return;
      }
      const s = bingoStudents[body.id];
      if(body.reset){
        s.lineCount = 0;
        s.bingoAt = null;
      } else if(typeof body.lineCount === 'number'){
        s.lineCount = body.lineCount;
        if(s.lineCount >= 1 && !s.bingoAt) s.bingoAt = Date.now();
      }
      s.updatedAt = Date.now();
      saveBingoStudents();
      sendJson(res, 200, { ok: true });
    });
    return;
  }

  if(req.method === 'GET' && url === '/what'){
    serveFile(res, path.join(PUBLIC_DIR, 'what.html'), 'text/html; charset=utf-8');
    return;
  }
  if(req.method === 'GET' && url === '/what-teacher'){
    serveFile(res, path.join(PUBLIC_DIR, 'what-teacher.html'), 'text/html; charset=utf-8');
    return;
  }
  /* ---------- ハロウィン カードあつめ ---------- */
  if(req.method === 'GET' && url === '/halloween-card'){
    serveFile(res, path.join(PUBLIC_DIR, 'halloween-card.html'), 'text/html; charset=utf-8');
    return;
  }
  if(req.method === 'GET' && url === '/halloween-card-teacher'){
    serveFile(res, path.join(PUBLIC_DIR, 'halloween-card-teacher.html'), 'text/html; charset=utf-8');
    return;
  }
  if(req.method === 'GET' && /^\/emoji\/[a-z0-9-]+\.(svg|js)$/.test(url)){
    serveFile(res, path.join(PUBLIC_DIR, url), url.slice(-3) === '.js' ? 'application/javascript; charset=utf-8' : 'image/svg+xml');
    return;
  }
  if(req.method === 'GET' && url === '/halloween-words'){
    serveFile(res, path.join(PUBLIC_DIR, 'halloween-words.html'), 'text/html; charset=utf-8');
    return;
  }
  if(req.method === 'GET' && url === '/halloween-card-tv'){
    serveFile(res, path.join(PUBLIC_DIR, 'halloween-card-tv.html'), 'text/html; charset=utf-8');
    return;
  }
  if(req.method === 'GET' && url === '/halloween-card-data.js'){
    serveFile(res, path.join(PUBLIC_DIR, 'halloween-card-data.js'), 'application/javascript; charset=utf-8');
    return;
  }

  if(req.method === 'GET' && url === '/api/hwcard/photo'){
    const st = hwcStudents[getQueryParam(queryString, 'id')];
    const m = st && typeof st.photo === 'string' ? st.photo.match(/^data:(image\/[a-z]+);base64,(.+)$/) : null;
    if(!m){ sendJson(res, 404, { error: 'not found' }); return; }
    const buf = Buffer.from(m[2], 'base64');
    res.writeHead(200, { 'Content-Type': m[1], 'Content-Length': buf.length, 'Cache-Control': 'public, max-age=604800, immutable', 'Access-Control-Allow-Origin': '*' });
    res.end(buf);
    return;
  }

  if(req.method === 'GET' && url === '/api/hwcard/me'){
    const room = normalizeRoom(getQueryParam(queryString, 'room'));
    const st = hwcStudents[getQueryParam(queryString, 'id')];
    if(!st || normalizeRoom(st.room) !== room){
      const r = getHwcRoom(room);
      sendJson(res, 200, { exists: false, phase: r.phase, stage: r.stage });
      return;
    }
    sendJson(res, 200, hwcMe(st));
    return;
  }

  if(req.method === 'GET' && url === '/api/hwcard/state'){
    const room = normalizeRoom(getQueryParam(queryString, 'room'));
    sendJson(res, 200, hwcPublicState(room));
    return;
  }

  // 交換できる相手（カードが配られている、同じ教室の人）
  if(req.method === 'GET' && url === '/api/hwcard/peers'){
    const room = normalizeRoom(getQueryParam(queryString, 'room'));
    const me = getQueryParam(queryString, 'me');
    const peers = hwcPlayers(room).filter(function(id){
      return id !== me && Array.isArray(hwcStudents[id].hand);
    }).map(function(id){
      const x = hwcStudents[id];
      return { id: id, no: x.no || null, role: x.role || 'student', photo: x.photo ? '/api/hwcard/photo?id=' + id : null };
    }).sort(function(a, b){
      if(a.role !== b.role) return a.role === 'teacher' ? 1 : -1;
      return (a.no || 999) - (b.no || 999);
    });
    sendJson(res, 200, { peers: peers });
    return;
  }

  if(req.method === 'POST' && url === '/api/hwcard/register'){
    readJsonBody(req, function(body){
      if(!body){ sendJson(res, 400, { error: 'invalid body' }); return; }
      const room = normalizeRoom(body.room);
      const deviceId = typeof body.deviceId === 'string' ? body.deviceId.slice(0, 40) : '';
      const role = body.role === 'teacher' ? 'teacher' : 'student';
      const no = (role !== 'teacher' && typeof body.no === 'number' && body.no >= 1 && body.no <= 99) ? Math.floor(body.no) : null;
      // 前の登録（同じ教室の、同じ端末）をさがす
      let old = null;
      if(typeof body.replaceId === 'string' && hwcStudents[body.replaceId] && normalizeRoom(hwcStudents[body.replaceId].room) === room){
        old = hwcStudents[body.replaceId];
      }
      if(!old && deviceId){
        Object.keys(hwcStudents).forEach(function(k){
          if(!old && hwcStudents[k].deviceId === deviceId && normalizeRoom(hwcStudents[k].room) === room) old = hwcStudents[k];
        });
      }
      if(typeof body.replaceId === 'string' && hwcStudents[body.replaceId] && normalizeRoom(hwcStudents[body.replaceId].room) === room){
        delete hwcStudents[body.replaceId];
      }
      if(deviceId){
        Object.keys(hwcStudents).forEach(function(k){
          if(hwcStudents[k].deviceId === deviceId && normalizeRoom(hwcStudents[k].room) === room) delete hwcStudents[k];
        });
      }
      const id = crypto.randomBytes(4).toString('hex');
      const st = hwcStudents[id] = {
        id: id, room: room, deviceId: deviceId, role: role, no: no,
        photo: typeof body.photo === 'string' ? body.photo : null,
        hand: null, book: [], stageDone: {}, swaps: 0, notice: null,
        registeredAt: Date.now(), updatedAt: Date.now()
      };
      const r = getHwcRoom(room);
      // 同じ人が登録しなおしたら、てふだ・ずかんをそのまま引きつぐ
      if(old && Array.isArray(old.hand) && old.role === role && old.no === no){
        st.hand = old.hand; st.book = old.book || []; st.stageDone = old.stageDone || {}; st.swaps = old.swaps || 0;
        st.registeredAt = old.registeredAt || st.registeredAt;
      } else if(r.phase === 'playing'){
        // ゲームがはじまってから入った子には、ランダムに配る
        st.hand = hwcRandomHand(r.stage, r.handSize);
        st.book = hwcUnique(st.hand);
      }
      if(old){
        Object.keys(hwcOffers).forEach(function(k){
          if(hwcOffers[k].from === old.id || hwcOffers[k].to === old.id) delete hwcOffers[k];
        });
      }
      saveHwcStudents();
      sendJson(res, 200, { id: id, room: room });
    });
    return;
  }

  if(req.method === 'POST' && url === '/api/hwcard/remove'){
    readJsonBody(req, function(body){
      const room = normalizeRoom(body && body.room);
      const id = body && typeof body.id === 'string' ? body.id : '';
      if(id && hwcStudents[id] && normalizeRoom(hwcStudents[id].room) === room){
        delete hwcStudents[id];
        Object.keys(hwcOffers).forEach(function(k){ if(hwcOffers[k].from === id || hwcOffers[k].to === id) delete hwcOffers[k]; });
        saveHwcStudents();
      }
      sendJson(res, 200, { ok: true });
    });
    return;
  }

  // 先生：カードをくばってスタート（ステージ・てふだの枚数もここで決める）
  if(req.method === 'POST' && url === '/api/hwcard/deal'){
    readJsonBody(req, function(body){
      const room = normalizeRoom(body && body.room);
      const r = getHwcRoom(room);
      if(body && HWC.sets[body.stage]) r.stage = body.stage;
      if(body && [3, 4, 5, 6, 8, 10].indexOf(body.handSize) >= 0) r.handSize = body.handSize;
      if(body && [12, 16, 20, 24].indexOf(body.goal) >= 0) r.goal = body.goal;
      hwcDealRoom(room);
      sendJson(res, 200, hwcPublicState(room));
    });
    return;
  }

  // 先生：ぜんぶリセット（生徒の登録も消える）
  if(req.method === 'POST' && url === '/api/hwcard/reset'){
    readJsonBody(req, function(body){
      const room = normalizeRoom(body && body.room);
      hwcPlayers(room).forEach(function(id){ delete hwcStudents[id]; });
      Object.keys(hwcOffers).forEach(function(k){ if(hwcOffers[k].room === room) delete hwcOffers[k]; });
      hwcRooms[room] = { phase: 'waiting', stage: 3, handSize: 5, goal: 12, dealtAt: null };
      saveHwcRooms();
      saveHwcStudents();
      sendJson(res, 200, hwcPublicState(room));
    });
    return;
  }

  // 交換をおねがいする（「Do you have ○○?」＋「I have △△.」）
  if(req.method === 'POST' && url === '/api/hwcard/offer'){
    readJsonBody(req, function(body){
      const a = body && hwcStudents[body.id];
      const b = body && hwcStudents[body.to];
      if(!a || !b || a.id === b.id || normalizeRoom(a.room) !== normalizeRoom(b.room)){
        sendJson(res, 404, { error: 'unknown student' });
        return;
      }
      const room = normalizeRoom(a.room);
      const r = getHwcRoom(room);
      const ids = hwcSet(r.stage).cards.map(function(c){ return c.id; });
      if(r.phase !== 'playing' || !Array.isArray(a.hand) || !Array.isArray(b.hand)){
        sendJson(res, 409, { error: 'not playing' });
        return;
      }
      if(ids.indexOf(body.want) < 0 || a.hand.indexOf(body.give) < 0 || body.give === body.want){
        sendJson(res, 400, { error: 'invalid cards', me: hwcMe(a) });
        return;
      }
      pruneHwcOffers();
      hwcOffers[a.id] = { id: crypto.randomBytes(4).toString('hex'), room: room, from: a.id, to: b.id, give: body.give, want: body.want, at: Date.now() };
      a.notice = null;
      sendJson(res, 200, { ok: true, me: hwcMe(a) });
    });
    return;
  }

  if(req.method === 'POST' && url === '/api/hwcard/offer-cancel'){
    readJsonBody(req, function(body){
      if(body && body.id) delete hwcOffers[body.id];
      sendJson(res, 200, { ok: true });
    });
    return;
  }

  // 依頼をうける（Yes, I do!）
  if(req.method === 'POST' && url === '/api/hwcard/accept'){
    readJsonBody(req, function(body){
      const b = body && hwcStudents[body.id];
      if(!b){ sendJson(res, 404, { error: 'unknown student' }); return; }
      pruneHwcOffers();
      let offer = null;
      Object.keys(hwcOffers).forEach(function(k){ if(hwcOffers[k].id === body.offerId && hwcOffers[k].to === b.id) offer = hwcOffers[k]; });
      const a = offer ? hwcStudents[offer.from] : null;
      if(!offer || !a){ sendJson(res, 409, { error: 'expired', me: hwcMe(b) }); return; }
      const r = getHwcRoom(normalizeRoom(b.room));
      if(r.phase !== 'playing' || !Array.isArray(a.hand) || !Array.isArray(b.hand)){
        sendJson(res, 409, { error: 'not playing', me: hwcMe(b) });
        return;
      }
      if(a.hand.indexOf(offer.give) < 0){
        delete hwcOffers[a.id];
        a.notice = { kind: 'expired', at: Date.now(), withNo: b.no || null, withRole: b.role || 'student' };
        saveHwcStudents();
        sendJson(res, 409, { error: 'expired', me: hwcMe(b) });
        return;
      }
      if(b.hand.indexOf(offer.want) < 0){
        sendJson(res, 409, { error: 'no card', me: hwcMe(b) });
        return;
      }
      delete hwcOffers[a.id];
      hwcSwap(a, offer.give, b, offer.want, Date.now());
      saveHwcStudents();
      sendJson(res, 200, { ok: true, me: hwcMe(b) });
    });
    return;
  }

  // 依頼をことわる（No, I don't.）
  if(req.method === 'POST' && url === '/api/hwcard/decline'){
    readJsonBody(req, function(body){
      const b = body && hwcStudents[body.id];
      if(b){
        Object.keys(hwcOffers).forEach(function(k){
          const o = hwcOffers[k];
          if(o.id === body.offerId && o.to === b.id){
            const a = hwcStudents[o.from];
            if(a) a.notice = { kind: 'declined', at: Date.now(), withNo: b.no || null, withRole: b.role || 'student', want: o.want };
            delete hwcOffers[k];
          }
        });
        saveHwcStudents();
      }
      sendJson(res, 200, { ok: true });
    });
    return;
  }

  /* ---------- クリスマス カードあつめ ---------- */
  if(req.method === 'GET' && url === '/christmas-card'){
    serveFile(res, path.join(PUBLIC_DIR, 'christmas-card.html'), 'text/html; charset=utf-8');
    return;
  }
  if(req.method === 'GET' && url === '/christmas-card-teacher'){
    serveFile(res, path.join(PUBLIC_DIR, 'christmas-card-teacher.html'), 'text/html; charset=utf-8');
    return;
  }
  if(req.method === 'GET' && url === '/christmas-words'){
    serveFile(res, path.join(PUBLIC_DIR, 'christmas-words.html'), 'text/html; charset=utf-8');
    return;
  }
  if(req.method === 'GET' && url === '/christmas-card-tv'){
    serveFile(res, path.join(PUBLIC_DIR, 'christmas-card-tv.html'), 'text/html; charset=utf-8');
    return;
  }
  if(req.method === 'GET' && url === '/christmas-card-data.js'){
    serveFile(res, path.join(PUBLIC_DIR, 'christmas-card-data.js'), 'application/javascript; charset=utf-8');
    return;
  }

  if(req.method === 'GET' && url === '/api/xmcard/photo'){
    const st = xmcStudents[getQueryParam(queryString, 'id')];
    const m = st && typeof st.photo === 'string' ? st.photo.match(/^data:(image\/[a-z]+);base64,(.+)$/) : null;
    if(!m){ sendJson(res, 404, { error: 'not found' }); return; }
    const buf = Buffer.from(m[2], 'base64');
    res.writeHead(200, { 'Content-Type': m[1], 'Content-Length': buf.length, 'Cache-Control': 'public, max-age=604800, immutable', 'Access-Control-Allow-Origin': '*' });
    res.end(buf);
    return;
  }

  if(req.method === 'GET' && url === '/api/xmcard/me'){
    const room = normalizeRoom(getQueryParam(queryString, 'room'));
    const st = xmcStudents[getQueryParam(queryString, 'id')];
    if(!st || normalizeRoom(st.room) !== room){
      const r = getXmcRoom(room);
      sendJson(res, 200, { exists: false, phase: r.phase, stage: r.stage });
      return;
    }
    sendJson(res, 200, xmcMe(st));
    return;
  }

  if(req.method === 'GET' && url === '/api/xmcard/state'){
    const room = normalizeRoom(getQueryParam(queryString, 'room'));
    sendJson(res, 200, xmcPublicState(room));
    return;
  }

  // 交換できる相手（カードが配られている、同じ教室の人）
  if(req.method === 'GET' && url === '/api/xmcard/peers'){
    const room = normalizeRoom(getQueryParam(queryString, 'room'));
    const me = getQueryParam(queryString, 'me');
    const peers = xmcPlayers(room).filter(function(id){
      return id !== me && Array.isArray(xmcStudents[id].hand);
    }).map(function(id){
      const x = xmcStudents[id];
      return { id: id, no: x.no || null, role: x.role || 'student', photo: x.photo ? '/api/xmcard/photo?id=' + id : null };
    }).sort(function(a, b){
      if(a.role !== b.role) return a.role === 'teacher' ? 1 : -1;
      return (a.no || 999) - (b.no || 999);
    });
    sendJson(res, 200, { peers: peers });
    return;
  }

  if(req.method === 'POST' && url === '/api/xmcard/register'){
    readJsonBody(req, function(body){
      if(!body){ sendJson(res, 400, { error: 'invalid body' }); return; }
      const room = normalizeRoom(body.room);
      const deviceId = typeof body.deviceId === 'string' ? body.deviceId.slice(0, 40) : '';
      const role = body.role === 'teacher' ? 'teacher' : 'student';
      const no = (role !== 'teacher' && typeof body.no === 'number' && body.no >= 1 && body.no <= 99) ? Math.floor(body.no) : null;
      // 前の登録（同じ教室の、同じ端末）をさがす
      let old = null;
      if(typeof body.replaceId === 'string' && xmcStudents[body.replaceId] && normalizeRoom(xmcStudents[body.replaceId].room) === room){
        old = xmcStudents[body.replaceId];
      }
      if(!old && deviceId){
        Object.keys(xmcStudents).forEach(function(k){
          if(!old && xmcStudents[k].deviceId === deviceId && normalizeRoom(xmcStudents[k].room) === room) old = xmcStudents[k];
        });
      }
      if(typeof body.replaceId === 'string' && xmcStudents[body.replaceId] && normalizeRoom(xmcStudents[body.replaceId].room) === room){
        delete xmcStudents[body.replaceId];
      }
      if(deviceId){
        Object.keys(xmcStudents).forEach(function(k){
          if(xmcStudents[k].deviceId === deviceId && normalizeRoom(xmcStudents[k].room) === room) delete xmcStudents[k];
        });
      }
      const id = crypto.randomBytes(4).toString('hex');
      const st = xmcStudents[id] = {
        id: id, room: room, deviceId: deviceId, role: role, no: no,
        photo: typeof body.photo === 'string' ? body.photo : null,
        hand: null, book: [], stageDone: {}, swaps: 0, notice: null,
        registeredAt: Date.now(), updatedAt: Date.now()
      };
      const r = getXmcRoom(room);
      // 同じ人が登録しなおしたら、てふだ・ずかんをそのまま引きつぐ
      if(old && Array.isArray(old.hand) && old.role === role && old.no === no){
        st.hand = old.hand; st.book = old.book || []; st.stageDone = old.stageDone || {}; st.swaps = old.swaps || 0;
        st.registeredAt = old.registeredAt || st.registeredAt;
      } else if(r.phase === 'playing'){
        // ゲームがはじまってから入った子には、ランダムに配る
        st.hand = xmcRandomHand(r.stage, r.handSize);
        st.book = xmcUnique(st.hand);
      }
      if(old){
        Object.keys(xmcOffers).forEach(function(k){
          if(xmcOffers[k].from === old.id || xmcOffers[k].to === old.id) delete xmcOffers[k];
        });
      }
      saveXmcStudents();
      sendJson(res, 200, { id: id, room: room });
    });
    return;
  }

  if(req.method === 'POST' && url === '/api/xmcard/remove'){
    readJsonBody(req, function(body){
      const room = normalizeRoom(body && body.room);
      const id = body && typeof body.id === 'string' ? body.id : '';
      if(id && xmcStudents[id] && normalizeRoom(xmcStudents[id].room) === room){
        delete xmcStudents[id];
        Object.keys(xmcOffers).forEach(function(k){ if(xmcOffers[k].from === id || xmcOffers[k].to === id) delete xmcOffers[k]; });
        saveXmcStudents();
      }
      sendJson(res, 200, { ok: true });
    });
    return;
  }

  // 先生：カードをくばってスタート（ステージ・てふだの枚数もここで決める）
  if(req.method === 'POST' && url === '/api/xmcard/deal'){
    readJsonBody(req, function(body){
      const room = normalizeRoom(body && body.room);
      const r = getXmcRoom(room);
      if(body && XMC.sets[body.stage]) r.stage = body.stage;
      if(body && [3, 4, 5, 6, 8, 10].indexOf(body.handSize) >= 0) r.handSize = body.handSize;
      if(body && [12, 16, 20, 24].indexOf(body.goal) >= 0) r.goal = body.goal;
      xmcDealRoom(room);
      sendJson(res, 200, xmcPublicState(room));
    });
    return;
  }

  // 先生：ぜんぶリセット（生徒の登録も消える）
  if(req.method === 'POST' && url === '/api/xmcard/reset'){
    readJsonBody(req, function(body){
      const room = normalizeRoom(body && body.room);
      xmcPlayers(room).forEach(function(id){ delete xmcStudents[id]; });
      Object.keys(xmcOffers).forEach(function(k){ if(xmcOffers[k].room === room) delete xmcOffers[k]; });
      xmcRooms[room] = { phase: 'waiting', stage: 3, handSize: 5, goal: 12, dealtAt: null };
      saveXmcRooms();
      saveXmcStudents();
      sendJson(res, 200, xmcPublicState(room));
    });
    return;
  }

  // 交換をおねがいする（「Do you have ○○?」＋「I have △△.」）
  if(req.method === 'POST' && url === '/api/xmcard/offer'){
    readJsonBody(req, function(body){
      const a = body && xmcStudents[body.id];
      const b = body && xmcStudents[body.to];
      if(!a || !b || a.id === b.id || normalizeRoom(a.room) !== normalizeRoom(b.room)){
        sendJson(res, 404, { error: 'unknown student' });
        return;
      }
      const room = normalizeRoom(a.room);
      const r = getXmcRoom(room);
      const ids = xmcSet(r.stage).cards.map(function(c){ return c.id; });
      if(r.phase !== 'playing' || !Array.isArray(a.hand) || !Array.isArray(b.hand)){
        sendJson(res, 409, { error: 'not playing' });
        return;
      }
      if(ids.indexOf(body.want) < 0 || a.hand.indexOf(body.give) < 0 || body.give === body.want){
        sendJson(res, 400, { error: 'invalid cards', me: xmcMe(a) });
        return;
      }
      pruneXmcOffers();
      xmcOffers[a.id] = { id: crypto.randomBytes(4).toString('hex'), room: room, from: a.id, to: b.id, give: body.give, want: body.want, at: Date.now() };
      a.notice = null;
      sendJson(res, 200, { ok: true, me: xmcMe(a) });
    });
    return;
  }

  if(req.method === 'POST' && url === '/api/xmcard/offer-cancel'){
    readJsonBody(req, function(body){
      if(body && body.id) delete xmcOffers[body.id];
      sendJson(res, 200, { ok: true });
    });
    return;
  }

  // 依頼をうける（Yes, I do!）
  if(req.method === 'POST' && url === '/api/xmcard/accept'){
    readJsonBody(req, function(body){
      const b = body && xmcStudents[body.id];
      if(!b){ sendJson(res, 404, { error: 'unknown student' }); return; }
      pruneXmcOffers();
      let offer = null;
      Object.keys(xmcOffers).forEach(function(k){ if(xmcOffers[k].id === body.offerId && xmcOffers[k].to === b.id) offer = xmcOffers[k]; });
      const a = offer ? xmcStudents[offer.from] : null;
      if(!offer || !a){ sendJson(res, 409, { error: 'expired', me: xmcMe(b) }); return; }
      const r = getXmcRoom(normalizeRoom(b.room));
      if(r.phase !== 'playing' || !Array.isArray(a.hand) || !Array.isArray(b.hand)){
        sendJson(res, 409, { error: 'not playing', me: xmcMe(b) });
        return;
      }
      if(a.hand.indexOf(offer.give) < 0){
        delete xmcOffers[a.id];
        a.notice = { kind: 'expired', at: Date.now(), withNo: b.no || null, withRole: b.role || 'student' };
        saveXmcStudents();
        sendJson(res, 409, { error: 'expired', me: xmcMe(b) });
        return;
      }
      if(b.hand.indexOf(offer.want) < 0){
        sendJson(res, 409, { error: 'no card', me: xmcMe(b) });
        return;
      }
      delete xmcOffers[a.id];
      xmcSwap(a, offer.give, b, offer.want, Date.now());
      saveXmcStudents();
      sendJson(res, 200, { ok: true, me: xmcMe(b) });
    });
    return;
  }

  // 依頼をことわる（No, I don't.）
  if(req.method === 'POST' && url === '/api/xmcard/decline'){
    readJsonBody(req, function(body){
      const b = body && xmcStudents[body.id];
      if(b){
        Object.keys(xmcOffers).forEach(function(k){
          const o = xmcOffers[k];
          if(o.id === body.offerId && o.to === b.id){
            const a = xmcStudents[o.from];
            if(a) a.notice = { kind: 'declined', at: Date.now(), withNo: b.no || null, withRole: b.role || 'student', want: o.want };
            delete xmcOffers[k];
          }
        });
        saveXmcStudents();
      }
      sendJson(res, 200, { ok: true });
    });
    return;
  }

  if(req.method === 'GET' && url === '/qrcode.js'){
    serveFile(res, path.join(PUBLIC_DIR, 'qrcode.js'), 'application/javascript; charset=utf-8');
    return;
  }
  if(req.method === 'GET' && url === '/what-tv'){
    serveFile(res, path.join(PUBLIC_DIR, 'what-tv.html'), 'text/html; charset=utf-8');
    return;
  }

  if(req.method === 'GET' && url === '/api/what/photo'){
    const pid = getQueryParam(queryString, 'id');
    const st = whatStudents[pid];
    const m = st && typeof st.photo === 'string' ? st.photo.match(/^data:(image\/[a-z]+);base64,(.+)$/) : null;
    if(!m){ sendJson(res, 404, { error: 'not found' }); return; }
    const buf = Buffer.from(m[2], 'base64');
    res.writeHead(200, {
      'Content-Type': m[1],
      'Content-Length': buf.length,
      'Cache-Control': 'public, max-age=604800, immutable',
      'Access-Control-Allow-Origin': '*'
    });
    res.end(buf);
    return;
  }

  if(req.method === 'GET' && url === '/api/what/state' && getQueryParam(queryString, 'me')){
    const room = normalizeRoom(getQueryParam(queryString, 'room'));
    const me = getQueryParam(queryString, 'me');
    const finished = !!(whatRooms[room] && whatRooms[room].finished);
    const exists = !!(whatStudents[me] && normalizeRoom(whatStudents[me].room) === room);
    sendJson(res, 200, { room: room, finished: finished, exists: exists, students: finished ? publicWhatList(room) : [] });
    return;
  }

  if(req.method === 'GET' && url === '/api/what/state'){
    const room = normalizeRoom(getQueryParam(queryString, 'room'));
    sendJson(res, 200, { students: publicWhatList(room), room: room, finished: !!(whatRooms[room] && whatRooms[room].finished) });
    return;
  }

  if(req.method === 'POST' && url === '/api/what/register'){
    readJsonBody(req, function(body){
      if(!body){ sendJson(res, 400, { error: 'invalid body' }); return; }
      const room = normalizeRoom(body.room);
      if(typeof body.replaceId === 'string' && whatStudents[body.replaceId] && normalizeRoom(whatStudents[body.replaceId].room) === room){
        delete whatStudents[body.replaceId];
      }
      const deviceId = typeof body.deviceId === 'string' ? body.deviceId.slice(0, 40) : '';
      if(deviceId){
        Object.keys(whatStudents).forEach(function(k){
          if(whatStudents[k].deviceId === deviceId && normalizeRoom(whatStudents[k].room) === room) delete whatStudents[k];
        });
      }
      const id = crypto.randomBytes(4).toString('hex');
      whatStudents[id] = {
        id: id, room: room, deviceId: deviceId,
        role: body.role === 'teacher' ? 'teacher' : 'student',
        no: (body.role !== 'teacher' && typeof body.no === 'number' && body.no >= 1 && body.no <= 99) ? Math.floor(body.no) : null,
        photo: typeof body.photo === 'string' ? body.photo : null,
        score: 0, streak: 0, best: 0, used: 0,
        total: typeof body.total === 'number' ? body.total : 0,
        status: 'とうろくしました',
        updatedAt: Date.now(), registeredAt: Date.now()
      };
      saveWhatStudents();
      sendJson(res, 200, { id: id, room: room });
    });
    return;
  }

  if(req.method === 'POST' && url === '/api/what/event'){
    readJsonBody(req, function(body){
      if(!body || !body.id || !whatStudents[body.id]){
        sendJson(res, 404, { error: 'unknown student' });
        return;
      }
      const s = whatStudents[body.id];
      ['score', 'streak', 'best', 'used', 'total'].forEach(function(k){
        if(typeof body[k] === 'number') s[k] = body[k];
      });
      if(typeof body.status === 'string') s.status = body.status;
      s.updatedAt = Date.now();
      saveWhatStudents();
      sendJson(res, 200, { ok: true });
    });
    return;
  }

  if(req.method === 'POST' && url === '/api/what/remove'){
    readJsonBody(req, function(body){
      const room = normalizeRoom(body && body.room);
      const id = body && typeof body.id === 'string' ? body.id : '';
      if(id && whatStudents[id] && normalizeRoom(whatStudents[id].room) === room){
        delete whatStudents[id];
        saveWhatStudents();
      }
      sendJson(res, 200, { ok: true });
    });
    return;
  }

  if(req.method === 'POST' && url === '/api/what/reset'){
    readJsonBody(req, function(body){
      const room = normalizeRoom(body && body.room);
      Object.keys(whatStudents).forEach(function(id){
        if(normalizeRoom(whatStudents[id].room) === room) delete whatStudents[id];
      });
      delete whatRooms[room];
      saveWhatStudents();
      saveWhatRooms();
      sendJson(res, 200, { ok: true, room: room });
    });
    return;
  }

  if(req.method === 'POST' && (url === '/api/what/finish' || url === '/api/what/resume')){
    readJsonBody(req, function(body){
      const room = normalizeRoom(body && body.room);
      const finished = url === '/api/what/finish';
      whatRooms[room] = finished ? { finished: true, finishedAt: Date.now() } : { finished: false };
      saveWhatRooms();
      sendJson(res, 200, { ok: true, room: room, finished: finished });
    });
    return;
  }

  if(req.method === 'GET' && url === '/api/dyl/photo'){
    const pid = getQueryParam(queryString, 'id');
    const st = dylStudents[pid];
    const m = st && typeof st.photo === 'string' ? st.photo.match(/^data:(image\/[a-z]+);base64,(.+)$/) : null;
    if(!m){ sendJson(res, 404, { error: 'not found' }); return; }
    const buf = Buffer.from(m[2], 'base64');
    res.writeHead(200, {
      'Content-Type': m[1],
      'Content-Length': buf.length,
      'Cache-Control': 'public, max-age=604800, immutable',
      'Access-Control-Allow-Origin': '*'
    });
    res.end(buf);
    return;
  }

  if(req.method === 'GET' && url === '/api/dyl/state' && getQueryParam(queryString, 'me')){
    const room = normalizeRoom(getQueryParam(queryString, 'room'));
    const me = getQueryParam(queryString, 'me');
    const finished = !!(dylRooms[room] && dylRooms[room].finished);
    const exists = !!(dylStudents[me] && normalizeRoom(dylStudents[me].room) === room);
    sendJson(res, 200, { room: room, finished: finished, exists: exists, students: finished ? publicDylList(room) : [] });
    return;
  }

  if(req.method === 'GET' && url === '/api/dyl/state'){
    const room = normalizeRoom(getQueryParam(queryString, 'room'));
    sendJson(res, 200, { students: publicDylList(room), room: room, finished: !!(dylRooms[room] && dylRooms[room].finished) });
    return;
  }

  if(req.method === 'POST' && url === '/api/dyl/register'){
    readJsonBody(req, function(body){
      if(!body){ sendJson(res, 400, { error: 'invalid body' }); return; }
      const room = normalizeRoom(body.room);
      if(typeof body.replaceId === 'string' && dylStudents[body.replaceId] && normalizeRoom(dylStudents[body.replaceId].room) === room){
        delete dylStudents[body.replaceId];
      }
      const deviceId = typeof body.deviceId === 'string' ? body.deviceId.slice(0, 40) : '';
      if(deviceId){
        Object.keys(dylStudents).forEach(function(k){
          if(dylStudents[k].deviceId === deviceId && normalizeRoom(dylStudents[k].room) === room) delete dylStudents[k];
        });
      }
      const id = crypto.randomBytes(4).toString('hex');
      dylStudents[id] = {
        id: id, room: room, deviceId: deviceId,
        role: body.role === 'teacher' ? 'teacher' : 'student',
        no: (body.role !== 'teacher' && typeof body.no === 'number' && body.no >= 1 && body.no <= 99) ? Math.floor(body.no) : null,
        photo: typeof body.photo === 'string' ? body.photo : null,
        score: 0, streak: 0, best: 0, used: 0,
        total: typeof body.total === 'number' ? body.total : 0,
        status: 'とうろくしました',
        updatedAt: Date.now(), registeredAt: Date.now()
      };
      saveDylStudents();
      sendJson(res, 200, { id: id, room: room });
    });
    return;
  }

  if(req.method === 'POST' && url === '/api/dyl/event'){
    readJsonBody(req, function(body){
      if(!body || !body.id || !dylStudents[body.id]){
        sendJson(res, 404, { error: 'unknown student' });
        return;
      }
      const s = dylStudents[body.id];
      ['score', 'streak', 'best', 'used', 'total'].forEach(function(k){
        if(typeof body[k] === 'number') s[k] = body[k];
      });
      if(typeof body.status === 'string') s.status = body.status;
      s.updatedAt = Date.now();
      saveDylStudents();
      sendJson(res, 200, { ok: true });
    });
    return;
  }

  if(req.method === 'POST' && url === '/api/dyl/remove'){
    readJsonBody(req, function(body){
      const room = normalizeRoom(body && body.room);
      const id = body && typeof body.id === 'string' ? body.id : '';
      if(id && dylStudents[id] && normalizeRoom(dylStudents[id].room) === room){
        delete dylStudents[id];
        saveDylStudents();
      }
      sendJson(res, 200, { ok: true });
    });
    return;
  }

  if(req.method === 'POST' && url === '/api/dyl/reset'){
    readJsonBody(req, function(body){
      const room = normalizeRoom(body && body.room);
      Object.keys(dylStudents).forEach(function(id){
        if(normalizeRoom(dylStudents[id].room) === room) delete dylStudents[id];
      });
      delete dylRooms[room];
      saveDylStudents();
      saveDylRooms();
      sendJson(res, 200, { ok: true, room: room });
    });
    return;
  }

  if(req.method === 'POST' && (url === '/api/dyl/finish' || url === '/api/dyl/resume')){
    readJsonBody(req, function(body){
      const room = normalizeRoom(body && body.room);
      const finished = url === '/api/dyl/finish';
      dylRooms[room] = finished ? { finished: true, finishedAt: Date.now() } : { finished: false };
      saveDylRooms();
      sendJson(res, 200, { ok: true, room: room, finished: finished });
    });
    return;
  }

  if(req.method === 'GET' && url === '/alphabet'){
    serveFile(res, path.join(PUBLIC_DIR, 'alphabet.html'), 'text/html; charset=utf-8');
    return;
  }
  if(req.method === 'GET' && url === '/alphabet-teacher'){
    serveFile(res, path.join(PUBLIC_DIR, 'alphabet-teacher.html'), 'text/html; charset=utf-8');
    return;
  }
  if(req.method === 'GET' && url === '/alphabet-tv'){
    serveFile(res, path.join(PUBLIC_DIR, 'alphabet-tv.html'), 'text/html; charset=utf-8');
    return;
  }

  if(req.method === 'GET' && url === '/api/alphabet/photo'){
    const st = alphabetStudents[getQueryParam(queryString, 'id')];
    const m = st && typeof st.photo === 'string' ? st.photo.match(/^data:(image\/[a-z]+);base64,(.+)$/) : null;
    if(!m){ sendJson(res, 404, { error: 'not found' }); return; }
    const buf = Buffer.from(m[2], 'base64');
    res.writeHead(200, { 'Content-Type': m[1], 'Content-Length': buf.length, 'Cache-Control': 'public, max-age=604800, immutable', 'Access-Control-Allow-Origin': '*' });
    res.end(buf);
    return;
  }

  if(req.method === 'GET' && url === '/api/alphabet/state' && getQueryParam(queryString, 'me')){
    const room = normalizeRoom(getQueryParam(queryString, 'room'));
    const me = getQueryParam(queryString, 'me');
    const b = getAlphabetRoom(room);
    const exists = !!(alphabetStudents[me] && normalizeRoom(alphabetStudents[me].room) === room);
    sendJson(res, 200, { room: room, size: b.size, calledWords: b.calledWords, exists: exists });
    return;
  }

  if(req.method === 'POST' && url === '/api/alphabet/remove'){
    readJsonBody(req, function(body){
      const room = normalizeRoom(body && body.room);
      const id = body && typeof body.id === 'string' ? body.id : '';
      if(id && alphabetStudents[id] && normalizeRoom(alphabetStudents[id].room) === room){
        delete alphabetStudents[id];
        saveAlphabetStudents();
      }
      sendJson(res, 200, { ok: true });
    });
    return;
  }

  if(req.method === 'GET' && url === '/api/alphabet/state'){
    const room = normalizeRoom(getQueryParam(queryString, 'room'));
    const b = getAlphabetRoom(room);
    sendJson(res, 200, { room: room, size: b.size, calledWords: b.calledWords, students: publicAlphabetList(room) });
    return;
  }

  if(req.method === 'POST' && url === '/api/alphabet/size'){
    readJsonBody(req, function(body){
      const room = normalizeRoom(body && body.room);
      const size = (body && [3, 4, 5].indexOf(body.size) >= 0) ? body.size : 3;
      alphabetRooms[room] = { size: size, calledWords: [] };
      saveAlphabet();
      sendJson(res, 200, { ok: true, room: room, size: size });
    });
    return;
  }

  if(req.method === 'POST' && url === '/api/alphabet/call'){
    readJsonBody(req, function(body){
      const room = normalizeRoom(body && body.room);
      const pool = (body && Array.isArray(body.pool)) ? body.pool : [];
      const b = getAlphabetRoom(room);
      const remaining = pool.filter(function(w){ return b.calledWords.indexOf(w) < 0; });
      if(remaining.length === 0){
        sendJson(res, 200, { room: room, size: b.size, calledWords: b.calledWords, done: true });
        return;
      }
      const pick = remaining[Math.floor(Math.random() * remaining.length)];
      b.calledWords.push(pick);
      saveAlphabet();
      sendJson(res, 200, { room: room, size: b.size, calledWords: b.calledWords, word: pick, done: false });
    });
    return;
  }

  if(req.method === 'POST' && url === '/api/alphabet/reset'){
    readJsonBody(req, function(body){
      const room = normalizeRoom(body && body.room);
      const b = getAlphabetRoom(room);
      alphabetRooms[room] = { size: b.size, calledWords: [] };
      saveAlphabet();
      Object.keys(alphabetStudents).forEach(function(id){
        if(normalizeRoom(alphabetStudents[id].room) === room) delete alphabetStudents[id];
      });
      saveAlphabetStudents();
      sendJson(res, 200, { ok: true, room: room, size: alphabetRooms[room].size });
    });
    return;
  }

  if(req.method === 'POST' && url === '/api/alphabet/register'){
    readJsonBody(req, function(body){
      if(!body){ sendJson(res, 400, { error: 'invalid body' }); return; }
      const room = normalizeRoom(body.room);
      if(typeof body.replaceId === 'string' && alphabetStudents[body.replaceId] && normalizeRoom(alphabetStudents[body.replaceId].room) === room){
        delete alphabetStudents[body.replaceId];
      }
      const deviceId = typeof body.deviceId === 'string' ? body.deviceId.slice(0, 40) : '';
      if(deviceId){
        Object.keys(alphabetStudents).forEach(function(k){
          if(alphabetStudents[k].deviceId === deviceId && normalizeRoom(alphabetStudents[k].room) === room) delete alphabetStudents[k];
        });
      }
      const id = crypto.randomBytes(4).toString('hex');
      alphabetStudents[id] = {
        id: id,
        room: room,
        deviceId: deviceId,
        role: body.role === 'teacher' ? 'teacher' : 'student',
        no: (body.role !== 'teacher' && typeof body.no === 'number' && body.no >= 1 && body.no <= 99) ? Math.floor(body.no) : null,
        photo: typeof body.photo === 'string' ? body.photo : null,
        lineCount: 0,
        bingoAt: null,
        registeredAt: Date.now(),
        updatedAt: Date.now()
      };
      saveAlphabetStudents();
      sendJson(res, 200, { id: id, room: room });
    });
    return;
  }

  if(req.method === 'POST' && url === '/api/alphabet/progress'){
    readJsonBody(req, function(body){
      if(!body || !body.id || !alphabetStudents[body.id]){
        sendJson(res, 404, { error: 'unknown student' });
        return;
      }
      const s = alphabetStudents[body.id];
      if(body.reset){
        s.lineCount = 0;
        s.bingoAt = null;
      } else if(typeof body.lineCount === 'number'){
        s.lineCount = body.lineCount;
        if(s.lineCount >= 1 && !s.bingoAt) s.bingoAt = Date.now();
      }
      s.updatedAt = Date.now();
      saveAlphabetStudents();
      sendJson(res, 200, { ok: true });
    });
    return;
  }

  /* ---------- This is for you. グリーティングカード ---------- */
  if(req.method === 'GET' && url === '/card-common.js'){
    serveFile(res, path.join(PUBLIC_DIR, 'card-common.js'), 'application/javascript; charset=utf-8');
    return;
  }
  /* ---------- クリスマスツリーを つくろう（グリーティングカードと同じ しくみ。部屋の名前は xtree- から はじまる） ---------- */
  if(req.method === 'GET' && url === '/xtree'){
    serveFile(res, path.join(PUBLIC_DIR, 'xtree.html'), 'text/html; charset=utf-8');
    return;
  }
  if(req.method === 'GET' && url === '/xtree-teacher'){
    serveFile(res, path.join(PUBLIC_DIR, 'xtree-teacher.html'), 'text/html; charset=utf-8');
    return;
  }
  if(req.method === 'GET' && url === '/xtree-mission.js'){
    serveFile(res, path.join(PUBLIC_DIR, 'xtree-mission.js'), 'application/javascript; charset=utf-8');
    return;
  }
  if(req.method === 'GET' && url === '/card'){
    serveFile(res, path.join(PUBLIC_DIR, 'card.html'), 'text/html; charset=utf-8');
    return;
  }
  // クラスにおくる（きょうしつコードごとに、ひとり1まい。おなじ名前でおくると上書き）
  if(req.method === 'POST' && url === '/api/card/share'){
    readJsonBody(req, function(body){
      const st = body && body.state;
      const label = body && typeof body.label === 'string' ? body.label.trim().slice(0, 12) : '';
      if(!label || !st || !Array.isArray(st.items) || st.items.length > 200 || typeof st.w !== 'number' || typeof st.h !== 'number'){
        sendJson(res, 400, { error: 'invalid card' }); return;
      }
      if(JSON.stringify(st).length > 300 * 1024){ sendJson(res, 413, { error: 'too large' }); return; }
      const more = Array.isArray(body.more) ? body.more.slice(0, 5).filter(function(m){ return m && Array.isArray(m.items) && m.items.length <= 200 && typeof m.w === 'number' && JSON.stringify(m).length <= 300 * 1024; }) : [];
      const room = normalizeRoom(body.room);
      if(!cardShares[room]) cardShares[room] = {};
      const key = label.toLowerCase();
      cardShares[room][key] = { label: label, state: st, at: Date.now() };
      const keys = Object.keys(cardShares[room]);
      if(keys.length > 60){
        keys.sort(function(a, b){ return cardShares[room][a].at - cardShares[room][b].at; });
        delete cardShares[room][keys[0]];
      }
      saveCardShares();
      sendJson(res, 200, { ok: true, room: room });
    });
    return;
  }
  // おみせを ひらく（まだなら ざいりょうを 14こ くばる）
  if(req.method === 'POST' && url === '/api/card/shop/open'){
    readJsonBody(req, function(body){
      const label = body && typeof body.label === 'string' ? body.label.trim().slice(0, 12) : '';
      if(!label){ sendJson(res, 400, { error: 'invalid' }); return; }
      const room = normalizeRoom(body.room), key = cardKey(label);
      if(!cardEx.shops[room]) cardEx.shops[room] = {};
      if(!cardEx.shops[room][key]){
        if(Object.keys(cardEx.shops[room]).length >= 80){ sendJson(res, 400, { error: 'room full' }); return; }
        cardEx.shops[room][key] = key === CARD_ALT_KEY ? { label: 'ALT', alt: true, stock: [], openedAt: Date.now() } : { label: label, stock: makeCardStock(), openedAt: Date.now() };
        saveCardEx();
      }
      if(!cardEx.shops[room][CARD_ALT_KEY]){ cardEnsureAlt(room); saveCardEx(); }
      sendJson(res, 200, { ok: true });
    });
    return;
  }
  // 自分の おみせ・やりとり・もらった ざいりょう・ともだちの おみせ一覧
  if(req.method === 'GET' && url === '/api/card/ex'){
    const room = normalizeRoom(getQueryParam(queryString, 'room'));
    const me = cardKey(getQueryParam(queryString, 'me'));
    const shops = cardEx.shops[room] || {};
    const mine = shops[me] || null;
    const deals = cardDealsOf(room).filter(function(d){ return d.shopKey === me || d.customerKey === me; });
    const sv0 = (cardEx.saves[room] || {})[me] || null;
    const inventory = cardMergeInv([cardInvOf(room, me), sv0 ? sv0.inventory : []]);
    sendJson(res, 200, {
      myShop: mine ? { label: mine.label, stock: mine.stock } : null,
      shops: Object.keys(shops).filter(function(k){ return k !== me; }).map(function(k){ return k === CARD_ALT_KEY ? { label: shops[k].label, alt: true, got: 0, altLeft: Math.max(0, CARD_ALT_TIMES - cardAltUsed(room, me)), count: 0 } : { label: shops[k].label, count: shops[k].stock.length, got: cardGaveTo(room, k, me), have: cardStockSummary(shops[k].stock) }; }),
      pairMax: CARD_PAIR_MAX,
      partnerList: cardPartnerKeys(room, me).filter(function(k){ return k !== CARD_ALT_KEY; }).map(function(k){ const g = ((cardEx.gifts[room] || {})[k] || {})[me]; return { key: k, label: (shops[k] && shops[k].label) || k, sent: !!(((cardEx.gifts[room] || {})[k] || {})[me]) || false, gaveTo: !!(((cardEx.gifts[room] || {})[me] || {})[k]) }; }),
      giftsIn: Object.keys((cardEx.gifts[room] || {})[me] || {}).map(function(k){ const g = cardEx.gifts[room][me][k]; return { from: g.from, at: g.at }; }),
      gacha: cardGachaOf(room, me),
      rb: (((cardEx.saves[room] || {})[cardKey(me)]) || {}).rb || 0,
      deals: deals.filter(function(d){ return d.state !== 'done' || Date.now() - d.updatedAt < 3600000; }).slice(-20).map(cardPublicDeal),
      inventory: inventory,
      mode: cardModeOf(room)
    });
    return;
  }
  /* さいごの カードこうかん: こうりゅうした ともだちに カードを おくる。gifts[room][あいて][じぶん] = { from, state, at } */
  if(req.method === 'POST' && url === '/api/card/gift'){
    readJsonBody(req, function(body){
      const room = normalizeRoom(body && body.room), me = cardKey(body && body.me), to = cardKey(body && body.to), st = body && body.state;
      if(!me || !to || me === to || to === CARD_ALT_KEY || !st || !Array.isArray(st.items) || st.items.length > 200 || typeof st.w !== 'number' || typeof st.h !== 'number'){ sendJson(res, 400, { error: 'invalid' }); return; }
      if(JSON.stringify(st).length > 300 * 1024){ sendJson(res, 413, { error: 'too large' }); return; }
      if(cardPartnerKeys(room, me).indexOf(to) < 0){ sendJson(res, 403, { error: 'not partner' }); return; }
      if(!cardEx.gifts[room]) cardEx.gifts[room] = {};
      if(!cardEx.gifts[room][to]) cardEx.gifts[room][to] = {};
      const sh = (cardEx.shops[room] || {})[me];
      cardEx.gifts[room][to][me] = { from: String(body.from || (sh && sh.label) || me).slice(0, 12), state: st, at: Date.now() };
      saveCardEx();
      sendJson(res, 200, { ok: true });
    });
    return;
  }
  if(req.method === 'GET' && url === '/api/card/gifts'){
    const room = normalizeRoom(getQueryParam(queryString, 'room')), me = cardKey(getQueryParam(queryString, 'me'));
    const m = (cardEx.gifts[room] || {})[me] || {};
    sendJson(res, 200, { gifts: Object.keys(m).map(function(k){ return m[k]; }).sort(function(a, b){ return b.at - a.at; }) });
    return;
  }
  /* 1ねんかんの ふりかえり（たんげんべつ 5だんかい）。fk[room] = { stu:{ばんごう:{r:{たんげん:{k,m}},at}}, assign:{ばんごう:{a,b}} } */
  if(req.method === 'POST' && url === '/api/fk/save'){
    readJsonBody(req, function(body){
      const num = parseInt(body && body.num, 10), room = normalizeRoom(body && body.room);
      if(!(num >= 1 && num <= 60)){ sendJson(res, 400, { error: 'invalid' }); return; }
      const r = {}, src = (body.r && typeof body.r === 'object') ? body.r : {};
      Object.keys(src).slice(0, 30).forEach(function(u){
        const k = parseInt(src[u] && src[u].k, 10) || 0, m = parseInt(src[u] && src[u].m, 10) || 0;
        if(/^\d{1,2}$/.test(u) && (k >= 1 && k <= 4 || m >= 1 && m <= 4)) r[u] = { k: k >= 1 && k <= 4 ? k : 0, m: m >= 1 && m <= 4 ? m : 0 };
      });
      if(!cardEx.fk[room]) cardEx.fk[room] = { stu: {}, assign: {} };
      const pick = function(a){ return Array.isArray(a) ? a.map(function(x){ return parseInt(x, 10); }).filter(function(x){ return x >= 1 && x <= 30; }).slice(0, 3) : []; };
      const pk = { k: pick(body.pk && body.pk.k), m: pick(body.pk && body.pk.m) };
      cardEx.fk[room].stu[num] = { r: r, pk: pk, t: String(body.t || '').replace(/[\r\n]+/g, ' ').slice(0, 200), at: Date.now() };
      saveCardEx();
      sendJson(res, 200, { ok: true });
    });
    return;
  }
  if(req.method === 'GET' && url === '/api/fk/mine'){
    const room = normalizeRoom(getQueryParam(queryString, 'room')), num = parseInt(getQueryParam(queryString, 'num'), 10);
    const f = (cardEx.fk || {})[room];
    sendJson(res, 200, { mine: f && f.stu[num] || null });
    return;
  }
  if(req.method === 'GET' && url === '/api/fk/all'){
    const f = (cardEx.fk || {})[normalizeRoom(getQueryParam(queryString, 'room'))] || { stu: {}, assign: {} };
    sendJson(res, 200, f);
    return;
  }
  if(req.method === 'POST' && url === '/api/fk/delete'){
    readJsonBody(req, function(body){
      const room = normalizeRoom(body && body.room), f = (cardEx.fk || {})[room];
      if(f){
        if(body.all === true){ f.stu = {}; f.assign = {}; }
        else { const n = parseInt(body.num, 10); delete f.stu[n]; delete f.assign[n]; }
        saveCardEx();
      }
      sendJson(res, 200, { ok: true });
    });
    return;
  }
  if(req.method === 'POST' && url === '/api/fk/assign'){
    readJsonBody(req, function(body){
      const room = normalizeRoom(body && body.room), a = {};
      Object.keys((body && body.assign) || {}).slice(0, 60).forEach(function(n){
        const x = body.assign[n]; if(x && parseInt(x.a, 10) > 0 && parseInt(x.b, 10) > 0) { a[parseInt(n, 10)] = { a: parseInt(x.a, 10), b: parseInt(x.b, 10) }; if(typeof x.t === 'string' && x.t.trim()) a[parseInt(n, 10)].t = x.t.slice(0, 800); }
      });
      if(!cardEx.fk[room]) cardEx.fk[room] = { stu: {}, assign: {} };
      cardEx.fk[room].assign = a; saveCardEx();
      sendJson(res, 200, { ok: true });
    });
    return;
  }
  /* ふりかえり: 1にち 1かい（なんど でも おくりなおせる）。せいとごと・ひづけごとに とっておく */
  if(req.method === 'POST' && url === '/api/card/reflect'){
    readJsonBody(req, function(body){
      const label = body && typeof body.me === 'string' ? body.me.trim().slice(0, 12) : '';
      if(!label){ sendJson(res, 400, { error: 'invalid' }); return; }
      const room = normalizeRoom(body.room), key = cardKey(label);
      const sc = body.scores || {};
      const score = function(v){ v = parseInt(v, 10); return v >= 1 && v <= 3 ? v : 0; };
      const can = Array.isArray(body.can) ? body.can.map(function(x){ return String(x).slice(0, 20); }).slice(0, 12) : [];
      const text = String(body.text || '').replace(/[\r\n]+/g, ' ').slice(0, 80);
      if(!cardEx.reflects[room]) cardEx.reflects[room] = {};
      if(!cardEx.reflects[room][key]) cardEx.reflects[room][key] = {};
      const day = cardDayOf(Date.now());
      cardEx.reflects[room][key][day] = { label: label, say: score(sc.say), talk: score(sc.talk), fun: score(sc.fun), can: can, text: text, at: Date.now() };
      /* ふるい ひづけは 60にちぶんだけ */
      Object.keys(cardEx.reflects[room][key]).forEach(function(d){ if(Number(d) < day - 60) delete cardEx.reflects[room][key][d]; });
      saveCardEx();
      sendJson(res, 200, { ok: true });
    });
    return;
  }
  if(req.method === 'GET' && url === '/api/card/reflect'){
    const room = normalizeRoom(getQueryParam(queryString, 'room')), key = cardKey(getQueryParam(queryString, 'me'));
    const r = (((cardEx.reflects || {})[room] || {})[key] || {})[cardDayOf(Date.now())] || null;
    sendJson(res, 200, { reflect: r });
    return;
  }
  if(req.method === 'GET' && url === '/api/card/reflect/all'){
    const room = normalizeRoom(getQueryParam(queryString, 'room'));
    const qd = parseInt(getQueryParam(queryString, 'day'), 10), day = isNaN(qd) ? cardDayOf(Date.now()) : qd;
    const m = (cardEx.reflects || {})[room] || {};
    const list = Object.keys(m).filter(function(k){ return m[k][day]; }).map(function(k){ return Object.assign({ meKey: k }, m[k][day]); });
    const days = {};
    Object.keys(m).forEach(function(k){ Object.keys(m[k]).forEach(function(d){ days[d] = (days[d] || 0) + 1; }); });
    sendJson(res, 200, { room: room, day: day, today: cardDayOf(Date.now()), list: list, days: days });
    return;
  }
  if(req.method === 'GET' && url === '/api/card/keepalive'){
    /* Supabase が つかわれなくて とまらないように、1かい よみだす（GitHub Actions から ていきてきに よぶ） */
    if(!SB_ON) return sendJson(res, 200, { ok: true, supabase: false });
    fetch(SB_URL + '/rest/v1/card_kv?select=k&limit=1', { headers: sbHeaders() })
      .then(function(r){ sendJson(res, 200, { ok: r.ok, supabase: true, status: r.status }); })
      .catch(function(){ sendJson(res, 200, { ok: false, supabase: true }); });
    return;
  }
  if(req.method === 'POST' && url === '/api/card/gacha'){
    readJsonBody(req, function(body){
      const room = normalizeRoom(body && body.room), me = cardKey(body && body.me);
      if(!me || !(cardEx.shops[room] || {})[me] || me === CARD_ALT_KEY){ sendJson(res, 400, { error: 'invalid' }); return; }
      const g = cardGachaOf(room, me);
      if(g.tickets < 1){ sendJson(res, 400, { error: 'no ticket' }); return; }
      const r = { shape: CARD_SHAPES[cardRand(CARD_SHAPES.length)], size: 'big', color: CARD_COLORS[cardRand(CARD_COLORS.length)], qty: 1 + cardRand(3), at: Date.now() };
      if(!cardEx.gacha[room]) cardEx.gacha[room] = {};
      if(!cardEx.gacha[room][me]) cardEx.gacha[room][me] = [];
      cardEx.gacha[room][me].push(r);
      saveCardEx();
      sendJson(res, 200, { ok: true, result: r, gacha: cardGachaOf(room, me) });
    });
    return;
  }
  if(req.method === 'POST' && url === '/api/card/mode'){
    readJsonBody(req, function(body){
      const room = normalizeRoom(body && body.room);
      const mode = body && body.mode === 'free' ? 'free' : 'material';
      cardEx.modes[room] = mode;
      saveCardEx();
      sendJson(res, 200, { ok: true, mode: mode });
    });
    return;
  }
  if(req.method === 'POST' && url === '/api/card/deal/start'){
    readJsonBody(req, function(body){
      const room = normalizeRoom(body && body.room);
      const me = cardKey(body && body.me), shopKey = cardKey(body && body.shop);
      const shops = cardEx.shops[room] || {};
      if(!me || !shops[me] || !shops[shopKey] || me === shopKey){ sendJson(res, 400, { error: 'invalid' }); return; }
      const list = cardDealsOf(room);
      let d = list.filter(function(x){ return x.customerKey === me && x.shopKey === shopKey && x.state !== 'done'; })[0];
      if(!d && shopKey === CARD_ALT_KEY && cardAltUsed(room, me) >= CARD_ALT_TIMES){ sendJson(res, 400, { error: 'limit' }); return; }
      if(!d && shopKey !== CARD_ALT_KEY && cardGaveTo(room, shopKey, me) >= CARD_PAIR_MAX){ sendJson(res, 400, { error: 'limit' }); return; }
      if(!d){
        d = { id: crypto.randomBytes(4).toString('hex'), customerKey: me, shopKey: shopKey, customer: shops[me].label, shop: shops[shopKey].label,
          state: 'start', want: null, offer: null, item: null, log: [], updatedAt: Date.now() };
        list.push(d);
        if(list.length > 1500) list.splice(0, list.length - 1500);
        saveCardEx();
      }
      sendJson(res, 200, { ok: true, id: d.id });
    });
    return;
  }
  if(req.method === 'POST' && url === '/api/card/deal/act'){
    readJsonBody(req, function(body){
      const room = normalizeRoom(body && body.room), me = cardKey(body && body.me);
      const d = cardDealsOf(room).filter(function(x){ return x.id === (body && body.id); })[0];
      if(!d || !cardAct(room, d, me, body.act, body)){ sendJson(res, 400, { error: 'not allowed' }); return; }
      saveCardEx();
      sendJson(res, 200, { ok: true });
    });
    return;
  }
  // 生徒の じどう ほぞん（カード と もらった ざいりょう）
  if(req.method === 'POST' && url === '/api/card/save'){
    readJsonBody(req, function(body){
      const label = body && typeof body.me === 'string' ? body.me.trim().slice(0, 12) : '';
      const st = body && body.state;
      if(!label || !st || !Array.isArray(st.items) || st.items.length > 200 || typeof st.w !== 'number'){ sendJson(res, 400, { error: 'invalid' }); return; }
      const inv = Array.isArray(body.inventory) ? body.inventory.slice(0, 200).map(function(it){
        return { id: String(it.id || '').slice(0, 40), shape: String(it.shape || ''), size: String(it.size || ''), color: String(it.color || ''), qty: Math.max(1, Math.min(99, Math.floor(Number(it.qty) || 1))) };
      }) : [];
      if(JSON.stringify(st).length > 300 * 1024){ sendJson(res, 413, { error: 'too large' }); return; }
      const room = normalizeRoom(body.room);
      const dev = typeof body.dev === 'string' ? body.dev.slice(0, 24) : '';
      const more = Array.isArray(body.more) ? body.more.slice(0, 5).filter(function(m){ return m && Array.isArray(m.items) && m.items.length <= 200 && typeof m.w === 'number' && JSON.stringify(m).length <= 300 * 1024; }) : [];
      if(!cardEx.saves[room]) cardEx.saves[room] = {};
      const key = cardKey(label), prev = cardEx.saves[room][key] || null;
      if(!prev && Object.keys(cardEx.saves[room]).length >= 120){ sendJson(res, 400, { error: 'room full' }); return; }
      const now = Date.now();
      let hist = prev && prev.hist ? prev.hist.slice() : [];
      let switchedAt = prev ? prev.devSwitchedAt || null : null;
      const switched = !!(prev && prev.dev && dev && prev.dev !== dev);
      if(switched) switchedAt = now;
      /* ばんごうの おしまちがい・べつの たんまつの うわがき に そなえて、まえの ほぞんを 3つまで とっておく */
      if(prev && prev.state && prev.state.items && prev.state.items.length && (switched || now - prev.at > 120000)){
        hist.push({ label: prev.label, state: prev.state, more: prev.more || [], inventory: prev.inventory, at: prev.at, dev: prev.dev || '' });
        if(hist.length > 3) hist = hist.slice(hist.length - 3);
      }
      /* せんせいが もどした あと、せいとが まだ それを うけとって いない ままの うわがきは ことわる */
      if(prev && prev.rb && body.rb !== undefined && (Number(body.rb) || 0) < prev.rb){ sendJson(res, 200, { ok: false, restored: true, rb: prev.rb }); return; }
      cardEx.saves[room][key] = { label: label, state: st, more: more, inventory: inv, at: now, dev: dev, devSwitchedAt: switchedAt, hist: hist, rb: prev ? prev.rb || 0 : 0 };
      saveCardEx();
      sendJson(res, 200, { ok: true, at: now });
    });
    return;
  }
  if(req.method === 'GET' && url === '/api/card/hist'){
    const room = normalizeRoom(getQueryParam(queryString, 'room'));
    const sv = (cardEx.saves[room] || {})[cardKey(getQueryParam(queryString, 'me'))] || null;
    sendJson(res, 200, { hist: sv ? sv.hist || [] : [] });
    return;
  }
  if(req.method === 'POST' && url === '/api/card/rollback'){
    readJsonBody(req, function(body){
      const room = normalizeRoom(body && body.room), key = cardKey(body && body.me);
      const sv = (cardEx.saves[room] || {})[key];
      const h = sv && sv.hist && sv.hist[parseInt(body.idx, 10)];
      if(!sv || !h){ sendJson(res, 400, { error: 'not found' }); return; }
      sv.hist.push({ label: sv.label, state: sv.state, more: sv.more || [], inventory: sv.inventory, at: sv.at, dev: sv.dev || '' });
      if(sv.hist.length > 3) sv.hist = sv.hist.slice(sv.hist.length - 3);
      sv.state = h.state; sv.more = h.more || []; sv.inventory = h.inventory; sv.at = Date.now(); sv.dev = h.dev || ''; sv.devSwitchedAt = null;
      sv.rb = Date.now();   /* せいとの がめんに 「せんせいが もどしたよ」を とどける ばんごう */
      saveCardEx();
      sendJson(res, 200, { ok: true });
    });
    return;
  }
  if(req.method === 'GET' && url === '/api/card/restore'){
    const room = normalizeRoom(getQueryParam(queryString, 'room'));
    const sv = (cardEx.saves[room] || {})[cardKey(getQueryParam(queryString, 'me'))] || null;
    sendJson(res, 200, { save: sv ? { label: sv.label, state: sv.state, more: sv.more || [], inventory: sv.inventory, at: sv.at, dev: sv.dev || '', rb: sv.rb || 0 } : null });
    return;
  }
  // 先生用: 教室の 生徒ぜんいんの ほぞんデータ
  if(req.method === 'GET' && url === '/api/card/teacher'){
    const room = normalizeRoom(getQueryParam(queryString, 'room'));
    const saves = cardEx.saves[room] || {}, shops = cardEx.shops[room] || {}, shares = cardShares[room] || {};
    const keys = {};
    [saves, shops, shares].forEach(function(m){ Object.keys(m).forEach(function(k){ if(k !== CARD_ALT_KEY) keys[k] = 1; }); });
    const deals = cardDealsOf(room);
    const students = Object.keys(keys).map(function(k){
      const sv = saves[k] || null, sh = shops[k] || null, sr = shares[k] || null;
      const mergedInv = cardMergeInv([cardInvOf(room, k), sv ? sv.inventory : []]);
      return {
        label: (sv && sv.label) || (sh && sh.label) || (sr && sr.label) || k,
        state: sv ? sv.state : (sr ? sr.state : null),
        more: sv ? sv.more || [] : [],
        savedAt: sv ? sv.at : null,
        devSwitchedAt: sv ? sv.devSwitchedAt || null : null,
        histCount: sv && sv.hist ? sv.hist.length : 0,
        meKey: k,
        shared: !!sr, sharedAt: sr ? sr.at : null,
        stockLeft: sh ? sh.stock.length : null,
        inventory: mergedInv,
        dealsDone: deals.filter(function(d){ return (d.customerKey === k || d.shopKey === k) && d.state === 'done' && d.gaveQty; }).length,
        givenTotal: deals.filter(function(d){ return d.shopKey === k && d.gaveQty; }).reduce(function(a, d){ return a + d.gaveQty; }, 0)
      };
    }).sort(function(a, b){ return String(a.label).localeCompare(String(b.label), 'ja', { numeric: true }); });
    sendJson(res, 200, { room: room, students: students, mode: cardModeOf(room) });
    return;
  }
  if(req.method === 'GET' && /^\/fk-face-[1-4]\.png$/.test(url)){
    serveFile(res, path.join(PUBLIC_DIR, url.slice(1)), 'image/png');
    return;
  }
  if(req.method === 'GET' && (url === '/furikaeri' || url === '/furikaeri-teacher' || url === '/fk-data.js' || url === '/xlsx.full.min.js')){
    const f = url === '/furikaeri' ? 'furikaeri.html' : url === '/furikaeri-teacher' ? 'furikaeri-teacher.html' : url === '/xlsx.full.min.js' ? 'xlsx.full.min.js' : 'fk-data.js';
    serveFile(res, path.join(PUBLIC_DIR, f), f.endsWith('.js') ? 'application/javascript; charset=utf-8' : 'text/html; charset=utf-8');
    return;
  }
  if(req.method === 'GET' && url === '/card-teacher'){
    serveFile(res, path.join(PUBLIC_DIR, 'card-teacher.html'), 'text/html; charset=utf-8');
    return;
  }
  if(req.method === 'GET' && url === '/api/card/list'){
    const room = normalizeRoom(getQueryParam(queryString, 'room'));
    const m = cardShares[room] || {};
    const list = Object.keys(m).map(function(k){ return m[k]; }).sort(function(a, b){ return b.at - a.at; });
    sendJson(res, 200, { room: room, cards: list });
    return;
  }

  /* ---------- アルファベット なかまわけ ---------- */
  if(req.method === 'GET' && url === '/sort'){
    serveFile(res, path.join(PUBLIC_DIR, 'sort.html'), 'text/html; charset=utf-8');
    return;
  }
  if(req.method === 'GET' && url === '/sort-teacher'){
    serveFile(res, path.join(PUBLIC_DIR, 'sort-teacher.html'), 'text/html; charset=utf-8');
    return;
  }
  if(req.method === 'GET' && url === '/sort-tv'){
    serveFile(res, path.join(PUBLIC_DIR, 'sort-tv.html'), 'text/html; charset=utf-8');
    return;
  }

  if(req.method === 'GET' && url === '/api/sort/photo'){
    const st = sortStudents[getQueryParam(queryString, 'id')];
    const m = st && typeof st.photo === 'string' ? st.photo.match(/^data:(image\/[a-z]+);base64,(.+)$/) : null;
    if(!m){ sendJson(res, 404, { error: 'not found' }); return; }
    const buf = Buffer.from(m[2], 'base64');
    res.writeHead(200, { 'Content-Type': m[1], 'Content-Length': buf.length, 'Cache-Control': 'public, max-age=604800, immutable', 'Access-Control-Allow-Origin': '*' });
    res.end(buf);
    return;
  }

  if(req.method === 'GET' && url === '/api/sort/state'){
    const room = normalizeRoom(getQueryParam(queryString, 'room'));
    const me = getQueryParam(queryString, 'me');
    // 通信量をへらす: 変化がなければ 304（本文なし）、あれば gzip で送る
    const body = JSON.stringify(publicSortState(room, me, getQueryParam(queryString, 'view') === 'tv'));
    const etag = '"' + crypto.createHash('md5').update(body).digest('hex') + '"';
    const hdr = {
      'Content-Type': 'application/json; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'no-cache',
      'ETag': etag,
      'Vary': 'Accept-Encoding'
    };
    if(req.headers['if-none-match'] === etag){ res.writeHead(304, hdr); res.end(); return; }
    if(/\bgzip\b/.test(String(req.headers['accept-encoding'] || '')) && body.length > 512){
      zlib.gzip(Buffer.from(body, 'utf8'), function(err, buf){
        if(err){ hdr['Content-Length'] = Buffer.byteLength(body); res.writeHead(200, hdr); res.end(body); return; }
        hdr['Content-Encoding'] = 'gzip'; hdr['Content-Length'] = buf.length;
        res.writeHead(200, hdr); res.end(buf);
      });
      return;
    }
    hdr['Content-Length'] = Buffer.byteLength(body);
    res.writeHead(200, hdr); res.end(body);
    return;
  }

  if(req.method === 'POST' && url === '/api/sort/register'){
    readJsonBody(req, function(body){
      if(!body){ sendJson(res, 400, { error: 'invalid body' }); return; }
      const room = normalizeRoom(body.room);
      let keep = null;
      const old = typeof body.replaceId === 'string' ? sortStudents[body.replaceId] : null;
      if(old && normalizeRoom(old.room) === room){
        if(body.inherit !== false) keep = { groups: old.groups || [] };
        delete sortStudents[body.replaceId];
      }
      const deviceId = typeof body.deviceId === 'string' ? body.deviceId.slice(0, 40) : '';
      if(deviceId){
        Object.keys(sortStudents).forEach(function(k){
          if(sortStudents[k].deviceId === deviceId && normalizeRoom(sortStudents[k].room) === room) delete sortStudents[k];
        });
      }
      const id = crypto.randomBytes(4).toString('hex');
      sortStudents[id] = {
        id: id,
        room: room,
        deviceId: deviceId,
        role: body.role === 'teacher' ? 'teacher' : 'student',
        no: (body.role !== 'teacher' && typeof body.no === 'number' && body.no >= 1 && body.no <= 99) ? Math.floor(body.no) : null,
        photo: typeof body.photo === 'string' ? body.photo : null,
        groups: keep ? keep.groups : [],
        registeredAt: Date.now(),
        updatedAt: Date.now()
      };
      if(old && body.inherit !== false){
        // 古い id への「いいね」「スポットライト」「クイズ」を、新しい id に ひきつぐ
        Object.keys(sortStudents).forEach(function(k){
          (sortStudents[k].groups || []).forEach(function(g){
            if(Array.isArray(g.likes)){ const i = g.likes.indexOf(body.replaceId); if(i >= 0) g.likes[i] = id; }
            if(Array.isArray(g.hards)){ const j = g.hards.indexOf(body.replaceId); if(j >= 0) g.hards[j] = id; }
          });
        });
        const r = sortRooms[room];
        if(r){
          if(r.spot && r.spot.sid === body.replaceId) r.spot.sid = id;
          if(Array.isArray(r.picks)) r.picks.forEach(function(q){ if(q.sid === body.replaceId) q.sid = id; });
          if(Array.isArray(r.queue)) r.queue.forEach(function(q){ if(q.sid === body.replaceId) q.sid = id; });
          saveSortRooms();
        }
      }
      saveSortStudents();
      sendJson(res, 200, { id: id, room: room });
    });
    return;
  }

  // グループを 1つずつ みんなに みせる（おくりなおすと、なかみが かわったときは いいねが リセット）
  if(req.method === 'POST' && url === '/api/sort/share-group'){
    readJsonBody(req, function(body){
      const st = body && sortStudents[body.id];
      if(!st){ sendJson(res, 404, { error: 'unknown student' }); return; }
      const g = cleanSortGroup(body.group);
      if(!g){ sendJson(res, 400, { error: 'invalid group' }); return; }
      if(!Array.isArray(st.groups)) st.groups = [];
      const cur = st.groups.filter(function(x){ return x.gid === g.gid; })[0];
      if(cur){
        const changed = cur.name !== g.name || cur.letters.join('') !== g.letters.join('');
        cur.name = g.name; cur.letters = g.letters;
        if(changed){ cur.likes = []; cur.hards = []; cur.at = Date.now(); }
      } else {
        if(st.groups.length >= SORT_MAX_GROUPS){ sendJson(res, 400, { error: 'too many' }); return; }
        st.groups.push({ gid: g.gid, name: g.name, letters: g.letters, at: Date.now(), likes: [], hards: [] });
      }
      st.updatedAt = Date.now();
      saveSortStudents();
      sendJson(res, 200, { ok: true });
    });
    return;
  }

  if(req.method === 'POST' && url === '/api/sort/unshare-group'){
    readJsonBody(req, function(body){
      const st = body && sortStudents[body.id];
      if(st && Array.isArray(st.groups)){
        st.groups = st.groups.filter(function(g){ return g.gid !== body.gid; });
        st.updatedAt = Date.now();
        saveSortStudents();
      }
      sendJson(res, 200, { ok: true });
    });
    return;
  }

  if(req.method === 'POST' && url === '/api/sort/like'){
    readJsonBody(req, function(body){
      const me = body && sortStudents[body.me];
      const g = body && me ? sortFindGroup(normalizeRoom(me.room), body.target, body.gid) : null;
      if(!me || !g || body.me === body.target){
        sendJson(res, 400, { error: 'invalid' });
        return;
      }
      if(!Array.isArray(g.likes)) g.likes = [];
      if(!Array.isArray(g.hards)) g.hards = [];
      const i = g.likes.indexOf(body.me);
      if(i >= 0) g.likes.splice(i, 1);
      else {
        g.likes.push(body.me);
        const h = g.hards.indexOf(body.me);   // 「わかった」と「むずかしい」は どちらか1つ
        if(h >= 0) g.hards.splice(h, 1);
      }
      saveSortStudents();
      sendJson(res, 200, { ok: true, liked: i < 0, likes: g.likes.length, hards: g.hards.length });
    });
    return;
  }

  if(req.method === 'POST' && url === '/api/sort/hard'){
    readJsonBody(req, function(body){
      const me = body && sortStudents[body.me];
      const g = body && me ? sortFindGroup(normalizeRoom(me.room), body.target, body.gid) : null;
      if(!me || !g || body.me === body.target){
        sendJson(res, 400, { error: 'invalid' });
        return;
      }
      if(!Array.isArray(g.likes)) g.likes = [];
      if(!Array.isArray(g.hards)) g.hards = [];
      const i = g.hards.indexOf(body.me);
      if(i >= 0) g.hards.splice(i, 1);
      else {
        g.hards.push(body.me);
        const l = g.likes.indexOf(body.me);
        if(l >= 0) g.likes.splice(l, 1);
      }
      saveSortStudents();
      sendJson(res, 200, { ok: true, hard: i < 0, likes: g.likes.length, hards: g.hards.length });
    });
    return;
  }

  if(req.method === 'POST' && url === '/api/sort/phase'){
    readJsonBody(req, function(body){
      const room = normalizeRoom(body && body.room);
      const r = getSortRoom(room);
      r.phase = (body && body.phase === 'open') ? 'open' : 'making';
      saveSortRooms();
      sendJson(res, 200, { ok: true, phase: r.phase });
    });
    return;
  }

  // TVに出すグループ・タイトルのかくす／出す
  if(req.method === 'POST' && url === '/api/sort/spotlight'){
    readJsonBody(req, function(body){
      const room = normalizeRoom(body && body.room);
      const r = getSortRoom(room);
      if(body && Object.prototype.hasOwnProperty.call(body, 'sid')){
        const next = (typeof body.sid === 'string' && typeof body.gid === 'string' && sortFindGroup(room, body.sid, body.gid)) ? { sid: body.sid, gid: body.gid } : null;
        const same = next && r.spot && r.spot.sid === next.sid && r.spot.gid === next.gid;
        if(!same) r.revealed = false;
        r.spot = next;
        r.queue = null; r.qi = 0; // 1つだけ出すときは、クイズは おわる
      }
      if(body && typeof body.hideTitles === 'boolean') r.hideTitles = body.hideTitles;
      if(body && typeof body.reveal === 'boolean') r.revealed = !!r.spot && body.reveal;
      saveSortRooms();
      sendJson(res, 200, { ok: true });
    });
    return;
  }

  // TV の一覧に のせるグループを ピックアップ（1つずつ／ぜんぶ かいじょ）
  if(req.method === 'POST' && url === '/api/sort/pick'){
    readJsonBody(req, function(body){
      const room = normalizeRoom(body && body.room);
      const r = getSortRoom(room);
      if(body && body.clear){
        r.picks = [];
      } else if(body && typeof body.sid === 'string' && typeof body.gid === 'string' && sortFindGroup(room, body.sid, body.gid)){
        const i = r.picks.findIndex(function(q){ return q.sid === body.sid && q.gid === body.gid; });
        const on = typeof body.on === 'boolean' ? body.on : i < 0;
        if(on && i < 0) r.picks.push({ sid: body.sid, gid: body.gid });
        if(!on && i >= 0) r.picks.splice(i, 1);
      }
      saveSortRooms();
      sendJson(res, 200, { ok: true, picks: r.picks.length });
    });
    return;
  }

  // いいねが多いグループだけで 最後のクイズ
  if(req.method === 'POST' && url === '/api/sort/quiz-start'){
    readJsonBody(req, function(body){
      const room = normalizeRoom(body && body.room);
      const r = getSortRoom(room);
      const count = Math.max(1, Math.min(20, parseInt(body && body.count, 10) || 5));
      const rank = sortRanking(room).filter(function(x){ return x.likes >= 1; });
      if(!rank.length){ sendJson(res, 400, { error: 'no likes' }); return; }
      let cut = rank.length <= count ? rank.length : count;
      // 同じいいね数は、まとめて入れる（20こまで）
      while(cut < rank.length && cut < 20 && rank[cut].likes === rank[cut - 1].likes) cut++;
      r.queue = rank.slice(0, cut).map(function(x){ return { sid: x.sid, gid: x.gid }; });
      // 出題は、いいねの少ない順から（さいごが いちばん 人気）
      r.queue.reverse();
      r.qi = 0;
      r.spot = { sid: r.queue[0].sid, gid: r.queue[0].gid };
      r.revealed = false;
      r.hideTitles = true;
      saveSortRooms();
      sendJson(res, 200, { ok: true, n: r.queue.length });
    });
    return;
  }

  if(req.method === 'POST' && url === '/api/sort/quiz-step'){
    readJsonBody(req, function(body){
      const room = normalizeRoom(body && body.room);
      const r = getSortRoom(room);
      if(r.queue){
        const d = (body && body.dir === -1) ? -1 : 1;
        const next = Math.max(0, Math.min(r.queue.length - 1, (r.qi || 0) + d));
        if(next !== r.qi){ r.qi = next; r.revealed = false; }
        r.spot = { sid: r.queue[r.qi].sid, gid: r.queue[r.qi].gid };
        saveSortRooms();
      }
      sendJson(res, 200, { ok: true });
    });
    return;
  }

  if(req.method === 'POST' && url === '/api/sort/quiz-stop'){
    readJsonBody(req, function(body){
      const room = normalizeRoom(body && body.room);
      const r = getSortRoom(room);
      r.queue = null; r.qi = 0; r.spot = null; r.revealed = false;
      saveSortRooms();
      sendJson(res, 200, { ok: true });
    });
    return;
  }

  if(req.method === 'POST' && url === '/api/sort/remove'){
    readJsonBody(req, function(body){
      const room = normalizeRoom(body && body.room);
      const id = body && typeof body.id === 'string' ? body.id : '';
      if(id && sortStudents[id] && normalizeRoom(sortStudents[id].room) === room){
        delete sortStudents[id];
        saveSortStudents();
      }
      sendJson(res, 200, { ok: true });
    });
    return;
  }

  if(req.method === 'POST' && url === '/api/sort/reset-likes'){
    readJsonBody(req, function(body){
      const room = normalizeRoom(body && body.room);
      let n = 0;
      sortPlayers(room).forEach(function(id){
        (sortStudents[id].groups || []).forEach(function(g){ n += (g.likes || []).length + (g.hards || []).length; g.likes = []; g.hards = []; });
      });
      saveSortStudents();
      sendJson(res, 200, { ok: true, cleared: n });
    });
    return;
  }

  if(req.method === 'POST' && url === '/api/sort/reset'){
    readJsonBody(req, function(body){
      const room = normalizeRoom(body && body.room);
      Object.keys(sortStudents).forEach(function(id){
        if(normalizeRoom(sortStudents[id].room) === room) delete sortStudents[id];
      });
      sortRooms[room] = { phase: 'making', hideTitles: true, spot: null, revealed: false, queue: null, qi: 0, picks: [] };
      saveSortStudents();
      saveSortRooms();
      sendJson(res, 200, { ok: true, room: room });
    });
    return;
  }

  /* ---------- イニシャルカード交換ゲーム ---------- */
  if(req.method === 'GET' && url === '/initial'){
    serveFile(res, path.join(PUBLIC_DIR, 'initial.html'), 'text/html; charset=utf-8');
    return;
  }
  if(req.method === 'GET' && url === '/initial-teacher'){
    serveFile(res, path.join(PUBLIC_DIR, 'initial-teacher.html'), 'text/html; charset=utf-8');
    return;
  }
  if(req.method === 'GET' && url === '/initial-tv'){
    serveFile(res, path.join(PUBLIC_DIR, 'initial-tv.html'), 'text/html; charset=utf-8');
    return;
  }

  if(req.method === 'GET' && url === '/api/initial/photo'){
    const st = initialStudents[getQueryParam(queryString, 'id')];
    const m = st && typeof st.photo === 'string' ? st.photo.match(/^data:(image\/[a-z]+);base64,(.+)$/) : null;
    if(!m){ sendJson(res, 404, { error: 'not found' }); return; }
    const buf = Buffer.from(m[2], 'base64');
    res.writeHead(200, { 'Content-Type': m[1], 'Content-Length': buf.length, 'Cache-Control': 'public, max-age=604800, immutable', 'Access-Control-Allow-Origin': '*' });
    res.end(buf);
    return;
  }

  if(req.method === 'GET' && url === '/api/initial/state' && getQueryParam(queryString, 'me')){
    const room = normalizeRoom(getQueryParam(queryString, 'room'));
    const me = getQueryParam(queryString, 'me');
    const r = getInitialRoom(room);
    const st = initialStudents[me];
    const exists = !!(st && normalizeRoom(st.room) === room);
    let rank = null, total = 0;
    if(exists){
      const list = publicInitialList(room);
      total = list.length;
      const mine = list.filter(function(x){ return x.id === me; })[0];
      rank = mine ? mine.rank : null;
    }
    sendJson(res, 200, { room: room, phase: r.phase, mode: r.mode, autoFinished: !!r.autoFinished, dealtAt: r.dealtAt, exists: exists, rank: rank, total: total, me: exists ? initialMe(st) : null, quiz: (exists && st.role !== 'teacher') ? quizStudentView(room, st) : null });
    return;
  }

  if(req.method === 'GET' && url === '/api/initial/state'){
    const room = normalizeRoom(getQueryParam(queryString, 'room'));
    const r = getInitialRoom(room);
    const list = publicInitialList(room);
    sendJson(res, 200, {
      room: room, phase: r.phase, mode: r.mode, autoFinished: !!r.autoFinished, dealtAt: r.dealtAt, students: list,
      madeCount: list.filter(function(s){ return !!s.made; }).length,
      clearedCount: list.filter(function(s){ return !!s.clearedAt; }).length
    });
    return;
  }

  if(req.method === 'POST' && url === '/api/initial/remove'){
    readJsonBody(req, function(body){
      const room = normalizeRoom(body && body.room);
      const id = body && typeof body.id === 'string' ? body.id : '';
      if(id && initialStudents[id] && normalizeRoom(initialStudents[id].room) === room){
        delete initialStudents[id];
        saveInitialStudents();
      }
      sendJson(res, 200, { ok: true });
    });
    return;
  }

  if(req.method === 'POST' && url === '/api/initial/reset'){
    readJsonBody(req, function(body){
      const room = normalizeRoom(body && body.room);
      initialRooms[room] = { phase: 'making', dealtAt: null, mode: getInitialRoom(room).mode };
      delete initialQuizzes[room];
      Object.keys(initialOffers).forEach(function(k){ if(initialOffers[k].room === room) delete initialOffers[k]; });
      saveInitialRooms();
      Object.keys(initialStudents).forEach(function(id){
        if(normalizeRoom(initialStudents[id].room) === room) delete initialStudents[id];
      });
      saveInitialStudents();
      sendJson(res, 200, { ok: true, room: room });
    });
    return;
  }

  if(req.method === 'POST' && url === '/api/initial/register'){
    readJsonBody(req, function(body){
      if(!body){ sendJson(res, 400, { error: 'invalid body' }); return; }
      const room = normalizeRoom(body.room);
      const deviceId = typeof body.deviceId === 'string' ? body.deviceId.slice(0, 40) : '';
      // ログインしなおし：前の登録（同じ教室の、同じ端末のもの）をさがす
      let old = null;
      if(typeof body.replaceId === 'string' && initialStudents[body.replaceId] && normalizeRoom(initialStudents[body.replaceId].room) === room){
        old = initialStudents[body.replaceId];
      }
      if(!old && deviceId){
        Object.keys(initialStudents).forEach(function(k){
          if(!old && initialStudents[k].deviceId === deviceId && normalizeRoom(initialStudents[k].room) === room) old = initialStudents[k];
        });
      }
      if(typeof body.replaceId === 'string' && initialStudents[body.replaceId] && normalizeRoom(initialStudents[body.replaceId].room) === room){
        delete initialStudents[body.replaceId];
      }
      if(deviceId){
        Object.keys(initialStudents).forEach(function(k){
          if(initialStudents[k].deviceId === deviceId && normalizeRoom(initialStudents[k].room) === room) delete initialStudents[k];
        });
      }
      const id = crypto.randomBytes(4).toString('hex');
      initialStudents[id] = {
        id: id,
        room: room,
        deviceId: deviceId,
        role: body.role === 'teacher' ? 'teacher' : 'student',
        family: '',
        given: '',
        no: (body.role !== 'teacher' && typeof body.no === 'number' && body.no >= 1 && body.no <= 99) ? Math.floor(body.no) : null,
        photo: typeof body.photo === 'string' ? body.photo : null,
        made: null,
        hand: null,
        dealt: null,
        exchanges: 0,
        clearedAt: null,
        laps: [],
        round: 1,
        target: null,
        targetFrom: null,
        registeredAt: Date.now(),
        updatedAt: Date.now()
      };
      // 「つづきから」：カード・周回数をそのまま引きつぐ（番号や写真をまちがえて登録したときなど）
      let inherited = false;
      if(body.inherit === true && old && (old.made || old.hand)){
        const n = initialStudents[id];
        ['family', 'given', 'made', 'hand', 'dealt', 'exchanges', 'clearedAt', 'laps', 'round', 'target', 'pendingAdvance'].forEach(function(f){
          if(old[f] !== undefined) n[f] = old[f];
        });
        n.targetFrom = old.targetFrom === old.id ? id : (old.targetFrom || null);
        n.registeredAt = old.registeredAt || n.registeredAt;
        // 古い id を指している情報を、新しい id につけかえる
        Object.keys(initialStudents).forEach(function(k){
          if(initialStudents[k].targetFrom === old.id) initialStudents[k].targetFrom = id;
        });
        remapInitialQuizId(room, old.id, id);
        const rr = initialRooms[room];
        if(rr && Array.isArray(rr.order)){
          rr.order = rr.order.map(function(x){ return x === old.id ? id : x; });
          saveInitialRooms();
        }
        inherited = true;
      }
      // 古い id の交換の依頼は、とりけす
      Object.keys(initialOffers).forEach(function(k){
        if(old && (initialOffers[k].from === old.id || initialOffers[k].to === old.id)) delete initialOffers[k];
      });
      saveInitialStudents();
      sendJson(res, 200, { id: id, room: room, inherited: inherited });
    });
    return;
  }

  // イニシャルカードを作る（苗字・名前の頭文字）。配られたあとは変えられません。
  if(req.method === 'POST' && url === '/api/initial/make'){
    readJsonBody(req, function(body){
      if(!body || !body.id || !initialStudents[body.id]){
        sendJson(res, 404, { error: 'unknown student' });
        return;
      }
      if(!isInitialPair(body.cards)){
        sendJson(res, 400, { error: 'invalid cards' });
        return;
      }
      // なまえ（ひらがな）は かならず必要
      const family = cleanKanaName(body.family);
      const given = cleanKanaName(body.given);
      if(!family || !given){
        sendJson(res, 400, { error: 'name required' });
        return;
      }
      const s = initialStudents[body.id];
      if(isInitialPair(s.hand)){
        sendJson(res, 409, { error: 'already dealt' });
        return;
      }
      s.made = body.cards.slice();
      s.family = family;
      s.given = given;
      s.updatedAt = Date.now();
      saveInitialStudents();
      sendJson(res, 200, { ok: true, me: initialMe(s) });
    });
    return;
  }

  // 先生：カードを回収して、2枚ずつ配りなおす
  if(req.method === 'POST' && url === '/api/initial/deal'){
    readJsonBody(req, function(body){
      const room = normalizeRoom(body && body.room);
      const result = dealInitialCards(room);
      if(!result.ok){
        sendJson(res, 200, { ok: false, error: 'need2', count: result.count });
        return;
      }
      sendJson(res, 200, { ok: true, count: result.count });
    });
    return;
  }

  // 先生：モードを切りかえる（'single'=1周で終了 / 'endless'=終了を押すまで何周でも）
  if(req.method === 'POST' && url === '/api/initial/mode'){
    readJsonBody(req, function(body){
      const room = normalizeRoom(body && body.room);
      const r = getInitialRoom(room);
      r.mode = (body && body.mode === 'single') ? 'single' : 'endless';
      if(r.mode === 'endless'){
        // 1周で終了モードでクリアした人は、つぎの周へ進める
        Object.keys(initialStudents).forEach(function(id){
          const x = initialStudents[id];
          if(normalizeRoom(x.room) === room && x.pendingAdvance){
            x.pendingAdvance = false;
            advanceInitialRound(x);
          }
        });
        saveInitialStudents();
      }
      if(r.mode === 'single') maybeAutoFinishInitial(room);
      saveInitialRooms();
      sendJson(res, 200, { ok: true, room: room, mode: r.mode, phase: r.phase });
    });
    return;
  }

  // 先生：ゲームを終了する／再開する（手札・周回数はそのまま）
  if(req.method === 'POST' && (url === '/api/initial/finish' || url === '/api/initial/resume')){
    readJsonBody(req, function(body){
      const room = normalizeRoom(body && body.room);
      const r = getInitialRoom(room);
      if(url === '/api/initial/finish'){
        if(r.phase === 'playing'){ r.phase = 'finished'; r.finishedAt = Date.now(); r.autoFinished = false; }
      } else if(r.phase === 'finished'){
        r.phase = 'playing'; r.finishedAt = null; r.autoFinished = false;
      }
      saveInitialRooms();
      sendJson(res, 200, { ok: true, room: room, phase: r.phase });
    });
    return;
  }


  // 交換できる友だちの一覧（交換画面をひらいたときだけ取得）
  if(req.method === 'GET' && url === '/api/initial/peers'){
    const room = normalizeRoom(getQueryParam(queryString, 'room'));
    const me = getQueryParam(queryString, 'me');
    const peers = Object.keys(initialStudents).filter(function(id){
      const x = initialStudents[id];
      return id !== me && normalizeRoom(x.room) === room && isInitialPair(x.made) && isInitialPair(x.hand);
    }).map(function(id){
      const x = initialStudents[id];
      return { id: id, no: x.no || null, role: x.role || 'student', name: initialNameOf(x) };
    }).sort(function(a, b){
      if(a.role !== b.role) return a.role === 'teacher' ? 1 : -1;
      return (a.no || 999) - (b.no || 999);
    });
    sendJson(res, 200, { peers: peers });
    return;
  }

  // ヒント：いま自分がほしいカードを、手元に持っている友だち
  if(req.method === 'GET' && url === '/api/initial/hint'){
    const room = normalizeRoom(getQueryParam(queryString, 'room'));
    const me = initialStudents[getQueryParam(queryString, 'me')];
    if(!me || normalizeRoom(me.room) !== room || !isInitialPair(me.hand)){
      sendJson(res, 200, { ok: false, need: [], groups: [] });
      return;
    }
    if(getInitialRoom(room).phase !== 'playing'){
      sendJson(res, 200, { ok: false, need: [], groups: [] });
      return;
    }
    // まだ そろっていない文字
    const rest = me.hand.slice();
    const need = [];
    initialTarget(me).forEach(function(c){
      const i = rest.indexOf(c);
      if(i >= 0) rest.splice(i, 1); else need.push(c);
    });
    const uniq = need.filter(function(c, i){ return need.indexOf(c) === i; });
    const others = Object.keys(initialStudents).filter(function(id){
      const x = initialStudents[id];
      return id !== me.id && normalizeRoom(x.room) === room && isInitialPair(x.hand);
    });
    const groups = uniq.map(function(L){
      const people = others.filter(function(id){ return initialStudents[id].hand.indexOf(L) >= 0; });
      // いつも同じ人にあつまらないよう、ランダムな順にして、多すぎるときは6人まで
      for(let i = people.length - 1; i > 0; i--){
        const j = Math.floor(Math.random() * (i + 1));
        const t = people[i]; people[i] = people[j]; people[j] = t;
      }
      return {
        letter: L,
        total: people.length,
        people: people.slice(0, 6).map(function(id){
          const x = initialStudents[id];
          return { id: id, no: x.no || null, role: x.role || 'student', name: initialNameOf(x) };
        }).sort(function(a, b){ return (a.no || 999) - (b.no || 999); })
      };
    });
    me.hints = (me.hints || 0) + 1;
    saveInitialStudents();
    sendJson(res, 200, { ok: true, need: need, groups: groups });
    return;
  }

  // ---- イニシャルクイズ ----
  if(req.method === 'GET' && url === '/api/initial/quiz'){
    sendJson(res, 200, quizTeacherView(normalizeRoom(getQueryParam(queryString, 'room'))));
    return;
  }
  if(req.method === 'POST' && url === '/api/initial/quiz/start'){
    readJsonBody(req, function(body){
      const room = normalizeRoom(body && body.room);
      const r = startInitialQuiz(room, body && body.seconds);
      if(!r.ok){ sendJson(res, 200, { ok: false, error: r.same ? 'same' : 'need3', count: r.count }); return; }
      sendJson(res, 200, { ok: true, quiz: quizTeacherView(room) });
    });
    return;
  }
  if(req.method === 'POST' && (url === '/api/initial/quiz/reveal' || url === '/api/initial/quiz/stop' || url === '/api/initial/quiz/reset')){
    readJsonBody(req, function(body){
      const room = normalizeRoom(body && body.room);
      const q = getInitialQuiz(room);
      if(url.endsWith('/reveal')){ if(q.state === 'question') q.state = 'reveal'; }
      else if(url.endsWith('/stop')){ q.state = 'idle'; }
      else { delete initialQuizzes[room]; }
      sendJson(res, 200, { ok: true, quiz: quizTeacherView(room) });
    });
    return;
  }
  if(req.method === 'POST' && url === '/api/initial/quiz/answer'){
    readJsonBody(req, function(body){
      const st = body && initialStudents[body.id];
      if(!st){ sendJson(res, 404, { error: 'unknown student' }); return; }
      const room = normalizeRoom(st.room);
      const r = quizAnswer(room, st, body.choiceId, body.qid);
      sendJson(res, 200, { ok: r.ok, reason: r.reason || null, quiz: quizStudentView(room, st) });
    });
    return;
  }

  // 交換の依頼：「この友だちと、このカードを交換したい」
  if(req.method === 'POST' && url === '/api/initial/offer'){
    readJsonBody(req, function(body){
      const a = body && initialStudents[body.id];
      const b = body && initialStudents[body.to];
      if(!a || !b || a.id === b.id || normalizeRoom(a.room) !== normalizeRoom(b.room)){
        sendJson(res, 404, { error: 'unknown student' });
        return;
      }
      const ai = body.giveIdx;
      if((ai !== 0 && ai !== 1) || !isInitialPair(a.hand) || !isInitialPair(b.hand)){
        sendJson(res, 409, { error: 'not dealt' });
        return;
      }
      if(getInitialRoom(normalizeRoom(a.room)).phase !== 'playing'){
        sendJson(res, 409, { error: 'not playing' });
        return;
      }
      pruneInitialOffers();
      // 相手がすでに自分に依頼を出していたら、そのまま交換成立
      const back = initialOffers[b.id];
      if(back && back.to === a.id && b.hand[back.giveIdx] === back.give){
        const now = Date.now();
        const res2 = swapInitialCards(a, ai, b, back.giveIdx, now);
        b.notice = { kind: 'done', at: now, no: a.no || null, role: a.role || 'student', name: initialNameOf(a) };
        saveInitialStudents();
        sendJson(res, 200, { ok: true, done: true, lapJustCleared: res2.lapA, me: initialMe(a) });
        return;
      }
      initialOffers[a.id] = { id: crypto.randomBytes(4).toString('hex'), room: normalizeRoom(a.room), from: a.id, to: b.id, giveIdx: ai, give: a.hand[ai], at: Date.now() };
      a.notice = null;
      sendJson(res, 200, { ok: true, done: false, me: initialMe(a) });
    });
    return;
  }

  // 依頼をとりけす
  if(req.method === 'POST' && url === '/api/initial/offer-cancel'){
    readJsonBody(req, function(body){
      if(body && body.id) delete initialOffers[body.id];
      sendJson(res, 200, { ok: true });
    });
    return;
  }

  // 依頼を受ける（自分が出すカードをえらんで、交換成立）
  if(req.method === 'POST' && url === '/api/initial/accept'){
    readJsonBody(req, function(body){
      const b = body && initialStudents[body.id];
      if(!b){ sendJson(res, 404, { error: 'unknown student' }); return; }
      pruneInitialOffers();
      let offer = null;
      Object.keys(initialOffers).forEach(function(k){ if(initialOffers[k].id === body.offerId && initialOffers[k].to === b.id) offer = initialOffers[k]; });
      const a = offer ? initialStudents[offer.from] : null;
      if(!offer || !a){ sendJson(res, 409, { error: 'expired', me: initialMe(b) }); return; }
      const bi = body.giveIdx;
      if((bi !== 0 && bi !== 1) || !isInitialPair(a.hand) || !isInitialPair(b.hand)){
        sendJson(res, 400, { error: 'invalid' });
        return;
      }
      if(getInitialRoom(normalizeRoom(b.room)).phase !== 'playing'){
        sendJson(res, 409, { error: 'finished' });
        return;
      }
      if(a.hand[offer.giveIdx] !== offer.give){
        delete initialOffers[a.id];
        a.notice = { kind: 'expired', at: Date.now(), no: b.no || null, role: b.role || 'student', name: initialNameOf(b) };
        saveInitialStudents();
        sendJson(res, 409, { error: 'expired', me: initialMe(b) });
        return;
      }
      const now = Date.now();
      const r2 = swapInitialCards(a, offer.giveIdx, b, bi, now);
      a.notice = { kind: 'done', at: now, no: b.no || null, role: b.role || 'student', name: initialNameOf(b) };
      saveInitialStudents();
      sendJson(res, 200, { ok: true, lapJustCleared: r2.lapB, me: initialMe(b) });
    });
    return;
  }

  // 依頼をことわる
  if(req.method === 'POST' && url === '/api/initial/decline'){
    readJsonBody(req, function(body){
      const b = body && initialStudents[body.id];
      if(b){
        Object.keys(initialOffers).forEach(function(k){
          const o = initialOffers[k];
          if(o.id === body.offerId && o.to === b.id){
            const a = initialStudents[o.from];
            if(a) a.notice = { kind: 'declined', at: Date.now(), no: b.no || null, role: b.role || 'student', name: initialNameOf(b) };
            delete initialOffers[k];
          }
        });
        saveInitialStudents();
      }
      sendJson(res, 200, { ok: true });
    });
    return;
  }

  // （旧）手札を直接送る：画面からは使わない
  if(req.method === 'POST' && url === '/api/initial/hand'){
    readJsonBody(req, function(body){
      if(!body || !body.id || !initialStudents[body.id]){
        sendJson(res, 404, { error: 'unknown student' });
        return;
      }
      const s = initialStudents[body.id];
      if(!isInitialPair(s.made) || !isInitialPair(s.hand)){
        sendJson(res, 409, { error: 'not dealt' });
        return;
      }
      if(getInitialRoom(normalizeRoom(s.room)).phase === 'finished'){
        sendJson(res, 409, { error: 'finished' });
        return;
      }
      if(!isInitialPair(body.hand)){
        sendJson(res, 400, { error: 'invalid hand' });
        return;
      }
      const changed = body.hand[0] !== s.hand[0] || body.hand[1] !== s.hand[1];
      s.hand = body.hand.slice();
      if(changed) s.exchanges = (s.exchanges || 0) + 1;
      // 目標がそろったら1周クリア。記録を残して、じどうでつぎの周（ともだちのイニシャル）へ
      const lapJustCleared = changed ? checkInitialLap(s, Date.now()) : false;
      s.updatedAt = Date.now();
      saveInitialStudents();
      sendJson(res, 200, { ok: true, lapJustCleared: lapJustCleared, me: initialMe(s) });
    });
    return;
  }

  sendJson(res, 404, { error: 'not found' });
});

cardStoreLoad().then(function(){ server.listen(PORT, '0.0.0.0', function(){
  const nets = os.networkInterfaces();
  const addrs = [];
  Object.keys(nets).forEach(function(name){
    (nets[name] || []).forEach(function(net){
      if(net.family === 'IPv4' && !net.internal) addrs.push(net.address);
    });
  });

  console.log('');
  console.log('サーバーが起動しました（ポート ' + PORT + '）');
  console.log('');
  if(addrs.length === 0){
    console.log('※ Wi-Fiに接続されていないため、IPアドレスが見つかりませんでした。');
    console.log('  この端末をWi-Fiに接続してからやり直してください。');
  } else {
    console.log('■ 生徒用（各タブレット・スマホのブラウザで開く）');
    addrs.forEach(function(a){ console.log('   http://' + a + ':' + PORT + '/'); });
    console.log('');
    console.log('■ 先生用ダッシュボード（先生の端末で開く）');
    addrs.forEach(function(a){ console.log('   http://' + a + ':' + PORT + '/teacher'); });
    console.log('');
    console.log('■ TV表示用（TVにつないだ端末のブラウザで開く）');
    addrs.forEach(function(a){ console.log('   http://' + a + ':' + PORT + '/tv'); });
  }
  console.log('');
  console.log('終了するには Ctrl+C を押してください。');
  console.log('');
}); });
