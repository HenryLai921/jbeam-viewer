  // ---------- 寬容的 jbeam 解析器：忽略逗號與註解，靠括號判斷結構 ----------
  function tokenize(text) {
    const toks = []; const n = text.length; let i = 0, line = 1;
    const stop = ' \t\r\n,{}[]:"';
    while (i < n) {
      const c = text[i];
      if (c === '\n') { line++; i++; continue; }
      if (c === ' ' || c === '\t' || c === '\r' || c === ',') { i++; continue; }
      if (c === '/' && text[i + 1] === '/') { while (i < n && text[i] !== '\n') i++; continue; }
      if (c === '/' && text[i + 1] === '*') {
        const e = text.indexOf('*/', i + 2); const end = e < 0 ? n : e + 2;
        for (let k = i; k < end; k++) if (text[k] === '\n') line++;
        i = end; continue;
      }
      if (c === '"') {
        const start = line; let j = i + 1, s = '';
        while (j < n && text[j] !== '"') {
          if (text[j] === '\\') { s += text[j + 1]; j += 2; continue; }
          if (text[j] === '\n') line++;
          s += text[j]; j++;
        }
        toks.push({ k: 's', v: s, l: start }); i = j + 1; continue;
      }
      if ('{}[]:'.includes(c)) { toks.push({ k: c, l: line }); i++; continue; }
      let j = i;
      while (j < n && !stop.includes(text[j]) && !(text[j] === '/' && (text[j + 1] === '/' || text[j + 1] === '*'))) j++;
      if (j === i) { i++; continue; }
      toks.push({ k: 'w', v: text.slice(i, j), l: line }); i = j;
    }
    return toks;
  }

  function hide(o, k, v) { Object.defineProperty(o, k, { value: v, enumerable: false }); }

  function parseJbeam(text) {
    const t = tokenize(text); let i = 0;
    function value() {
      const tok = t[i++]; if (!tok) return null;
      if (tok.k === '{') return obj(tok.l);
      if (tok.k === '[') return arr(tok.l);
      if (tok.k === 's') return tok.v;
      if (tok.k === 'w') {
        if (tok.v === 'true') return true;
        if (tok.v === 'false') return false;
        if (tok.v === 'null') return null;
        const f = Number(tok.v); return Number.isNaN(f) ? tok.v : f;
      }
      return null;
    }
    function obj(startLine) {
      const out = {}; const lines = {};
      hide(out, '__line', startLine); hide(out, '__lines', lines);
      while (i < t.length) {
        const tok = t[i];
        if (tok.k === '}') { i++; hide(out, '__end', tok.l); break; }
        i++;
        if (tok.k !== 's' && tok.k !== 'w') continue;
        if (t[i] && t[i].k === ':') i++;
        lines[tok.v] = tok.l;
        out[tok.v] = value();
      }
      return out;
    }
    function arr(startLine) {
      const out = []; hide(out, '__line', startLine);
      while (i < t.length) {
        const k = t[i].k;
        if (k === ']') { hide(out, '__end', t[i].l); i++; break; }
        if (k === '}' || k === ':') { i++; continue; }
        out.push(value());
      }
      return out;
    }
    while (i < t.length && t[i].k !== '{') i++;
    if (i >= t.length) return {};
    const first = t[i++];
    return obj(first.l);
  }

  // ---------- 資料 ----------
  const state = {
    files: new Map(),   // 路徑 -> 文字行陣列
    parts: new Map(),   // 零件名 -> { data, file, line, end }
    dupes: new Map(),   // 零件名 -> 其他定義位置
    pcs: new Map(),     // 檔名 -> { parts, vars, model }
    selected: null,
    findNode: null,     // 「查節點」要在 3D 標出的節點名稱（跟著輸入框，換配置或換車後仍有效）
    hlLine: null,
    installed: new Set(),
    isDemo: true,
    extraTexts: new Map(),  // 額外資料夾的 jbeam：路徑 -> 文字（換車時保留、存進記憶）
    extraDae: new Set(),    // 額外資料夾裡的 .dae 路徑
    daeFiles: new Map(),  // .dae 路徑 -> File（不預先讀取）
  };

  function addFile(path, text) {
    state.files.set(path, text.split(/\r?\n/));
    let data;
    try { data = parseJbeam(text); } catch (e) { console.warn('解析失敗', path, e); return; }
    if (path.toLowerCase().endsWith('.pc')) {
      const name = path.split('/').pop();
      state.pcs.set(name, { parts: data.parts || {}, vars: data.vars || {}, model: data.model || '' });
      return;
    }
    for (const [name, part] of Object.entries(data)) {
      if (!part || typeof part !== 'object' || Array.isArray(part)) continue;
      const rec = { data: part, file: path, line: data.__lines[name], end: part.__end || data.__lines[name] };
      if (state.parts.has(name)) {
        if (!state.dupes.has(name)) state.dupes.set(name, []);
        state.dupes.get(name).push(rec);
      } else state.parts.set(name, rec);
    }
  }

  function slotTypes(part) {
    const st = part.slotType;
    return Array.isArray(st) ? st : (st ? [st] : []);
  }

  // 回傳 [{ slot, def, desc, allow }]，同時支援 slots2 與舊版 slots
  function getSlots(part) {
    const out = [];
    if (Array.isArray(part.slots2)) {
      for (const r of part.slots2.slice(1)) {
        if (Array.isArray(r) && r.length >= 4 && typeof r[0] === 'string')
          out.push({
            slot: r[0], def: r[3] || '', desc: typeof r[4] === 'string' ? r[4] : '', allow: Array.isArray(r[1]) ? r[1] : null,
            opt: r.slice(5).find(x => x && typeof x === 'object' && !Array.isArray(x)) || null
          });  // 插槽選項，例如 nodeOffset
      }
    } else if (Array.isArray(part.slots)) {
      for (const r of part.slots.slice(1)) {
        if (Array.isArray(r) && r.length >= 2 && typeof r[0] === 'string')
          out.push({
            slot: r[0], def: r[1] || '', desc: typeof r[2] === 'string' ? r[2] : '', allow: [r[0]],
            opt: r.slice(3).find(x => x && typeof x === 'object' && !Array.isArray(x)) || null
          });  // 舊格式的插槽選項在第 4 欄
      }
    }
    return out;
  }

  function currentPc() {
    const v = document.getElementById('pcSelect').value;
    return v ? state.pcs.get(v) : null;
  }

  function findRoot(pc) {
    const mains = [...state.parts.entries()].filter(([, p]) => slotTypes(p.data).includes('main')).map(([n]) => n);
    if (pc && pc.model && mains.includes(pc.model)) return pc.model;
    return mains[0] || null;
  }

  // ---------- jbeam 公式計算 ----------
  // 支援 "$=" 開頭的公式：數字、$變數、nil/true/false、+ - * / % ^、== ~= != < <= > >=、and/or/not、
  // 以及 case(條件1, 值1, 條件2, 值2, ..., 預設值)、min、max、abs、floor、ceil、sqrt、sin、cos 等
  function currentVars() {
    const vars = {};
    // 先用所有零件宣告的預設值，再用目前 .pc 覆寫
    const take = rec => { (rec.data.variables || []).forEach(v => { if (Array.isArray(v) && typeof v[0] === 'string' && v[0].startsWith('$') && !(v[0] in vars)) vars[v[0]] = v[4]; }); };
    for (const n of state.installed) { const rec = state.parts.get(n); if (rec) take(rec); }
    state.parts.forEach(take);
    const pc = currentPc();
    if (pc && pc.vars) Object.assign(vars, pc.vars);
    return vars;
  }

  function evalExpr(src, vars) {
    const toks = src.match(/\$?[A-Za-z_][\w]*|\d*\.?\d+(?:[eE][-+]?\d+)?|==|~=|!=|<=|>=|[-+*/%^()<>,]/g) || [];
    let i = 0;
    const peek = () => toks[i], next = () => toks[i++];
    const F = { min: Math.min, max: Math.max, abs: Math.abs, floor: Math.floor, ceil: Math.ceil, sqrt: Math.sqrt, sin: Math.sin, cos: Math.cos, tan: Math.tan, rad: x => x * Math.PI / 180, deg: x => x * 180 / Math.PI };
    function primary() {
      const t = next();
      if (t === '(') { const v = or(); next(); return v; }
      if (t === '-') return -unary();
      if (t === 'nil') return null;
      if (t === 'true') return true;
      if (t === 'false') return false;
      if (t === 'not') return !truthy(unary());
      if (t && t[0] === '$') return t in vars ? vars[t] : null;
      if (t && /^[\d.]/.test(t)) return Number(t);
      if (t && peek() === '(') {
        next(); const args = [];
        while (peek() && peek() !== ')') { args.push(or()); if (peek() === ',') next(); }
        next();
        if (t === 'case') {
          for (let k = 0; k + 1 < args.length; k += 2) if (truthy(args[k])) return args[k + 1];
          return args.length % 2 ? args[args.length - 1] : null;
        }
        return F[t] ? F[t](...args) : null;
      }
      return null;
    }
    const truthy = v => v !== null && v !== false && v !== undefined;
    function unary() { return primary(); }
    function pow() { let v = unary(); while (peek() === '^') { next(); v = Math.pow(v, unary()); } return v; }
    function mul() { let v = pow(); while (['*', '/', '%'].includes(peek())) { const o = next(), w = pow(); v = o === '*' ? v * w : o === '/' ? v / w : v % w; } return v; }
    function add() { let v = mul(); while (['+', '-'].includes(peek())) { const o = next(), w = mul(); v = o === '+' ? v + w : v - w; } return v; }
    function cmp() {
      let v = add();
      while (['==', '~=', '!=', '<', '<=', '>', '>='].includes(peek())) {
        const o = next(), w = add();
        v = o === '==' ? v === w : (o === '~=' || o === '!=') ? v !== w : o === '<' ? v < w : o === '<=' ? v <= w : o === '>' ? v > w : v >= w;
      }
      return v;
    }
    function and() { let v = cmp(); while (peek() === 'and') { next(); const w = cmp(); v = truthy(v) ? w : v; } return v; }
    function or() { let v = and(); while (peek() === 'or') { next(); const w = and(); v = truthy(v) ? v : w; } return v; }
    try { return or(); } catch (e) { return null; }
  }

  // 把 jbeam 的值轉成數字：數字直接用，"$=..." 算公式，"$變數" 查變數；算不出來回傳 null
  function numVal(v, vars) {
    if (typeof v === 'number') return v;
    if (typeof v !== 'string') return null;
    let r = null;
    if (v.startsWith('$=')) r = evalExpr(v.slice(2), vars);
    else if (v.startsWith('$')) r = v in vars ? vars[v] : null;
    return typeof r === 'number' && isFinite(r) ? r : null;
  }
