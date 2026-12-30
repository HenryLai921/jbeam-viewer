  // ---------- 畫樹 ----------
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

  function partButton(name) {
    const b = el('button', 'part', name);
    b.type = 'button'; b.dataset.part = name;
    if (state.selected === name) b.classList.add('sel');
    return b;
  }

  // 整列都能點來選零件（零件名按鈕留著給鍵盤操作，它的點擊會傳到這裡）
  function pickRow(row, name) {
    row.classList.add('pick');
    row.addEventListener('click', e => { if (!e.target.closest('.tog')) selectPart(name, null); });
  }
  function mark(cls, text, label) {
    const m = el('span', 'mark ' + cls, text);
    m.setAttribute('role', 'img'); m.setAttribute('aria-label', label);
    return m;
  }

  // 「全部展開／收合」按鈕：treeOpen 是使用者選的狀態，預設全開
  let treeOpen = true;
  // 根節點（li）永遠展開，它沒有可點的箭頭，收起來就打不開了；所以只處理 li li
  function showTree(open) {
    document.querySelectorAll('#tree li li').forEach(li => {
      if (!li.querySelector(':scope > ul')) return;
      li.classList.toggle('collapsed', !open);
      li.querySelector('.tog').textContent = open ? '▾' : '▸';
    });
    const btn = document.getElementById('toggleAll');
    btn.textContent = open ? '全部收合' : '全部展開';
    btn.dataset.open = open ? '1' : '';
  }

  function renderTree() {
    const tree = document.getElementById('tree');
    tree.textContent = '';
    state.installed = new Set();
    const pc = currentPc();
    const root = findRoot(pc);
    const status = document.getElementById('status');
    if (!root) {
      tree.append(el('div', 'empty-state', state.parts.size ? '找不到 slotType 為 "main" 的零件。請確認選的是車輛資料夾（裡面有主檔，例如 bolide.jbeam）。' : '還沒有載入任何 jbeam。'));
      status.textContent = `${state.parts.size} 個零件`;
      return;
    }
    const filter = document.getElementById('filterInput').value.trim().toLowerCase();
    const showEmpty = document.getElementById('showEmpty').checked;
    let count = 0, overrides = 0, missing = 0;
    // 插槽上的 nodeOffset 會往下累加到子零件（例如輪框零件靠它放到正確的輪距與軸距）
    state.offsets = new Map();
    state.slotOf = new Map();  // 零件名 -> 裝在哪些插槽（詳細面板用）
    const preVars = currentVars();
    const addOff = (a, o) => !o ? a : { x: a.x + (numVal(o.x, preVars) || 0), y: a.y + (numVal(o.y, preVars) || 0), z: a.z + (numVal(o.z, preVars) || 0) };

    function build(name, seen, off = { x: 0, y: 0, z: 0 }) {
      // 回傳 { li 內容節點陣列, hasMatch }
      const info = state.parts.get(name);
      count++; state.installed.add(name);
      if (!state.offsets.has(name)) state.offsets.set(name, off);
      const kids = [];
      let hasMatch = filter && name.toLowerCase().includes(filter);
      if (info && !seen.has(name)) {
        for (const s of getSlots(info.data)) {
          let chosen = s.def, src = 'default';
          if (pc && Object.prototype.hasOwnProperty.call(pc.parts, s.slot)) { chosen = pc.parts[s.slot]; src = 'pc'; }
          if (!chosen && !showEmpty) continue;
          const li = el('li');
          const r = el('div', 'row');
          const tog = el('button', 'tog', '▾'); tog.type = 'button';
          const changed = src === 'pc' && chosen !== s.def;
          const tip = [`插槽：${s.slot}`];
          r.append(tog);
          if (changed) {
            const t = `.pc 改選（預設 ${s.def || '空'}）`;
            r.append(mark('pc', '●', t)); tip.push(t); overrides++;
          }
          if (chosen && !state.parts.has(chosen)) {
            r.append(mark('miss', '!', '找不到這個零件')); tip.push('找不到：不在已載入的資料夾'); missing++;
          }
          r.append(el('span', 'desc', s.desc || s.slot));
          let sub = null, subMatch = filter && s.slot.toLowerCase().includes(filter);
          if (!chosen) {
            r.append(el('span', 'badge empty', '空'));
          } else {
            const child = state.parts.get(chosen);
            if (child) {
              tip.push(`位置：${child.file}:${child.line}`);
              if (s.allow && !slotTypes(child.data).some(t => s.allow.includes(t)))
                r.append(el('span', 'badge miss', 'slotType 不符'));
            }
            const pb = partButton(chosen);
            if (!child) pb.classList.add('miss'); else if (changed) pb.classList.add('pc');
            if (filter && chosen.toLowerCase().includes(filter)) pb.classList.add('match');
            r.append(pb); pickRow(r, chosen); tip.splice(1, 0, `零件：${chosen}`);
            if (!state.slotOf.has(chosen)) state.slotOf.set(chosen, []);
            state.slotOf.get(chosen).push(`${s.slot}${changed ? `（.pc 改選，預設 ${s.def || '空'}）` : ''}`);
            const b = build(chosen, new Set([...seen, name]), addOff(off, s.opt && s.opt.nodeOffset));
            sub = b.ul; subMatch = subMatch || b.hasMatch;
          }
          r.title = tip.join('\n');
          if (filter && !subMatch) continue;
          hasMatch = hasMatch || subMatch;
          li.append(r);
          if (sub && sub.children.length) {
            li.append(sub);
            tog.addEventListener('click', () => { li.classList.toggle('collapsed'); tog.textContent = li.classList.contains('collapsed') ? '▸' : '▾'; });
          } else tog.classList.add('leaf');
          kids.push(li);
        }
      }
      const ul = el('ul');
      kids.forEach(k => ul.append(k));
      return { ul, hasMatch };
    }

    const rootInfo = state.parts.get(root);
    const top = el('ul'); const li = el('li'); const r = el('div', 'row');
    const tog = el('button', 'tog leaf', '▾'); tog.type = 'button';
    const rootName = rootInfo.data.information && rootInfo.data.information.name;
    r.append(tog, el('span', 'desc', typeof rootName === 'string' ? rootName : '整台車'), partButton(root));
    pickRow(r, root); r.title = `零件：${root}\n位置：${rootInfo.file}:${rootInfo.line}`;
    li.append(r);
    const b = build(root, new Set());
    li.append(b.ul); top.append(li); tree.append(top);
    showTree(filter ? true : treeOpen);  // 篩選中一律展開，才看得到符合的零件
    if (filter && !b.hasMatch) tree.append(el('div', 'empty-state', `沒有零件或插槽名稱包含「${filter}」。`));
    status.textContent = `已讀 ${state.parts.size} 個零件 · 裝上 ${count} 個 · pc 改選 ${overrides} · 找不到 ${missing}`;
    build3D();
  }

  // ---------- 詳細面板 ----------
  function codeBlock(rec, hl) {
    const lines = state.files.get(rec.file) || [];
    const box = el('div', 'code');
    const from = rec.line, to = Math.max(rec.end, rec.line);
    for (let n = from; n <= to && n <= lines.length; n++) {
      const row = el('div', 'ln' + (n === hl ? ' hl' : ''));
      row.dataset.n = n;
      row.append(el('span', 'n', String(n)));
      const text = lines[n - 1];
      const span = el('span');
      const ci = text.indexOf('//');
      const codePart = ci >= 0 ? text.slice(0, ci) : text;
      // 把 $變數 標色
      codePart.split(/(\$=?[A-Za-z_][\w]*)/).forEach((seg, k) => span.append(k % 2 ? el('span', 'var', seg) : document.createTextNode(seg)));
      if (ci >= 0) span.append(el('span', 'cm', text.slice(ci)));
      row.append(span);
      box.append(row);
    }
    // 點原始碼裡的 $變數 直接查它
    box.addEventListener('click', e => {
      if (e.target.classList.contains('var')) { searchVar(e.target.textContent); return; }
      const row = e.target.closest('.ln');
      if (!row) return;
      const n = Number(row.dataset.n);
      if (n === from) { setFocus(null); return; }  // 點零件第一行 = 整個零件
      // 點註解行：往下選到「已包含資料列之後的下一個註解」或區塊結尾；點一般行：只選那一行
      const isComment = t => /^\s*\/\//.test(t);
      let to2 = n;
      if (isComment(lines[n - 1])) {
        let seenData = false;
        for (let k = n + 1; k <= to; k++) {
          const t = lines[k - 1];
          if (/^\s*[\]}]/.test(t) || (isComment(t) && seenData)) break;
          if (/^\s*\[/.test(t)) seenData = true;
          to2 = k;
        }
      }
      setFocus({ from: n, to: to2 });
    });
    return box;
  }

  function selectPart(name, hlLine) {
    state.selected = name;
    state.focus = null;  // 換零件時取消「只看某一段」
    recolor3D();
    document.querySelectorAll('.part.sel').forEach(p => p.classList.remove('sel'));
    document.querySelectorAll(`.part[data-part="${CSS.escape(name)}"]`).forEach(p => p.classList.add('sel'));
    const body = document.getElementById('sideBody');
    body.textContent = '';
    const rec = state.parts.get(name);
    document.getElementById('sideTitle').textContent = '零件詳細';
    if (!rec) {
      body.append(el('div', 'empty-state', `「${name}」不在已載入的資料夾裡。官方車的輪框、燈泡、煞車來令片等常放在遊戲的 vehicles/common，可用「加入額外資料夾」載入。`));
      return;
    }
    const d = el('div', 'detail');
    d.append(el('h3', null, name));
    const kv = el('dl', 'kv');
    const add = (k, v) => { kv.append(el('dt', null, k), el('dd', null, v)); };
    if (rec.data.information && typeof rec.data.information.name === 'string') add('顯示名稱', rec.data.information.name);
    add('slotType', slotTypes(rec.data).join(', ') || '（無）');
    const inSlots = state.slotOf && state.slotOf.get(name);
    if (inSlots) add('所在插槽', [...new Set(inSlots)].join('、'));
    add('位置', `${rec.file} 第 ${rec.line}–${rec.end} 行`);
    add('目前配置', state.installed.has(name) ? '有裝' : '沒裝');
    const nodes = Array.isArray(rec.data.nodes) ? rec.data.nodes.filter(r => Array.isArray(r) && typeof r[1] === 'number') : [];
    add('定義節點', nodes.length ? `${nodes.length} 顆：${nodes.map(r => r[0]).join(' ')}` : '0');
    if (state.dupes.has(name)) add('同名定義', state.dupes.get(name).map(x => `${x.file}:${x.line}`).join('、') + '（遊戲只會用其中一個）');
    d.append(kv);

    // 區塊按鈕：點一下只在 3D 高亮這個區塊（例如只看 torsionbars）
    const secWrap = el('div');
    secWrap.append(el('p', 'sec-title', '區塊（點一下只在 3D 高亮這段；也可以直接點原始碼的行或註解）'));
    const chips = el('div', 'chips'); chips.id = 'chips';
    const addChip = (label, range) => {
      const c = el('button', 'chip', label); c.type = 'button';
      c.dataset.range = range ? `${range.from}-${range.to}` : '';
      if (!range) c.classList.add('on');
      c.addEventListener('click', () => setFocus(range));
      chips.append(c);
    };
    addChip('整個零件', null);
    for (const [key, val] of Object.entries(rec.data)) {
      if (!val || typeof val !== 'object' || key === 'information') continue;
      const from = rec.data.__lines[key], to = val.__end || val.__line || from;
      let count;
      if (Array.isArray(val)) {
        const rows = val.filter(x => Array.isArray(x));
        const h = rows[0];
        const isHeader = h && h.every(x => typeof x === 'string') && h.some(x => x.endsWith(':') || ['id', 'mesh', 'name', 'type'].includes(x));
        count = rows.length - (isHeader ? 1 : 0);
      } else count = Object.keys(val).length;
      addChip(`${key} ${count}`, { from, to });
    }
    secWrap.append(chips); d.append(secWrap);

    const slots = getSlots(rec.data);
    if (slots.length) {
      const wrap = el('div');
      wrap.append(el('p', 'sec-title', '插槽（這個零件提供的插座）'));
      const tw = el('div', 'tblwrap'); const tb = el('table');
      tb.innerHTML = '<tr><th>插槽</th><th>可插的 slotType</th><th>預設</th><th>說明</th></tr>';
      slots.forEach(s => { const tr = el('tr');[s.slot, (s.allow || []).join(', '), s.def || '（空）', s.desc].forEach(v => tr.append(el('td', null, v))); tb.append(tr); });
      tw.append(tb); wrap.append(tw); d.append(wrap);
    }

    if (Array.isArray(rec.data.variables) && rec.data.variables.length > 1) {
      const pc = currentPc();
      const wrap = el('div');
      wrap.append(el('p', 'sec-title', '變數（調校選單滑桿；pc 欄是目前 .pc 覆寫的值）'));
      const tw = el('div', 'tblwrap'); const tb = el('table');
      tb.innerHTML = '<tr><th>名稱</th><th>預設</th><th>最小</th><th>最大</th><th>pc</th><th>標題</th></tr>';
      rec.data.variables.slice(1).forEach(v => {
        if (!Array.isArray(v)) return;
        const tr = el('tr');
        const nameTd = el('td'); const nameLink = el('span', 'varlink', String(v[0]));
        nameLink.title = '查這個變數在哪裡被使用'; nameLink.addEventListener('click', () => searchVar(String(v[0])));
        nameTd.append(nameLink); tr.append(nameTd);
        [v[4], v[5], v[6]].forEach(x => tr.append(el('td', null, x == null ? '' : String(x))));
        const pv = pc && pc.vars && Object.prototype.hasOwnProperty.call(pc.vars, v[0]) ? String(pc.vars[v[0]]) : '';
        tr.append(el('td', pv ? 'pcv' : null, pv || '—'));
        tr.append(el('td', null, v[7] || ''));
        tb.append(tr);
      });
      tw.append(tb); wrap.append(tw); d.append(wrap);
    }

    const src = el('div');
    src.append(el('p', 'sec-title', '原始碼'));
    const cb = codeBlock(rec, hlLine);
    src.append(cb); d.append(src);
    body.append(d);
    if (hlLine) {
      const target = cb.querySelector(`.ln[data-n="${hlLine}"]`);
      if (target) cb.scrollTop = target.offsetTop - cb.clientHeight / 3;
    }
    if (window.matchMedia('(max-width: 900px)').matches) document.getElementById('side').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  // ---------- 查節點 ----------
  function searchNode(id) {
    state.findNode = id;
    recolor3D();
    const shown = revealFound();
    const body = document.getElementById('sideBody');
    body.textContent = '';
    document.getElementById('sideTitle').textContent = `節點 ${id}`;
    const d = el('div', 'detail');
    const hits = [];
    const all = [...state.parts.entries()];
    state.dupes.forEach((list, name) => list.forEach(r => all.push([name, r])));
    for (const [name, rec] of all) {
      const nodes = rec.data.nodes;
      if (!Array.isArray(nodes)) continue;
      for (const r of nodes) if (Array.isArray(r) && r[0] === id && typeof r[1] === 'number') hits.push({ name, rec, row: r });
    }
    if (!hits.length) {
      d.append(el('div', 'empty-state', `找不到「${id}」的節點定義。它可能是由產生器（例如 pressureWheels）產生、寫在未載入的資料夾，或是名稱打錯。`));
    } else {
      if (V3) d.append(el('p', 'sub', shown ? '已在 3D 檢視中標出（清空「查節點」欄位可取消）。'
        : hits.some(h => state.installed.has(h.name)) ? '座標是無法計算的公式，所以 3D 檢視沒有畫出這顆節點。'
          : '定義它的零件不在目前配置裡，所以 3D 檢視沒有這顆節點。'));
      d.append(el('p', 'sec-title', `定義位置（${hits.length} 處；點一下跳到原始碼）`));
      const list = el('div', 'results');
      hits.sort((a, b) => state.installed.has(b.name) - state.installed.has(a.name));
      hits.forEach(h => {
        const b = el('button', 'res'); b.type = 'button';
        b.append(el('strong', null, h.name));
        b.append(el('span', state.installed.has(h.name) ? 'on' : 'off', state.installed.has(h.name) ? '目前配置有裝' : '目前配置沒裝'));
        b.append(el('span', null, `(${h.row.slice(1, 4).join(', ')})`));
        b.append(el('span', 'meta', `${h.rec.file}:${h.row.__line}`));
        b.addEventListener('click', () => selectPart(h.name, h.row.__line));
        list.append(b);
      });
      d.append(list);
    }
    body.append(d);
  }

  // ---------- 查變數 ----------
  // 依檔案建立「行號 → 所屬零件」的對照，讓使用處能跳到正確的零件
  function partAtLine(file, line) {
    let best = null;
    const check = (name, rec) => { if (rec.file === file && line >= rec.line && line <= rec.end && (!best || rec.line > best.rec.line)) best = { name, rec }; };
    state.parts.forEach((rec, name) => check(name, rec));
    state.dupes.forEach((list, name) => list.forEach(rec => check(name, rec)));
    return best;
  }

  function searchVar(raw) {
    const name = raw.replace(/^\$=?/, '').replace(/^\$/, '').trim();
    if (!name) return;
    const full = '$' + name;
    document.getElementById('varInput').value = full;
    const body = document.getElementById('sideBody');
    body.textContent = '';
    document.getElementById('sideTitle').textContent = `變數 ${full}`;
    const d = el('div', 'detail');

    // 1. 宣告（variables 區塊）
    const decls = [];
    const all = [...state.parts.entries()];
    state.dupes.forEach((list, n) => list.forEach(r => all.push([n, r])));
    for (const [pname, rec] of all) {
      const vars = rec.data.variables;
      if (!Array.isArray(vars)) continue;
      for (const r of vars) if (Array.isArray(r) && r[0] === full) decls.push({ pname, rec, row: r });
    }
    decls.sort((a, b) => state.installed.has(b.pname) - state.installed.has(a.pname));

    // 2. .pc 覆寫
    const pcHits = [...state.pcs.entries()].filter(([, pc]) => pc.vars && Object.prototype.hasOwnProperty.call(pc.vars, full));
    const pcNow = currentPc();
    const pcName = document.getElementById('pcSelect').value;

    // 3. 使用處（逐行搜尋，排除宣告那一行）
    const re = new RegExp('\\$' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![\\w])');
    const declLines = new Set(decls.map(x => x.rec.file + ':' + x.row.__line));
    const uses = [];
    state.files.forEach((lines, file) => {
      if (file.toLowerCase().endsWith('.pc')) return;
      lines.forEach((text, idx) => {
        if (!re.test(text) || declLines.has(file + ':' + (idx + 1))) return;
        const ci = text.indexOf('//');
        const m = text.search(re);
        uses.push({ file, line: idx + 1, text: text.trim(), comment: ci >= 0 && m > ci, owner: partAtLine(file, idx + 1) });
      });
    });
    uses.sort((a, b) => (b.owner && state.installed.has(b.owner.name)) - (a.owner && state.installed.has(a.owner.name)));

    // 摘要：目前配置下實際的值
    const sum = el('div', 'summary');
    const activeDecl = decls.find(x => state.installed.has(x.pname)) || decls[0];
    let nowVal = activeDecl ? activeDecl.row[4] : null, nowSrc = activeDecl ? `預設值（${activeDecl.pname}）` : '';
    if (pcNow && pcNow.vars && Object.prototype.hasOwnProperty.call(pcNow.vars, full)) { nowVal = pcNow.vars[full]; nowSrc = `${pcName} 覆寫`; }
    if (nowVal != null) { sum.append(el('span', null, '目前值')); sum.append(el('strong', null, String(nowVal))); sum.append(el('span', null, `來自 ${nowSrc}`)); }
    else sum.append(el('span', null, '沒有找到這個變數的宣告。它可能寫在未載入的資料夾（例如 vehicles/common），或名稱打錯。'));
    d.append(sum);

    const section = (title, items, render) => {
      const wrap = el('div');
      wrap.append(el('p', 'sec-title', title));
      if (!items.length) { wrap.append(el('div', 'meta', '（無）')); d.append(wrap); return; }
      const list = el('div', 'results');
      items.forEach(it => list.append(render(it)));
      wrap.append(list); d.append(wrap);
    };
    const onOff = n => el('span', state.installed.has(n) ? 'on' : 'off', state.installed.has(n) ? '目前配置有裝' : '目前配置沒裝');

    section(`宣告（${decls.length} 處，variables 區塊）`, decls, h => {
      const b = el('button', 'res'); b.type = 'button';
      b.append(el('strong', null, h.pname), onOff(h.pname));
      b.append(el('span', null, `預設 ${h.row[4]}　範圍 ${h.row[5]} ~ ${h.row[6]}`));
      if (h.row[7]) b.append(el('span', 'meta', h.row[7]));
      b.append(el('span', 'meta', `${h.rec.file}:${h.row.__line}`));
      b.addEventListener('click', () => selectPart(h.pname, h.row.__line));
      return b;
    });

    section(`.pc 覆寫（${pcHits.length} 個配置）`, pcHits, ([file, pc]) => {
      const b = el('div', 'res');
      b.append(el('strong', null, file), el('span', null, `= ${pc.vars[full]}`));
      if (file === pcName) b.append(el('span', 'on', '目前選的配置'));
      return b;
    });

    const shown = uses.slice(0, 300);
    section(`使用處（${uses.length} 行${uses.length > shown.length ? '，只列前 300' : ''}；點一下跳到原始碼）`, shown, u => {
      const b = el('button', 'res'); b.type = 'button';
      if (u.owner) b.append(el('strong', null, u.owner.name), onOff(u.owner.name));
      if (u.comment) b.append(el('span', 'off', '在註解裡'));
      b.append(el('span', 'meta', `${u.file}:${u.line}`));
      b.append(el('span', 'code-snip', u.text));
      if (u.owner) b.addEventListener('click', () => selectPart(u.owner.name, u.line));
      return b;
    });

    body.append(d);
    if (window.matchMedia('(max-width: 900px)').matches) document.getElementById('side').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
