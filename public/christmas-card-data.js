/*
 * クリスマス カードあつめ — カードのデータ（サーバーと3つの画面で共通）
 * ステージごとに12まいのカードがあります。★レアは、クラスに少ししかありません。
 */
(function(root){
  var D = {
    sets: {
      1: {
        title: "サンタさんずかん",
        cards: [
          { id: "santa",     en: "Santa", ja: "サンタさん", emoji: "🎅", art: "" },
          { id: "reindeer",  en: "reindeer", ja: "トナカイ", emoji: "🦌", art: "a" },
          { id: "tree",      en: "tree", ja: "クリスマスツリー", emoji: "🎄", art: "a" },
          { id: "present",   en: "present", ja: "プレゼント", emoji: "🎁", art: "a" },
          { id: "snowman",   en: "snowman", ja: "ゆきだるま", emoji: "⛄", art: "a" },
          { id: "bell",      en: "bell", ja: "すず", emoji: "🔔", art: "a" },
          { id: "star",      en: "star", ja: "ほし", emoji: "⭐", art: "a" },
          { id: "cake",      en: "cake", ja: "ケーキ", emoji: "🎂", art: "a" },
          { id: "snow",      en: "snow", ja: "ゆき", emoji: "❄️", art: "" },
          { id: "sleigh",    en: "sleigh", ja: "そり", emoji: "🛷", art: "a", rare: true },
          { id: "angel",     en: "angel", ja: "てんし", emoji: "👼", art: "an", rare: true },
          { id: "elf",       en: "elf", ja: "ようせい", emoji: "🧝", art: "an", rare: true }
        ]
      },
      2: {
        title: "ごちそう＆ふゆずかん",
        cards: [
          { id: "candle",    en: "candle", ja: "ろうそく", emoji: "🕯️", art: "a" },
          { id: "cookie",    en: "cookie", ja: "クッキー", emoji: "🍪", art: "a" },
          { id: "chicken",   en: "chicken", ja: "チキン", emoji: "🍗", art: "" },
          { id: "stocking",  en: "stocking", ja: "くつした", emoji: "🧦", art: "a" },
          { id: "gloves",    en: "gloves", ja: "てぶくろ", emoji: "🧤", art: "" },
          { id: "scarf",     en: "scarf", ja: "マフラー", emoji: "🧣", art: "a" },
          { id: "card",     en: "card",       ja: "グリーティングカード", emoji: "💌", art: "a" },
          { id: "house",     en: "house", ja: "いえ", emoji: "🏠", art: "a" },
          { id: "milk",      en: "milk", ja: "ミルク", emoji: "🥛", art: "" },
          { id: "ribbon",   en: "ribbon",     ja: "リボン",           emoji: "🎀", art: "a", rare: true },
          { id: "toy",      en: "toy",        ja: "おもちゃ",         emoji: "🧸", art: "a", rare: true },
          { id: "heart",     en: "heart", ja: "ハート", emoji: "❤️", art: "a", rare: true }
        ]
      }
    },
    find: function(id){
      for(var k in D.sets){
        var cs = D.sets[k].cards;
        for(var i = 0; i < cs.length; i++){ if(cs[i].id === id) return cs[i]; }
      }
      return null;
    },
    noun: function(c){ return (c.art ? c.art + " " : "") + c.en; },
    ask: function(c){ return "Do you have " + D.noun(c) + "?"; },
    have: function(c){ return "I have " + D.noun(c) + "."; }
  };
  D.sets[3] = { title: "クリスマスずかん（24まい）", cards: D.sets[1].cards.concat(D.sets[2].cards) };
  if(typeof module !== "undefined" && module.exports){ module.exports = D; }
  else { root.XMC = D; }
})(typeof window !== "undefined" ? window : this);
