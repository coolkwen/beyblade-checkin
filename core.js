window.BB = (() => {
  const cfg = window.BB_CONFIG;
  const demo = !cfg.backendUrl;
  const KEY = "bb-checkin-demo-v1";

  function demoState() {
    return {
      eventName: cfg.eventName,
      capacity: cfg.capacity,
      feePerLife: cfg.feePerLife,
      tables: cfg.tables,
      maxLives: cfg.maxLives || 2,
      players: Array.from({length: 64}, (_, i) => ({
        id: "p" + (i + 1),
        name: "選手" + (i + 1),
        pin: String(i + 1).padStart(4, "0"),
        lives: i < 4 ? 2 : 1,
        kind: i < 60 ? "正式" : "候補",
        arrived: false,
        paid: false,
        checkedAt: ""
      })),
      slots: []
    };
  }
  function loadDemo() {
    try { return JSON.parse(localStorage.getItem(KEY)) || demoState(); }
    catch { return demoState(); }
  }
  function saveDemo(s) { localStorage.setItem(KEY, JSON.stringify(s)); }
  function shuffle(a) {
    a = [...a];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function roundLabel(capacity, bracketSize, round) {
    const remaining = Math.min(capacity, bracketSize / Math.pow(2, round - 1));
    if (remaining === 2) return "決賽";
    if (remaining === 4) return "四強";
    return remaining + "強";
  }
  function buildMatches(s) {
    const matches = [];
    let bracketSize = 2;
    while (bracketSize < s.capacity) bracketSize *= 2;
    const rounds = Math.round(Math.log2(bracketSize));
    // 把選手平均放進對戰表：人數不是 2 的次方時（例如 12 人），
    // 輪空平均分散，第一輪打完直接進 8 強，不會出現 6 強這種怪輪次
    const entries = [];
    s.slots.forEach((v, i) => { if (v) entries.push({playerId: v.playerId, label: v.label, slot: i + 1, isReferee: !!((s.players.find(x => x.id === v.playerId) || {}).isReferee)}); });
    const pairs = bracketSize / 2;
    const placed = Array(bracketSize).fill(null);
    if (entries.length <= pairs) {
      entries.forEach((e, k) => { placed[Math.floor(k * pairs / entries.length) * 2] = e; });
    } else {
      const extra = entries.length - pairs;
      const fullPairs = new Set();
      for (let k = 0; k < extra; k++) fullPairs.add(Math.floor((k + 0.5) * pairs / extra));
      let idx = 0;
      for (let i = 0; i < pairs; i++) placed[i * 2] = entries[idx++];
      for (let i = 0; i < pairs; i++) if (fullPairs.has(i)) placed[i * 2 + 1] = entries[idx++];
    }
    for (let r = 1; r <= rounds; r++) {
      const count = bracketSize / Math.pow(2, r);
      for (let i = 0; i < count; i++) {
        let a = null, b = null;
        if (r === 1) { a = placed[i * 2]; b = placed[i * 2 + 1]; }
        matches.push({id: "r" + r + "m" + i, round: r, index: i, label: roundLabel(s.capacity, bracketSize, r), a, b, winner: null, empty: false});
      }
    }
    s.matches = matches;
    resolveAutoMatches(s);
    s.matches.forEach(m => { if (!m.winner && m.a && m.b && (m.a.isReferee || m.b.isReferee)) m.delayed = true; });
  }
  // 輪空自動晉級：對手那一邊確定沒人（整區都是輪空）時，一路自動晉級到真的要打的那一場。
  // 人數不到席位一半時也適用，不然選手會卡在「等待晉級」沒有按鈕可按。
  function resolveAutoMatches(s) {
    const matches = s.matches || [];
    let changed = true;
    while (changed) {
      changed = false;
      for (const m of matches) {
        if (m.winner || m.empty) continue;
        let aDead = false, bDead = false;
        if (m.round === 1) { aDead = !m.a; bDead = !m.b; }
        else {
          const fa = matches.find(x => x.round === m.round - 1 && x.index === m.index * 2);
          const fb = matches.find(x => x.round === m.round - 1 && x.index === m.index * 2 + 1);
          aDead = !fa || !!fa.empty;
          bDead = !fb || !!fb.empty;
        }
        if (aDead && bDead) { m.empty = true; changed = true; }
        else if (m.a && bDead) { setWinnerInState(s, m.id, "a", true); changed = true; }
        else if (m.b && aDead) { setWinnerInState(s, m.id, "b", true); changed = true; }
      }
    }
  }
  function setWinnerInState(s, matchId, side, auto) {
    const m = (s.matches || []).find(x => x.id === matchId);
    if (!m) throw new Error("找不到比賽");
    const w = side === "a" ? m.a : m.b;
    if (!w) throw new Error("這一邊還沒有選手");
    m.winner = w;
    m.auto = !!auto;
    const next = (s.matches || []).find(x => x.round === m.round + 1 && x.index === Math.floor(m.index / 2));
    if (next) {
      if (m.index % 2 === 0) next.a = w; else next.b = w;
    }
  }

  function rebalance(s) {
    let formalLives = 0;
    for (const p of s.players) {
      if (formalLives + p.lives <= s.capacity) { if (p.kind === "候補") p.kind = "正式"; formalLives += p.lives; }
      else if (p.kind !== "候補") { p.kind = "候補"; p.paid = false; }
    }
  }
  function positionOf(s, player) {
    const list = s.players.filter(x => (x.kind === "候補") === (player.kind === "候補"));
    return list.findIndex(x => x.id === player.id) + 1;
  }
  function publicPlayer(p, s) {
    const numbers = [];
    (s.slots || []).forEach((v, i) => { if (v && v.playerId === p.id) numbers.push(i + 1); });
    const nextMatches = (s.matches || []).filter(m => !m.winner && ((m.a && m.a.playerId === p.id) || (m.b && m.b.playerId === p.id)))
        .map(m => ({roundLabel: m.label, delayed: !!m.delayed, opponent: (m.a && m.a.playerId === p.id ? (m.b ? m.b.label : "等待對手") : (m.a ? m.a.label : "等待對手"))}));
      const champion = (s.matches || []).some(m => m.label === "決賽" && m.winner && m.winner.playerId === p.id);
      return {name: p.name, kind: p.kind, lives: p.lives, arrived: p.arrived, paid: p.paid, numbers, nextMatches, champion};
  }
  function applyLocal(s, action, data) {
    if (action === "checkin") {
      const p = s.players.find(x => x.name === String(data.name || "").trim() && x.pin === String(data.pin || "").trim());
      if (!p) throw new Error("資料不符，請確認暱稱和身分證末四碼");
      const already = p.arrived;
      p.arrived = true;
      p.checkedAt = p.checkedAt || new Date().toISOString();
      return {player: publicPlayer(p, s), already};
    }
    if (action === "publicRoster") {
      const formal = s.players.filter(x => x.kind !== "候補").map(x => x.name);
      const waitlist = s.players.filter(x => x.kind === "候補").map(x => x.name);
      return {eventName: s.eventName, capacity: s.capacity, feePerLife: s.feePerLife, formal, waitlist,
        formalLives: s.players.filter(x => x.kind !== "候補").reduce((a,x)=>a+x.lives,0),
        registrationOpen: s.registrationOpen !== false, feePerLife: s.feePerLife, maxLives: s.maxLives, prizeText: s.prizeText || "", groupLink: s.groupLink || ""};
    }
    if (action === "register") {
      if (s.registrationOpen === false) throw new Error("報名已截止");
      const name = String(data.name || "").trim();
      const pin = String(data.pin || "").trim();
      if (!name) throw new Error("請輸入暱稱");
      if (!/^\d{4}$/.test(pin)) throw new Error("身分證末四碼要填四位數字");
      const phone = String(data.phone || "").trim();
      const groupName = String(data.groupName || "").trim();
      if (!/^09\d{8}$/.test(phone.replace(/[\s-]/g, ""))) throw new Error("請填正確的手機號碼（09開頭10碼）");
      if (!groupName) throw new Error("請填群組暱稱");
      const exist = s.players.find(x => x.name === name && x.pin === pin);
      if (exist) return {player: publicPlayer(exist, s), already: true, position: positionOf(s, exist)};
      const formalLives = s.players.filter(x => x.kind !== "候補").reduce((a, x) => a + x.lives, 0);
      const kind = formalLives < s.capacity ? "正式" : "候補";
      const player = {id: "p" + Date.now() + "_" + Math.floor(Math.random()*1e6), name, pin, phone, groupName, lives: 1, kind, arrived: false, paid: false, checkedAt: ""};
      s.players.push(player);
      return {player: publicPlayer(player, s), already: false, position: positionOf(s, player)};
    }
    if (action === "publicBracket") {
      const matches = (s.matches || []).map(m => ({round:m.round,index:m.index,label:m.label,a:m.a?m.a.label:null,b:m.b?m.b.label:null,winner:m.winner?m.winner.label:null,auto:!!m.auto,delayed:!!m.delayed,empty:!!m.empty}));
      const cur = matches.find(m => !m.winner && m.a && m.b);
      return {eventName:s.eventName, capacity:s.capacity, matches, currentLabel: cur ? cur.label : null};
    }
    if (action === "adminState") return {state: s};
    if (action === "saveSettings") {
      const capacity = Number(data.capacity), fee = Number(data.feePerLife);
      const maxLives = Number(data.maxLives), tables = Number(data.tables);
      if (!String(data.eventName || "").trim()) throw new Error("比賽名稱不能空白");
      if (!Number.isInteger(capacity) || capacity < 2 || capacity % 2) throw new Error("總席位必須是偶數");
      if (!(fee >= 0)) throw new Error("每條命金額不正確");
      if (!Number.isInteger(maxLives) || maxLives < 1) throw new Error("一人最多命數不正確");
      if (!Number.isInteger(tables) || tables < 1) throw new Error("桌數不正確");
      if (s.players.some(p => p.lives > maxLives)) throw new Error("目前名單有人超過新的最多命數，請先改名單");
      s.eventName = String(data.eventName).trim();
      s.capacity = capacity; s.feePerLife = fee; s.maxLives = maxLives; s.tables = tables; s.registrationOpen = data.registrationOpen !== false; s.prizeText = String(data.prizeText || ""); s.groupLink = String(data.groupLink || "").trim(); s.notifyEmail = String(data.notifyEmail || "").trim();
      rebalance(s);
      s.slots = []; s.matches = [];
      return {state: s};
    }
    if (action === "importRoster") {
      if (!Array.isArray(data.players) || !data.players.length) throw new Error("名單是空的");
      s.players = data.players;
      s.slots = []; s.matches = [];
      return {state: s};
    }
    if (action === "addPlayer") {
      const name = String(data.name || "").trim();
      const pin = String(data.pin || "").trim();
      const lives = Number(data.lives || 1);
      if (!name) throw new Error("請輸入暱稱");
      if (!/^\d{4}$/.test(pin)) throw new Error("身分證末四碼要是四位數字");
      if (!Number.isInteger(lives) || lives < 1 || lives > s.maxLives) throw new Error("命數不正確");
      if (s.players.some(x => x.name === name && x.pin === pin)) throw new Error("這位選手已經在名單裡了");
      s.players.push({id:"p"+Date.now(),name,pin,lives,kind:"正式",arrived:true,paid:false}); rebalance(s);
      s.slots = []; s.matches = [];
      return {state: s};
    }
    if (action === "deletePlayer") {
      const idx = s.players.findIndex(x => x.id === data.id);
      if (idx < 0) throw new Error("找不到選手");
      s.players.splice(idx, 1);
      rebalance(s);
      s.slots = []; s.matches = [];
      return {state: s};
    }
    if (action === "addLife") {
      const p = s.players.find(x => x.id === data.id);
      if (!p) throw new Error("找不到選手");
      if (p.lives >= s.maxLives) throw new Error(p.name + " 已經是最多命了");
      const formalLives = s.players.filter(x => x.kind !== "候補").reduce((a,x)=>a+x.lives,0);
      if (p.kind !== "候補" && formalLives >= s.capacity) throw new Error("名額已滿（" + s.capacity + " 席），不能再加命");
      p.lives += 1; p.paid = false; s.slots = []; s.matches = []; s.matches = [];
      return {state: s};
    }
    if (action === "setReferee") {
      const p = s.players.find(x => x.id === data.id);
      if (!p) throw new Error("找不到選手");
      p.isReferee = !!data.value;
      (s.matches || []).forEach(m => {
        ["a","b","winner"].forEach(k => { if (m[k] && m[k].playerId === p.id) m[k].isReferee = p.isReferee; });
        if (!m.winner && m.a && m.b && (m.a.isReferee || m.b.isReferee)) m.delayed = true;
      });
      return {state: s};
    }
    if (action === "setPaid" || action === "setArrived") {
      const p = s.players.find(x => x.id === data.id);
      if (!p) throw new Error("找不到選手");
      if (action === "setPaid") {
        if (p.kind === "候補") throw new Error("候補遞補前不能確認收費");
        p.paid = !!data.value;
      } else {
        p.arrived = !!data.value;
        if (!p.arrived) p.paid = false;
      }
      s.slots = []; s.matches = [];
      return {state: s};
    }
    if (action === "lottery") {
      const reserved = s.players.filter(p => p.kind !== "候補" && p.arrived).reduce((a, p) => a + p.lives, 0);
      let seats = s.capacity - reserved;
      const promoted = [];
      for (const p of shuffle(s.players.filter(p => p.kind === "候補" && p.arrived))) {
        if (p.lives <= seats) { p.kind = "遞補"; seats -= p.lives; promoted.push(p.name); }
      }
      s.slots = []; s.matches = [];
      return {state: s, promoted, seatsLeft: seats};
    }
    if (action === "draw") {
      const entries = s.players.flatMap(p =>
        p.arrived && p.paid && p.kind !== "候補"
          ? Array.from({length: p.lives}, (_, i) => ({playerId: p.id, label: p.name + "／命" + (i + 1)}))
          : []);
      if (!entries.length) throw new Error("尚無已報到且已繳費的選手");
      if (entries.length > s.capacity) throw new Error("已繳費命數超過 " + s.capacity + " 席");
      const shuffled = shuffle(entries);
      const out = Array(s.capacity).fill(null);
      const byes = s.capacity - shuffled.length;
      const pairs = s.capacity / 2;
      if (byes <= pairs) {
        const emptyPairs = new Set(shuffle(Array.from({length: pairs}, (_, i) => i)).slice(0, byes));
        for (let i = 0; i < s.capacity; i++) {
          const pair = Math.floor(i / 2);
          const isByeSlot = emptyPairs.has(pair) && i % 2 === pair % 2;
          if (!isByeSlot) out[i] = shuffled.pop() || null;
        }
        // 若因輪空配置留下未填位置，依序補齊，確保每位選手都有號碼
        for (let i = 0; i < s.capacity && shuffled.length; i++) if (!out[i]) out[i] = shuffled.pop();
      } else {
        const chosenPairs = shuffle(Array.from({length: pairs}, (_, i) => i)).slice(0, shuffled.length);
        chosenPairs.forEach((pair, idx) => { out[pair * 2 + (idx % 2)] = shuffled[idx]; });
      }

      // 同一位選手的兩條命盡量錯開：反覆交換，拉開相同選手號碼的距離
      const spreadScore = arr => {
        const pos = {};
        arr.forEach((v, i) => { if (v) (pos[v.playerId] = pos[v.playerId] || []).push(i); });
        let score = 0;
        Object.values(pos).forEach(list => {
          for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
            const d = Math.abs(list[i] - list[j]);
            score += Math.max(0, s.capacity / 2 - d) * 10;
            if (Math.floor(list[i] / 2) === Math.floor(list[j] / 2)) score += 10000;
          }
        });
        return score;
      };
      let best = spreadScore(out);
      for (let iter = 0; iter < 3000 && best > 0; iter++) {
        const filled = out.map((v, i) => v ? i : -1).filter(i => i >= 0);
        const a = filled[Math.floor(Math.random() * filled.length)];
        const b = filled[Math.floor(Math.random() * filled.length)];
        if (a === b || out[a].playerId === out[b].playerId) continue;
        [out[a], out[b]] = [out[b], out[a]];
        const sc = spreadScore(out);
        if (sc < best) best = sc; else [out[a], out[b]] = [out[b], out[a]];
      }
      s.slots = out;
      buildMatches(s);
      return {state: s};
    }
    if (action === "swap") {
      const a = Number(data.a) - 1, b = Number(data.b) - 1;
      if (!s.slots.length || a < 0 || b < 0 || a >= s.capacity || b >= s.capacity) throw new Error("請先抽號並輸入有效號碼");
      [s.slots[a], s.slots[b]] = [s.slots[b], s.slots[a]];
      buildMatches(s);
      return {state: s};
    }
    if (action === "setDelayed") {
      const m = (s.matches || []).find(x => x.id === data.matchId);
      if (!m) throw new Error("找不到比賽");
      m.delayed = !!data.value;
      return {state: s};
    }
    if (action === "setWinner") {
      setWinnerInState(s, data.matchId, data.side, false);
      resolveAutoMatches(s);
      return {state: s};
    }
    if (action === "resetDay") {
      s.players.forEach(p => { p.arrived = false; p.paid = false; p.checkedAt = ""; if (p.kind === "遞補") p.kind = "候補"; });
      s.slots = []; s.matches = [];
      return {state: s};
    }
    throw new Error("未知操作：" + action);
  }

  async function call(action, data = {}, adminToken = "") {
    if (demo) {
      const s = loadDemo();
      const result = applyLocal(s, action, data);
      saveDemo(s);
      return result;
    }
    const res = await fetch(cfg.backendUrl, {
      method: "POST",
      headers: {"Content-Type": "text/plain;charset=utf-8"},
      body: JSON.stringify({action, data, adminToken})
    });
    const json = await res.json();
    if (!json.ok) throw new Error(json.error || "後台回應錯誤");
    return json.result;
  }
  return {cfg, demo, call};
})();
