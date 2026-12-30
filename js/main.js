  // ---------- 啟動：放在最後，這時所有檔案的函式都載入了 ----------
  for (const [p, t] of Object.entries(DEMO)) addFile(p, t);
  fillPcSelect();
  renderTree();

  // ---------- 啟動 3D（失敗時說明原因，不影響零件樹） ----------
  const THREE_FILES = [
    ['build/three.min.js', () => typeof THREE !== 'undefined'],
    ['examples/js/controls/OrbitControls.js', () => THREE.OrbitControls],
    ['examples/js/loaders/ColladaLoader.js', () => THREE.ColladaLoader],
    ['examples/js/lines/LineSegmentsGeometry.js', () => THREE.LineSegmentsGeometry],
    ['examples/js/lines/LineMaterial.js', () => THREE.LineMaterial],
    ['examples/js/lines/LineSegments2.js', () => THREE.LineSegments2],
  ];
  function show3DError(msg, canRetry = true) {
    document.getElementById('v3ErrorText').textContent = msg;
    document.getElementById('v3Retry').hidden = !canRetry;
    document.getElementById('v3Error').hidden = !msg;
  }
  const loadScript = src => new Promise((ok, fail) => {
    const s = document.createElement('script');
    s.src = src; s.onload = ok; s.onerror = () => { s.remove(); fail(new Error(src)); };
    document.head.append(s);
  });
  async function start3D() {
    if (V3) return;
    show3DError('');
    // jsdelivr 沒載到的檔案，改從備用的 unpkg 補
    try {
      for (const [file, ready] of THREE_FILES) if (!ready()) await loadScript('https://unpkg.com/three@0.128.0/' + file);
    } catch (e) {
      show3DError('3D 函式庫（three.js）下載失敗。\n請檢查網路，或確認擋廣告、防火牆沒有擋掉 cdn.jsdelivr.net 和 unpkg.com，再按重試。');
      return;
    }
    try { init3D(); } catch (e) {
      console.error(e);
      show3DError(/WebGL/i.test(e.message)
        ? '瀏覽器無法建立 3D 畫面（WebGL）。\n請到瀏覽器設定開啟「圖形加速／硬體加速」，然後完全關閉瀏覽器再重開。'
        : `3D 檢視啟動失敗：${e.message}`);
    }
  }
  document.getElementById('v3Retry').addEventListener('click', start3D);
  start3D();
  restoreCache();

  // ---------- 左右分割線 ----------
  (function () {
    const main = document.querySelector('.main');
    const bar = document.getElementById('splitter');
    const DEFAULT = 55;
    const setSplit = pct => {
      pct = Math.min(80, Math.max(20, pct));
      main.style.setProperty('--split', pct + '%');
      bar.setAttribute('aria-valuenow', Math.round(pct));
      try { localStorage.setItem('slotTreeSplit', pct); } catch (e) { }
      return pct;
    };
    let cur = DEFAULT;
    try { const s = parseFloat(localStorage.getItem('slotTreeSplit')); if (s) cur = s; } catch (e) { }
    cur = setSplit(cur);
    bar.addEventListener('pointerdown', e => {
      e.preventDefault();
      bar.setPointerCapture(e.pointerId);
      bar.classList.add('drag'); document.body.classList.add('resizing');
      const rect = main.getBoundingClientRect();
      const move = ev => { cur = setSplit((ev.clientX - rect.left) / rect.width * 100); };
      const up = () => {
        bar.classList.remove('drag'); document.body.classList.remove('resizing');
        bar.removeEventListener('pointermove', move); bar.removeEventListener('pointerup', up); bar.removeEventListener('pointercancel', up);
      };
      bar.addEventListener('pointermove', move); bar.addEventListener('pointerup', up); bar.addEventListener('pointercancel', up);
    });
    bar.addEventListener('dblclick', () => { cur = setSplit(DEFAULT); });
    bar.addEventListener('keydown', e => {
      if (e.key === 'ArrowLeft') { cur = setSplit(cur - 2); e.preventDefault(); }
      if (e.key === 'ArrowRight') { cur = setSplit(cur + 2); e.preventDefault(); }
    });
  })();
