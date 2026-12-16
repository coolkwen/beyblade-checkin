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
  function publicPlayer(p, s) {
    const numbers = [];
    (s.slots || []).forEach((v, i) => { if (v && v.playerId === p.id) numbers.push(i + 1); });
    return {name: p.name, kind: p.kind, lives: p.lives, arrived: p.arrived, paid: p.paid, numbers};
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
      s.capacity = capacity; s.feePerLife = fee; s.maxLives = maxLives; s.tables = tables;
      s.slots = [];
      return {state: s};
    }
    if (action === "importRoster") {
      if (!Array.isArray(data.players) || !data.players.length) throw new Error("名單是空的");
      s.players = data.players;
      s.slots = [];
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
      s.slots = [];
      return {state: s};
    }
    if (action === "lottery") {
      const reserved = s.players.filter(p => p.kind !== "候補" && p.arrived).reduce((a, p) => a + p.lives, 0);
      let seats = s.capacity - reserved;
      const promoted = [];
      for (const p of shuffle(s.players.filter(p => p.kind === "候補" && p.arrived))) {
        if (p.lives <= seats) { p.kind = "遞補"; seats -= p.lives; promoted.push(p.name); }
      }
      s.slots = [];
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
      s.slots = out;
      return {state: s};
    }
    if (action === "swap") {
      const a = Number(data.a) - 1, b = Number(data.b) - 1;
      if (!s.slots.length || a < 0 || b < 0 || a >= s.capacity || b >= s.capacity) throw new Error("請先抽號並輸入有效號碼");
      [s.slots[a], s.slots[b]] = [s.slots[b], s.slots[a]];
      return {state: s};
    }
    if (action === "resetDay") {
      s.players.forEach(p => { p.arrived = false; p.paid = false; p.checkedAt = ""; if (p.kind === "遞補") p.kind = "候補"; });
      s.slots = [];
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
