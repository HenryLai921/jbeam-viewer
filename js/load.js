  // ---------- 載入 ----------
  async function loadFiles(fileList, replace) {
    const files = [...fileList].filter(f => /\.(jbeam|pc)$/i.test(f.name));
    const daes = [...fileList].filter(f => /\.dae$/i.test(f.name));
    if (!files.length && !daes.length) { document.getElementById('status').textContent = '這個資料夾裡沒有 .jbeam、.pc 或 .dae 檔'; return; }
    if (replace || state.isDemo) {
      state.files.clear(); state.parts.clear(); state.dupes.clear(); state.pcs.clear(); state.selected = null;
      // 換車時清掉模型快取，但保留「額外資料夾」（例如 common）的內容
      for (const p of [...state.daeFiles.keys()]) if (!state.extraDae.has(p)) state.daeFiles.delete(p);
      for (const p of [...MESH.index.keys()]) if (!state.extraDae.has(p)) MESH.index.delete(p);
      // 「已解析」整個清掉（額外資料夾的 .dae 也是）：下面會丟掉沒存進記憶的網格，
      // 若額外 .dae 還標成已解析，新車要用、但上一台車沒用到的網格就再也不會被讀出來。
      // 之後只有「需要的網格還沒有」的檔案才會重新解析，已記住的網格不會觸發重讀。
      MESH.parsed.clear();
      for (const [n, g] of [...MESH.geoms]) if (!MESH.keep.has(n)) { g.dispose(); MESH.geoms.delete(n); }
      MESH.active = false;
      if (MESH.group) MESH.group.clear();
      meshStatus('');
      renderMissing([], new Map());
      for (const [p, t] of state.extraTexts) addFile(p, t);
    }
    // .dae 只記下檔案，按「載入模型」時才讀
    daes.forEach(f => {
      const p = f.webkitRelativePath || f.name;
      state.daeFiles.set(p, f);
      if (!replace) state.extraDae.add(p);
    });
    state.isDemo = false;
    if (V3) V3.needFit = true;
    document.getElementById('notice').hidden = true;
    const newExtra = [];
    for (const f of files) {
      const rel = (f.webkitRelativePath || f.name).split('/').slice(1).join('/') || f.name;
      const text = await f.text();
      addFile(rel, text);
      if (!replace) { state.extraTexts.set(rel, text); newExtra.push([rel, text]); }
    }
    if (!replace) saveExtra([...fileList], newExtra, daes);  // 在背景存，不擋畫面
    fillPcSelect();
    renderTree();
    document.getElementById('sideBody').innerHTML = '<div class="empty-state">點零件樹裡的零件名稱，這裡會顯示它的插槽、變數與原始碼。</div>';
  }

  // ---------- 記憶（IndexedDB）：整份額外資料夾（例如 common） ----------
  // 選過一次就存進這個瀏覽器，之後重新整理、重開都不用再選。各個 store：
  //   jbeam    路徑 -> 文字
  //   dae      路徑 -> { gz, blob }          壓縮後的 .dae（要用到才讀出來）
  //   daeIndex 路徑 -> { names, sig }        裡面有哪些網格，開網頁時只讀這個，所以很快
  //   mesh     網格名稱 -> 頂點資料           已解析過的網格，省下重新解析大檔的時間
  //   meta     'state' -> 'saving' | 'done'；'roots' -> 選過的資料夾名稱
  // 只存在這個瀏覽器；清除網站資料就會不見。任何錯誤都只是「記不住」，不影響主功能。
  const STORES = ['jbeam', 'mesh', 'dae', 'daeIndex', 'meta'];
  let cacheDB = null;
  function cacheOpen() {
    if (cacheDB) return cacheDB;
    cacheDB = new Promise(res => {
      try {
        const r = indexedDB.open('jbeamPartTree', 2);
        r.onupgradeneeded = () => { for (const n of STORES) if (!r.result.objectStoreNames.contains(n)) r.result.createObjectStore(n); };
        r.onsuccess = () => { r.result.onversionchange = () => r.result.close(); res(r.result); };
        r.onerror = () => res(null);
        r.onblocked = () => { document.getElementById('status').textContent = '另一個分頁開著舊版工具，記憶暫時不能用。請關掉那個分頁再重新整理。'; res(null); };
      } catch (e) { res(null); }
    });
    return cacheDB;
  }
  // 回傳有沒有真的存成功（空間不足時會是 false）
  async function cachePut(store, entries) {
    const db = await cacheOpen(); if (!db) return false;
    return new Promise(res => {
      try {
        const tx = db.transaction(store, 'readwrite');
        for (const [k, v] of entries) tx.objectStore(store).put(v, k);
        tx.oncomplete = () => res(true);
        tx.onerror = tx.onabort = () => { console.warn(tx.error); res(false); };
      } catch (e) { console.warn(e); res(false); }
    });
  }
  async function cacheGet(store, key) {
    const db = await cacheOpen(); if (!db) return undefined;
    return new Promise(res => {
      try { const q = db.transaction(store).objectStore(store).get(key); q.onsuccess = () => res(q.result); q.onerror = () => res(undefined); }
      catch (e) { res(undefined); }
    });
  }
  async function cacheDelete(store, keys) {
    const db = await cacheOpen(); if (!db) return;
    await new Promise(res => {
      try { const tx = db.transaction(store, 'readwrite'); for (const k of keys) tx.objectStore(store).delete(k); tx.oncomplete = tx.onerror = tx.onabort = () => res(); }
      catch (e) { res(); }
    });
  }
  async function cacheAll(store) {
    const db = await cacheOpen(); if (!db) return [];
    return new Promise(res => {
      try {
        const out = [];
        const req = db.transaction(store).objectStore(store).openCursor();
        req.onsuccess = () => { const c = req.result; if (c) { out.push([c.key, c.value]); c.continue(); } else res(out); };
        req.onerror = () => res(out);
      } catch (e) { res([]); }
    });
  }
  function geomToRecord(g) {
    return { pos: g.attributes.position.array, nor: g.attributes.normal ? g.attributes.normal.array : null, idx: g.index ? g.index.array : null };
  }
  function recordToGeom(r) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(r.pos, 3));
    if (r.nor) g.setAttribute('normal', new THREE.BufferAttribute(r.nor, 3)); else g.computeVertexNormals();
    if (r.idx) g.setIndex(new THREE.BufferAttribute(r.idx, 1));
    return g;
  }
  const daeNames = text => { const n = new Set(); for (const m of text.matchAll(/<node\b[^>]*\bname="([^"]*)"/g)) n.add(m[1]); return n; };
  const daeSig = f => `${f.name}|${f.size}|${f.lastModified}`;
  // 記憶裡的 .dae：跟 File 一樣有 text()，用到時才從 IndexedDB 讀出來解壓縮
  const storedDae = path => ({
    async text() {
      const r = await cacheGet('dae', path);
      if (!r) throw new Error(`記憶裡的 ${path} 讀不到，請重新加入額外資料夾`);
      return r.gz ? new Response(r.blob.stream().pipeThrough(new DecompressionStream('gzip'))).text() : r.blob.text();
    },
  });

  // status：none 沒加入 / saving 存到一半 / partial 只記住一部分 / done 完整記住 / failed 存不進去
  const EXTRA = { status: 'none', roots: new Set(), sigs: new Map(), done: 0, total: 0, job: Promise.resolve(), gen: 0 };

  function saveExtra(all, texts, daes) {
    const gen = EXTRA.gen;
    all.forEach(f => { const root = (f.webkitRelativePath || '').split('/')[0]; if (root) EXTRA.roots.add(root); });
    EXTRA.status = 'saving'; EXTRA.done = 0; EXTRA.total = daes.length;
    updateCacheInfo();
    EXTRA.job = EXTRA.job.then(() => saveExtraJob(gen, texts, daes)).catch(e => { console.error(e); if (gen === EXTRA.gen) EXTRA.status = 'failed'; }).then(updateCacheInfo);
  }
  async function saveExtraJob(gen, texts, daes) {
    if (gen !== EXTRA.gen) return;
    EXTRA.status = 'saving'; EXTRA.done = 0; EXTRA.total = daes.length;
    // 請瀏覽器不要在空間吃緊時自動清掉（不答應也沒關係）
    try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => { }); } catch (e) { }
    const must = async (store, entries) => { if (!await cachePut(store, entries)) throw new Error('無法寫入瀏覽器的儲存空間'); };
    // 先標成「存到一半」：中途關掉網頁的話，下次才知道不完整
    await must('meta', [['state', 'saving'], ['roots', [...EXTRA.roots]]]);
    await must('jbeam', texts);
    const known = new Set(EXTRA.sigs.values());
    const queue = [...daes];
    const work = async () => {
      for (let f; gen === EXTRA.gen && (f = queue.shift());) {
        const path = f.webkitRelativePath || f.name, sig = daeSig(f);
        if (!known.has(sig)) {  // 已經存過、沒有改過的檔案跳過
          const names = daeNames(await f.text());
          const gz = typeof CompressionStream !== 'undefined';
          const blob = gz ? await new Response(f.stream().pipeThrough(new CompressionStream('gzip'))).blob() : f;
          if (gen !== EXTRA.gen) return;
          if (EXTRA.sigs.has(path)) {  // 同一個檔案更新過（例如遊戲改版）：丟掉舊的網格
            const old = [...names, ...(MESH.index.get(path) || [])];
            await cacheDelete('mesh', old);
            old.forEach(n => { MESH.keep.delete(n); MESH.geoms.delete(n); });
            MESH.parsed.delete(path);
          }
          MESH.index.set(path, names);
          await must('dae', [[path, { gz, blob }]]);
          await must('daeIndex', [[path, { names: [...names], sig }]]);
          EXTRA.sigs.set(path, sig);
        }
        EXTRA.done++; updateCacheInfo();
      }
    };
    await Promise.all([work(), work(), work()]);
    if (gen !== EXTRA.gen) return;
    await must('meta', [['state', 'done']]);
    EXTRA.status = 'done';
  }

  function updateCacheInfo() {
    const info = document.getElementById('cacheInfo');
    const name = EXTRA.roots.size ? [...EXTRA.roots].join('、') : '額外資料夾';
    const [cls, text, tip] = {
      none: ['warn', 'common：尚未加入', '官方車共用的零件與模型會找不到。按「加入額外資料夾」選一次 common 就會記住。'],
      saving: ['', `${name}：記憶中 ${EXTRA.done}/${EXTRA.total}，請先不要關閉網頁`, '可以先繼續使用，存完就不用再選這個資料夾。'],
      partial: ['warn', `${name}：只記住一部分，請再加入一次`, '上次沒有存完，或是舊版工具留下的記憶。再選一次同樣的資料夾就會補齊。'],
      failed: ['warn', `${name}：這次可用，但沒有存進記憶`, '可能是磁碟空間不足，或在無痕模式。重新整理後要再選一次。'],
      done: ['ok', `✓ ${EXTRA.roots.size ? name : '已加入'}`, `已記住，下次會自動載入，不用再選。\n${state.extraTexts.size} 個 jbeam、${EXTRA.sigs.size} 個 .dae 模型檔`],
    }[EXTRA.status];
    info.className = 'extra-state ' + cls;
    info.textContent = text; info.title = tip;
    document.getElementById('cacheClear').hidden = EXTRA.status === 'none';
  }
  async function restoreCache() {
    updateCacheInfo();
    const texts = await cacheAll('jbeam');
    const daes = await cacheAll('daeIndex');
    const meshes = typeof THREE === 'undefined' ? [] : await cacheAll('mesh');
    const roots = await cacheGet('meta', 'roots'), saved = await cacheGet('meta', 'state');
    if (EXTRA.status !== 'none') return;  // 讀取期間使用者已經自己選了資料夾
    if (!texts.length && !daes.length && !meshes.length) return;
    if (state.isDemo) {  // 有記憶就不顯示範例車
      state.files.clear(); state.parts.clear(); state.dupes.clear(); state.pcs.clear(); state.selected = null;
      state.isDemo = false;
    }
    for (const [p, t] of texts) { state.extraTexts.set(p, t); addFile(p, t); }
    for (const [p, r] of daes) {
      state.daeFiles.set(p, storedDae(p)); state.extraDae.add(p);
      MESH.index.set(p, new Set(r.names)); EXTRA.sigs.set(p, r.sig);
    }
    for (const [n, r] of meshes) {
      if (MESH.geoms.has(n)) continue;
      try { MESH.geoms.set(n, recordToGeom(r)); MESH.keep.add(n); } catch (e) { console.warn(e); }
    }
    (roots || []).forEach(x => EXTRA.roots.add(x));
    EXTRA.status = saved === 'done' ? 'done' : 'partial';
    document.getElementById('notice').hidden = true;
    fillPcSelect(); renderTree(); updateCacheInfo();
    // document.getElementById('status').textContent = '已自動載入記住的額外資料夾，接著選擇車輛資料夾即可';
  }
  async function clearCache() {
    EXTRA.gen++;  // 讓還在存的工作停下來，等它停好再清
    await EXTRA.job;
    const db = await cacheOpen();
    if (db) await new Promise(res => {
      try { const tx = db.transaction(STORES, 'readwrite'); STORES.forEach(n => tx.objectStore(n).clear()); tx.oncomplete = tx.onerror = tx.onabort = () => res(); }
      catch (e) { res(); }
    });
    // 記憶裡的 .dae 已經刪掉，讀不到了，所以一起移除
    for (const p of state.extraDae) { state.daeFiles.delete(p); MESH.index.delete(p); }
    state.extraTexts.clear(); state.extraDae.clear(); MESH.keep.clear();
    EXTRA.status = 'none'; EXTRA.roots.clear(); EXTRA.sigs.clear();
    updateCacheInfo();
    document.getElementById('status').textContent = '已清除記憶（目前畫面上的資料保留到下次換車或重新整理）';
  }
  // 按 × 先確認；按「取消」或 Esc 都不會清除
  const clearDialog = document.getElementById('clearDialog');
  document.getElementById('cacheClear').addEventListener('click', () => { clearDialog.returnValue = ''; clearDialog.showModal(); });
  clearDialog.addEventListener('close', () => { if (clearDialog.returnValue === 'clear') clearCache(); });

  function fillPcSelect() {
    const sel = document.getElementById('pcSelect');
    const prev = sel.value;
    sel.textContent = '';
    const o = el('option', null, '（不用 .pc，全部用預設）'); o.value = ''; sel.append(o);
    [...state.pcs.keys()].sort().forEach(k => { const op = el('option', null, k); op.value = k; sel.append(op); });
    if (state.pcs.has(prev)) sel.value = prev;
    else if (state.pcs.size) sel.value = [...state.pcs.keys()].sort()[0];
  }

  document.getElementById('dirInput').addEventListener('change', e => { loadFiles(e.target.files, true); e.target.value = ''; });
  document.getElementById('extraInput').addEventListener('change', e => { loadFiles(e.target.files, false); e.target.value = ''; });
  document.getElementById('pcSelect').addEventListener('change', () => { renderTree(); if (state.selected) selectPart(state.selected, null); });
  document.getElementById('showEmpty').addEventListener('change', renderTree);
  let ft; document.getElementById('filterInput').addEventListener('input', () => { clearTimeout(ft); ft = setTimeout(renderTree, 150); });
  document.getElementById('nodeInput').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.value.trim()) searchNode(e.target.value.trim()); });
  document.getElementById('nodeInput').addEventListener('search', e => { if (e.target.value.trim()) searchNode(e.target.value.trim()); });
  // 清空欄位（或按 x）就取消 3D 高亮
  document.getElementById('nodeInput').addEventListener('input', e => { if (!e.target.value.trim() && state.findNode) { state.findNode = null; recolor3D(); } });
  document.getElementById('varInput').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.value.trim()) searchVar(e.target.value.trim()); });
  document.getElementById('varInput').addEventListener('search', e => { if (e.target.value.trim()) searchVar(e.target.value.trim()); });
  document.getElementById('toggleAll').addEventListener('click', e => { treeOpen = !e.currentTarget.dataset.open; showTree(treeOpen); });
