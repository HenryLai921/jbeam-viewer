  // ---------- 選取範圍 ----------
  // state.focus = null 代表整個選取零件；{ from, to } 代表只看該零件原始碼的這幾行
  function inFocus(part, line) {
    if (!state.selected || part !== state.selected) return false;
    const f = state.focus;
    return !f || (line >= f.from && line <= f.to);
  }

  function setFocus(range) {
    state.focus = range;
    document.querySelectorAll('#sideBody .code .ln').forEach(r => {
      const n = Number(r.dataset.n);
      r.classList.toggle('fx', !!range && n >= range.from && n <= range.to);
    });
    const key = range ? `${range.from}-${range.to}` : '';
    document.querySelectorAll('#chips .chip').forEach(c => c.classList.toggle('on', c.dataset.range === key));
    recolor3D();
  }

  // ---------- 3D 檢視 ----------
  // ===== 可以自己調的外觀設定 =====
  const HIGHLIGHT_BEAM_WIDTH = 3;   // 高亮 beam 的粗細，單位是螢幕像素（1 = 跟一般 beam 一樣細）

  // BeamNG 座標 (x, y, z) 以 z 為上；three.js 以 y 為上，所以畫的時候用 (x, z, -y)
  var V3 = null;
  const toV = (x, y, z) => new THREE.Vector3(x, z, -y);
  const cssColor = name => new THREE.Color(getComputedStyle(document.documentElement).getPropertyValue(name).trim() || '#888');

  function init3D() {
    if (V3 || typeof THREE === 'undefined') return;
    const box = document.getElementById('v3');
    let renderer;
    try { renderer = new THREE.WebGLRenderer({ antialias: true }); }
    catch (e) { renderer = new THREE.WebGLRenderer({ antialias: false }); }  // 有些環境只有關掉反鋸齒才建得起來
    renderer.setPixelRatio(window.devicePixelRatio || 1);
    box.prepend(renderer.domElement);
    // 顯示卡重置或瀏覽器收回資源時，畫面會變空白；恢復後 three.js 會自己重畫
    renderer.domElement.addEventListener('webglcontextlost', () => show3DError('瀏覽器中斷了 3D 繪圖（WebGL context lost）。\n通常會自動恢復；如果沒有，請重新整理頁面。', false));
    renderer.domElement.addEventListener('webglcontextrestored', () => show3DError(''));
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(45, 1, 0.01, 500);
    camera.position.set(4, 3, 4);
    const controls = new THREE.OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    V3 = { box, renderer, scene, camera, controls, nodes: [], beams: [], pts: null, lines: null, helpers: new THREE.Group(), labels: [], axisLabels: [], hover: -1, needFit: true };
    scene.add(V3.helpers);

    const resize = () => {
      const w = box.clientWidth, h = box.clientHeight;
      if (!w || !h) return;
      renderer.setSize(w, h, false);
      camera.aspect = w / h; camera.updateProjectionMatrix();
      if (V3 && V3.fatMat) V3.fatMat.resolution.set(w, h);  // 粗線要知道畫面大小才算得出像素寬度
    };
    new ResizeObserver(resize).observe(box);
    resize();

    // 滑鼠：找螢幕上最近的節點（10px 內）
    const tip = document.getElementById('v3Tip');
    let downAt = null;
    const nearest = ev => {
      const r = renderer.domElement.getBoundingClientRect();
      const mx = ev.clientX - r.left, my = ev.clientY - r.top;
      let best = -1, bd = 100;
      const v = new THREE.Vector3();
      V3.nodes.forEach((n, i) => {
        if (!n.visible) return;
        v.copy(n.v).project(camera);
        if (v.z > 1) return;
        const sx = (v.x + 1) / 2 * r.width, sy = (1 - v.y) / 2 * r.height;
        const d = (sx - mx) ** 2 + (sy - my) ** 2;
        if (d < bd) { bd = d; best = i; }
      });
      return { i: best, mx, my };
    };
    renderer.domElement.addEventListener('pointermove', ev => {
      const { i, mx, my } = nearest(ev);
      V3.hover = i;
      if (i < 0) { tip.hidden = true; renderer.domElement.style.cursor = ''; return; }
      const n = V3.nodes[i];
      tip.textContent = `${n.id}  (${n.x}, ${n.y}, ${n.z})  ${n.defs.map(d => d.part).join(' + ')}`;
      tip.style.left = mx + 'px'; tip.style.top = my + 'px'; tip.hidden = false;
      renderer.domElement.style.cursor = 'pointer';
    });
    renderer.domElement.addEventListener('pointerleave', () => { tip.hidden = true; });
    renderer.domElement.addEventListener('pointerdown', ev => { downAt = [ev.clientX, ev.clientY]; });
    renderer.domElement.addEventListener('pointerup', ev => {
      if (!downAt || Math.hypot(ev.clientX - downAt[0], ev.clientY - downAt[1]) > 4) return;
      const { i } = nearest(ev);
      if (i >= 0) {
        // 重複定義時，優先跳到目前選取的那個零件
        const n = V3.nodes[i];
        const d = n.defs.find(x => x.part === state.selected) || n.defs[0];
        selectPart(d.part, d.line);
      }
    });

    const loop = () => {
      requestAnimationFrame(loop);
      if (document.getElementById('view3dBody').hidden) return;
      controls.update();
      renderer.render(scene, camera);
      placeLabels();
    };
    loop();
    build3D();
  }

  function makeLabel(text, cls) {
    const d = el('div', 'v3-label' + (cls ? ' ' + cls : ''), text);
    V3.box.append(d);
    return d;
  }

  function placeLabels() {
    const w = V3.box.clientWidth, h = V3.box.clientHeight;
    const v = new THREE.Vector3();
    for (const L of V3.labels.concat(V3.axisLabels)) {
      v.copy(L.v).project(V3.camera);
      if (v.z > 1 || Math.abs(v.x) > 1.05 || Math.abs(v.y) > 1.05) { L.el.hidden = true; continue; }
      L.el.hidden = false;
      L.el.style.left = ((v.x + 1) / 2 * w) + 'px';
      L.el.style.top = ((1 - v.y) / 2 * h) + 'px';
    }
  }

  // 收集目前配置（state.installed）裡所有零件的節點與 beam
  function collect3D() {
    const nodes = [], idx = new Map(), beams = [];
    let formula = 0, missing = 0;
    const missingNames = new Set();
    const vars = currentVars();
    for (const name of state.installed) {
      const rec = state.parts.get(name);
      if (!rec || !Array.isArray(rec.data.nodes)) continue;
      const off = (state.offsets && state.offsets.get(name)) || { x: 0, y: 0, z: 0 };
      for (const r of rec.data.nodes) {
        if (!Array.isArray(r) || typeof r[0] !== 'string' || r[0] === 'id') continue;
        let [x, y, z] = [r[1], r[2], r[3]].map(v => numVal(v, vars));
        if (x === null || y === null || z === null) { formula++; continue; }
        // nodeOffset：x 往車外加（依節點本身 x 的正負），y、z 直接加
        x += (x < 0 ? -1 : 1) * off.x; y += off.y; z += off.z;
        // 同一顆節點可能被多個零件重複定義（例如車門與門板都寫了 d14r），全部記下來
        if (idx.has(r[0])) { nodes[idx.get(r[0])].defs.push({ part: name, line: r.__line }); continue; }
        idx.set(r[0], nodes.length);
        nodes.push({ id: r[0], x: +x.toFixed(4), y: +y.toFixed(4), z: +z.toFixed(4), v: toV(x, y, z), part: name, line: r.__line, defs: [{ part: name, line: r.__line }], visible: true });
      }
    }
    for (const name of state.installed) {
      const rec = state.parts.get(name);
      if (!rec) continue;
      for (const key of ['beams', 'hydros']) {
        const arr = rec.data[key];
        if (!Array.isArray(arr)) continue;
        const cur = {};
        for (const r of arr) {
          if (r && typeof r === 'object' && !Array.isArray(r)) { Object.assign(cur, r); continue; }  // 設定行，往下繼承
          if (!Array.isArray(r) || typeof r[0] !== 'string' || typeof r[1] !== 'string' || r[0].endsWith(':')) continue;
          const inline = r.find(x => x && typeof x === 'object' && !Array.isArray(x)) || {};
          const a = idx.get(r[0]), b = idx.get(r[1]);
          if (a === undefined || b === undefined) {
            missing++;
            if (a === undefined) missingNames.add(r[0]);
            if (b === undefined) missingNames.add(r[1]);
            continue;
          }
          const type = String(inline.beamType || cur.beamType || '|NORMAL');
          const kind = key === 'hydros' ? 'hydro' : type.includes('BOUNDED') ? 'bounded' : 'normal';
          beams.push({ a, b, kind, part: name, line: r.__line });
        }
      }
      // torsionbars：四顆節點 [id1, id2, id3, id4]，扭轉軸是 id2–id3，畫成三段折線
      if (Array.isArray(rec.data.torsionbars)) {
        for (const r of rec.data.torsionbars) {
          if (!Array.isArray(r) || r.length < 4 || ![0, 1, 2, 3].every(k => typeof r[k] === 'string') || r[0].endsWith(':')) continue;
          const ids = r.slice(0, 4).map(n => idx.get(n));
          if (ids.some(x => x === undefined)) { missing++; r.slice(0, 4).forEach((n, k) => { if (ids[k] === undefined) missingNames.add(n); }); continue; }
          for (let k = 0; k < 3; k++) beams.push({ a: ids[k], b: ids[k + 1], kind: 'torsion', part: name, line: r.__line });
        }
      }
      // rails：沿著 links 依序連線（轉向機的滑軌等）
      const rails = rec.data.rails;
      if (rails && typeof rails === 'object' && !Array.isArray(rails)) {
        for (const [rname, rail] of Object.entries(rails)) {
          const links = rail && (rail['links:'] || rail.links);
          if (!Array.isArray(links)) continue;
          const line = rails.__lines ? rails.__lines[rname] : rails.__line;
          for (let k = 0; k + 1 < links.length; k++) {
            const a = idx.get(links[k]), b = idx.get(links[k + 1]);
            if (a === undefined || b === undefined) { missing++; continue; }
            beams.push({ a, b, kind: 'rail', part: name, line });
          }
        }
      }
    }
    return { nodes, beams, formula, missing, missingNames };
  }

  function build3D() {
    if (!V3) return;
    const { scene, helpers } = V3;
    if (V3.pts) { scene.remove(V3.pts); V3.pts.geometry.dispose(); }
    if (V3.lines) { scene.remove(V3.lines); V3.lines.geometry.dispose(); }
    helpers.clear();
    V3.axisLabels.forEach(L => L.el.remove()); V3.axisLabels = [];

    const data = collect3D();
    V3.nodes = data.nodes; V3.beams = data.beams;

    // 地面格線（z = 0）與座標軸
    const grid = new THREE.GridHelper(8, 16, cssColor('--line'), cssColor('--line'));
    helpers.add(grid);
    const axes = [['+x', [1, 0, 0], '#d0453a'], ['+y', [0, 1, 0], '#3f9a4a'], ['+z', [0, 0, 1], '#3a6fd0']];
    for (const [label, d, col] of axes) {
      const g = new THREE.BufferGeometry().setFromPoints([toV(0, 0, 0), toV(d[0], d[1], d[2])]);
      helpers.add(new THREE.Line(g, new THREE.LineBasicMaterial({ color: col })));
      const L = { v: toV(d[0] * 1.08, d[1] * 1.08, d[2] * 1.08), el: makeLabel(label, 'axis') };
      L.el.style.color = col;
      V3.axisLabels.push(L);
    }

    const pos = new Float32Array(V3.nodes.length * 3);
    V3.nodes.forEach((n, i) => { pos[i * 3] = n.v.x; pos[i * 3 + 1] = n.v.y; pos[i * 3 + 2] = n.v.z; });
    const pg = new THREE.BufferGeometry();
    pg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    pg.setAttribute('color', new THREE.BufferAttribute(new Float32Array(V3.nodes.length * 3), 3));
    V3.pts = new THREE.Points(pg, new THREE.PointsMaterial({ size: 6, sizeAttenuation: false, vertexColors: true }));
    scene.add(V3.pts);

    const lp = new Float32Array(V3.beams.length * 6);
    V3.beams.forEach((b, i) => {
      const A = V3.nodes[b.a].v, B = V3.nodes[b.b].v;
      lp.set([A.x, A.y, A.z, B.x, B.y, B.z], i * 6);
    });
    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.BufferAttribute(lp, 3));
    lg.setAttribute('color', new THREE.BufferAttribute(new Float32Array(V3.beams.length * 6), 3));
    V3.lines = new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ vertexColors: true }));
    scene.add(V3.lines);

    let note = `節點 ${V3.nodes.length} · beam ${V3.beams.length}`;
    if (data.missing) note += ` · 有 ${data.missing} 根 beam 的端點找不到（例如 ${[...data.missingNames].slice(0, 5).join('、')}），可能是 pressureWheels 等產生器生成的節點，或在未載入的資料夾`;
    if (data.formula) note += ` · ${data.formula} 顆節點座標是公式，未畫出`;
    V3.baseNote = note;
    document.getElementById('v3Note').textContent = note;

    recolor3D();
    if (V3.needFit && V3.nodes.length) { fit3D(); V3.needFit = false; }
    // 換了 .pc 之後，若已經開過模型，就補讀新需要的網格
    if (MESH.active) loadMeshes();
  }

  function recolor3D() {
    if (!V3 || !V3.pts) return;
    const sel = state.selected;
    const only = document.getElementById('v3Only').checked && sel;
    const bg = cssColor('--sunken');
    V3.scene.background = bg;  // 不設的話固定是黑色，淺色主題下深色的節點會看不見
    // 選取零件：節點用桃紅、beam 用黃，和模型的橘色區分
    const cNode = cssColor('--fg'), cSel = cssColor('--sel-beam'), cSelNode = cssColor('--sel-node');
    document.getElementById('swSelNode').style.background = '#' + cSelNode.getHexString();
    const cNormal = cssColor('--muted'), cBounded = cssColor('--pc'), cHydro = new THREE.Color('#2a9d8f'), cTorsion = cssColor('--torsion');
    const dim = c => c.clone().lerp(bg, sel ? 0.7 : 0);
    ['swNormal', 'swBounded', 'swHydro', 'swTorsion', 'swSel'].forEach((id, k) => { document.getElementById(id).style.background = '#' + [cNormal, cBounded, cHydro, cTorsion, cSel][k].getHexString(); });

    // 選取範圍內用到的節點（自己定義的 + beam 借用的）
    const used = new Set();
    V3.beams.forEach(b => { if (inFocus(b.part, b.line)) { used.add(b.a); used.add(b.b); } });
    const definedBy = n => n.defs.some(d => inFocus(d.part, d.line));
    V3.nodes.forEach((n, i) => { if (definedBy(n)) used.add(i); });
    let extra = '';
    recolorMeshes();
    if (state.focus) extra = ` · 只高亮 ${sel} 第 ${state.focus.from}–${state.focus.to} 行` + (used.size ? '' : '（這段沒有能在 3D 顯示的節點或 beam）');
    else if (sel && !used.size) extra = state.installed.has(sel) ? ` · ${sel} 沒有自己的節點或 beam（可能只有外觀網格）` : ` · ${sel} 不在目前的配置裡，所以 3D 不會顯示它`;
    document.getElementById('v3Note').textContent = (V3.baseNote || '') + extra;

    const nc = V3.pts.geometry.attributes.color;
    V3.nodes.forEach((n, i) => {
      const on = used.has(i);
      n.visible = document.getElementById('v3Nodes').checked && (!only || on);
      const c = !n.visible ? bg : on ? cSelNode : dim(cNode);
      nc.setXYZ(i, c.r, c.g, c.b);
    });
    nc.needsUpdate = true;
    V3.pts.visible = document.getElementById('v3Nodes').checked;

    const lc = V3.lines.geometry.attributes.color;
    const showBeams = document.getElementById('v3Beams').checked;
    const fatPos = [], fatCol = [];
    V3.beams.forEach((b, i) => {
      const mine = inFocus(b.part, b.line);
      const base = b.kind === 'hydro' || b.kind === 'rail' ? cHydro : b.kind === 'bounded' ? cBounded : b.kind === 'torsion' ? cTorsion : cNormal;
      const c = (only && !mine) ? bg : mine ? (b.kind === 'normal' ? cSel : base) : dim(base);
      lc.setXYZ(i * 2, c.r, c.g, c.b); lc.setXYZ(i * 2 + 1, c.r, c.g, c.b);
      if (mine) {
        const A = V3.nodes[b.a].v, B = V3.nodes[b.b].v;
        fatPos.push(A.x, A.y, A.z, B.x, B.y, B.z);
        fatCol.push(c.r, c.g, c.b, c.r, c.g, c.b);
      }
    });
    lc.needsUpdate = true;
    V3.lines.visible = showBeams;

    // 高亮的 beam 另外疊一層粗線（一般 WebGL 線條無法加粗）
    if (V3.fat) { V3.scene.remove(V3.fat); V3.fat.geometry.dispose(); V3.fat = null; }
    if (showBeams && fatPos.length && THREE.LineSegments2 && HIGHLIGHT_BEAM_WIDTH > 1) {
      if (!V3.fatMat) {
        V3.fatMat = new THREE.LineMaterial({ vertexColors: true, linewidth: HIGHLIGHT_BEAM_WIDTH });
        V3.fatMat.resolution.set(V3.box.clientWidth, V3.box.clientHeight);
      }
      const g = new THREE.LineSegmentsGeometry();
      g.setPositions(fatPos); g.setColors(fatCol);
      V3.fat = new THREE.LineSegments2(g, V3.fatMat);
      V3.scene.add(V3.fat);
    }

    // 節點名稱：選取零件自己的節點用藍色，借來的用灰色
    V3.labels.forEach(L => L.el.remove()); V3.labels = [];
    if (sel && document.getElementById('v3Labels').checked) {
      [...used].slice(0, 200).forEach(i => {
        const n = V3.nodes[i];
        if (n.id === state.findNode) return;  // 下面的高亮標記已經有名稱
        // 「借」只用在節點來自其他零件；同零件但不在選取範圍內的節點照常顯示
        const own = definedBy(n) || n.defs.some(d => d.part === sel);
        const L = { v: n.v, el: makeLabel(own ? (n.defs.length > 1 ? `${n.id}（重複定義）` : n.id) : `${n.id}（借）`) };
        if (!own) L.el.style.color = 'var(--muted)';
        V3.labels.push(L);
      });
    }

    // 「查節點」找到的節點：不管有沒有勾「節點」或「只看選取」都標出來
    const found = foundNode();
    if (found) {
      const m = el('div', 'v3-find');
      m.append(el('span', null, found.id));
      V3.box.append(m);
      V3.labels.push({ v: found.v, el: m });
    }
  }

  function foundNode() {
    return (V3 && state.findNode && V3.nodes.find(n => n.id === state.findNode)) || null;
  }

  // 查到的節點若在畫面外，平移視角讓它回到中央（在畫面內就不動視角）。回傳 3D 裡有沒有這顆節點
  function revealFound() {
    const n = foundNode();
    if (!n) return false;
    V3.camera.updateMatrixWorld();
    const p = n.v.clone().project(V3.camera);
    if (p.z > 1 || Math.abs(p.x) > 0.95 || Math.abs(p.y) > 0.95) {
      V3.camera.position.add(n.v.clone().sub(V3.controls.target));
      V3.controls.target.copy(n.v);
      V3.controls.update();
    }
    return true;
  }

  function fit3D() {
    if (!V3 || !V3.nodes.length) return;
    const box = new THREE.Box3();
    V3.nodes.forEach(n => box.expandByPoint(n.v));
    const c = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3()).length() || 1;
    V3.controls.target.copy(c);
    V3.camera.position.copy(c).add(new THREE.Vector3(0.9, 0.55, 0.9).normalize().multiplyScalar(size * 1.1));
    V3.camera.near = size / 500; V3.camera.far = size * 50; V3.camera.updateProjectionMatrix();
    V3.controls.update();
  }

  // ---------- 模型（flexbody 網格） ----------
  // flexbodies 的第一欄是「網格名稱」，對應 .dae 裡 <node name="...">。所有 .dae 的網格共用一個池子。
  const MESH = {
    index: new Map(),    // .dae 路徑 -> 這個檔案裡的網格名稱 Set（只掃描文字，不解析）
    parsed: new Set(),   // 已完整解析過的 .dae
    keep: new Set(),     // 來自額外資料夾（已存進記憶）的網格名稱，換車時保留
    geoms: new Map(),    // 網格名稱 -> 已套用位置的 BufferGeometry
    group: null, mats: null, active: false, busy: false,
  };

  function neededMeshes() {
    const byMesh = new Map(); let withPos = 0;
    for (const name of state.installed) {
      const rec = state.parts.get(name);
      if (!rec || !Array.isArray(rec.data.flexbodies)) continue;
      for (const r of rec.data.flexbodies) {
        if (!Array.isArray(r) || typeof r[0] !== 'string' || r[0] === 'mesh') continue;
        // 一列裡可能有多個物件（例如第 3 欄是 {"materialOverride":...}，第 4 欄才是 pos/rot/scale），要找帶有變換的那個
        const tf = r.slice(1).find(x => x && typeof x === 'object' && !Array.isArray(x) && (x.pos || x.rot || x.scale)) || null;
        if (tf) withPos++;
        if (!byMesh.has(r[0])) byMesh.set(r[0], []);
        byMesh.get(r[0]).push({ part: name, line: r.__line, tf });
      }
    }
    return { byMesh, withPos };
  }

  const meshStatus = t => { document.getElementById('meshStatus').textContent = t; };
  const nextFrame = () => new Promise(r => setTimeout(r, 0));

  async function loadMeshes() {
    if (!V3 || MESH.busy) return;
    if (!state.daeFiles.size && !MESH.geoms.size) { meshStatus('沒有找到 .dae 檔（請用「選擇車輛資料夾」載入）'); return; }
    if (typeof THREE.ColladaLoader === 'undefined') { meshStatus('模型讀取器沒有載入成功，請重新整理頁面'); return; }
    MESH.busy = true; MESH.active = true;
    try {
      const { byMesh } = neededMeshes();
      const want = () => [...byMesh.keys()].filter(m => !MESH.geoms.has(m));
      // 1. 掃描還沒看過的 .dae，記下裡面有哪些網格名稱
      let k = 0;
      for (const [path, file] of state.daeFiles) {
        k++;
        if (MESH.index.has(path)) continue;
        meshStatus(`掃描 ${path}（${k}/${state.daeFiles.size}）…`); await nextFrame();
        MESH.index.set(path, daeNames(await file.text()));
      }
      // 2. 只解析含有「目前需要的網格」的檔案
      const loader = new THREE.ColladaLoader();
      const newKeep = [];
      for (const [path, names] of MESH.index) {
        if (MESH.parsed.has(path)) continue;
        if (!want().some(m => names.has(m))) continue;
        meshStatus(`解析 ${path}（檔案大時要等幾秒）…`); await nextFrame();
        // 拿掉貼圖區塊，避免讀取器嘗試載入圖片
        // BeamNG 不看 <up_axis>，一律把頂點當成 z 朝上的車輛座標；有些模組的 .dae 標成 Y_UP 但資料其實是 z 朝上，
        // 照標籤轉會讓那些零件整個立起來，所以這裡強制當成 Z_UP
        const text = (await state.daeFiles.get(path).text())
          .replace(/<library_images>[\s\S]*?<\/library_images>/, '')
          .replace(/<up_axis>[^<]*<\/up_axis>/, '<up_axis>Z_UP</up_axis>');
        const col = loader.parse(text, '');
        col.scene.updateMatrixWorld(true);  // Z_UP 檔案會被轉成 y 朝上，和節點的換算方式一致
        col.scene.traverse(o => {
          if (!o.isMesh) return;
          const name = o.name || (o.parent && o.parent.name);
          if (!name || MESH.geoms.has(name)) return;
          const g = o.geometry.clone();
          g.applyMatrix4(o.matrixWorld);
          g.clearGroups();
          if (!g.attributes.normal) g.computeVertexNormals();
          MESH.geoms.set(name, g);
          if (state.extraDae.has(path)) newKeep.push(name);
        });
        MESH.parsed.add(path);
        // 額外資料夾的網格：把這台車用到的解析結果也存起來，下次不用重新解析
        const need = newKeep.filter(n => byMesh.has(n));
        need.forEach(n => MESH.keep.add(n));
        if (need.length) { await cachePut('mesh', need.map(n => [n, geomToRecord(MESH.geoms.get(n))])); updateCacheInfo(); }
        newKeep.length = 0;
      }
      buildMeshes();
    } catch (e) {
      console.error(e);
      meshStatus('讀取模型失敗：' + e.message);
    } finally {
      MESH.busy = false;
    }
  }

  function buildMeshes() {
    if (!V3 || !MESH.active) return;
    if (!MESH.group) {
      MESH.group = new THREE.Group();
      V3.scene.add(MESH.group);
      V3.scene.add(new THREE.AmbientLight(0xffffff, 0.65));
      const sun = new THREE.DirectionalLight(0xffffff, 0.6);
      V3.camera.add(sun); V3.scene.add(V3.camera);
    }
    MESH.group.clear();
    const { byMesh, withPos } = neededMeshes();
    const lost = [];
    // BeamNG 座標 → three.js 座標的換軸矩陣：(x, y, z) → (x, z, -y)
    const C = new THREE.Matrix4().set(1, 0, 0, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1);
    const Cinv = C.clone().transpose();
    const vars = currentVars();
    const n3 = (o, k, d) => (o && numVal(o[k], vars) !== null ? numVal(o[k], vars) : d);
    for (const [mesh, refs] of byMesh) {
      const g = MESH.geoms.get(mesh);
      if (!g) { lost.push(mesh); continue; }
      // 沒有 pos/rot/scale 的：網格在 .dae 裡已經是整車座標，直接放
      const plain = refs.filter(r => !r.tf);
      if (plain.length) {
        const m = new THREE.Mesh(g);
        m.userData.refs = plain;  // [{ part, line }]：哪些零件的哪一行用了這個網格
        m.renderOrder = -1;
        MESH.group.add(m);
      }
      // 有 pos/rot/scale 的（多半是輪框）：每一列各放一份，位置再加上插槽的 nodeOffset
      for (const r of refs.filter(r => r.tf)) {
        // ignoreNodeOffset：網格在 .dae 裡已經放在最終位置，不要再加插槽的 nodeOffset（否則位移會加兩次）
        const off = (!r.tf.ignoreNodeOffset && state.offsets && state.offsets.get(r.part)) || { x: 0, y: 0, z: 0 };
        const px = n3(r.tf.pos, 'x', 0);
        const pos = new THREE.Vector3(px + (px < 0 ? -1 : 1) * off.x, n3(r.tf.pos, 'y', 0) + off.y, n3(r.tf.pos, 'z', 0) + off.z);
        const d2r = Math.PI / 180;
        const rot = new THREE.Euler(n3(r.tf.rot, 'x', 0) * d2r, n3(r.tf.rot, 'y', 0) * d2r, n3(r.tf.rot, 'z', 0) * d2r, 'XYZ');
        const scl = new THREE.Vector3(n3(r.tf.scale, 'x', 1), n3(r.tf.scale, 'y', 1), n3(r.tf.scale, 'z', 1));
        const M = new THREE.Matrix4().compose(pos, new THREE.Quaternion().setFromEuler(rot), scl);  // 在 BeamNG 座標下組合
        const m = new THREE.Mesh(g);
        m.matrixAutoUpdate = false;
        m.matrix.copy(C).multiply(M).multiply(Cinv);  // 換回 three.js 座標
        m.userData.refs = [r];
        m.renderOrder = -1;
        MESH.group.add(m);
      }
    }
    let t = `模型：顯示 ${MESH.group.children.length} 個網格`;
    if (lost.length) t += ` · ${lost.length} 個找不到（清單在下方）`;
    if (withPos) t += ` · ${withPos} 個有 pos/rot/scale（已套用，旋轉順序為推測）`;
    meshStatus(t);
    renderMissing(lost.sort((a, b) => a.localeCompare(b)), byMesh);
    recolorMeshes();
  }

  // 找不到的網格：可收合清單，列出網格名稱與用到它的零件（點一下跳到該零件的那一行）
  function renderMissing(lost, byMesh) {
    const box = document.getElementById('meshMissing');
    const ul = document.getElementById('meshMissingList');
    const sum = document.getElementById('meshMissingSum');
    ul.textContent = '';
    box.hidden = !lost.length;
    if (!lost.length) return;
    sum.textContent = `找不到的模型（${lost.length}）`;
    const hint = EXTRA.status === 'none' ? '還沒加入 common，官方共用的模型會找不到；請用「加入額外資料夾」選一次'
      : EXTRA.status === 'partial' ? 'common 只記住一部分，請用「加入額外資料夾」再選一次'
        : '只存在 .cdae 編譯檔裡的網格網頁讀不到';
    sum.append(el('span', 'hint', hint));
    for (const mesh of lost) {
      const li = el('li');
      li.append(el('span', 'mname', mesh));
      // 同一個零件同一行只列一次
      const seen = new Set();
      for (const r of byMesh.get(mesh) || []) {
        const k = r.part + ':' + r.line;
        if (seen.has(k)) continue;
        seen.add(k);
        const rec = state.parts.get(r.part);
        const b = el('button', 'mref', `${r.part}${r.line ? ' · ' + (rec ? rec.file.split('/').pop() + ':' : 'L') + r.line : ''}`);
        b.type = 'button';
        b.title = '跳到這個零件的 flexbodies 這一行';
        b.addEventListener('click', () => selectPart(r.part, r.line));
        li.append(b);
      }
      ul.append(li);
    }
  }

  function recolorMeshes() {
    if (!MESH.group) return;
    const sel = state.selected;
    const only = document.getElementById('v3Only').checked && sel;
    const mk = (color, opacity) => new THREE.MeshLambertMaterial({ color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide });
    if (MESH.mats) { MESH.mats.base.dispose(); MESH.mats.sel.dispose(); }
    MESH.mats = { base: mk(cssColor('--muted'), sel ? 0.12 : 0.3), sel: mk(cssColor('--accent'), 0.5) };
    MESH.group.children.forEach(m => {
      const mine = m.userData.refs.some(r => inFocus(r.part, r.line));
      m.material = mine ? MESH.mats.sel : MESH.mats.base;
      m.visible = !only || mine;
    });
    MESH.group.visible = document.getElementById('v3Mesh').checked;
  }

  ['v3Nodes', 'v3Beams', 'v3Labels', 'v3Only'].forEach(id => document.getElementById(id).addEventListener('change', recolor3D));
  document.getElementById('v3Mesh').addEventListener('change', recolorMeshes);
  document.getElementById('v3Fit').addEventListener('click', fit3D);
  document.getElementById('meshLoad').addEventListener('click', loadMeshes);

  // ---------- 3D 放大 ----------
  // 嵌在網頁裡時無法開新的作業系統視窗，所以改成「蓋滿整個畫面」，瀏覽器允許的話再進全螢幕
  const panel3d = document.getElementById('panel3d');
  const maxBtn = document.getElementById('v3Max');
  function setMax(on) {
    panel3d.classList.toggle('v3max', on);
    document.body.classList.toggle('v3max-open', on);
    maxBtn.textContent = on ? '⤡ 還原' : '⤢ 放大';
    if (on && panel3d.requestFullscreen && !document.fullscreenElement) panel3d.requestFullscreen().catch(() => { });
    if (!on && document.fullscreenElement) document.exitFullscreen().catch(() => { });
  }
  maxBtn.addEventListener('click', () => setMax(!panel3d.classList.contains('v3max')));
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && panel3d.classList.contains('v3max')) setMax(false); });
  // 使用者用 Esc 離開瀏覽器全螢幕時，一起還原
  document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && panel3d.classList.contains('v3max')) setMax(false); });
