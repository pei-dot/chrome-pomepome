(function () {
  if (document.getElementById('pomepome-container')) return;

  // ── 画像URL ───────────────────────────────────────────────────────────────
  const IMG = {
    stand:     chrome.runtime.getURL('pome_stand.png'),
    walk1:     chrome.runtime.getURL('pome_walk1.png'),
    walk2:     chrome.runtime.getURL('pome_walk2.png'),
    surprised: chrome.runtime.getURL('pome_surprised.png'),
    sleep:     chrome.runtime.getURL('pome_sleep.png'),
    jump:      chrome.runtime.getURL('pome_jump.png'),
    peek:      chrome.runtime.getURL('pome_peek.png'),
    food:      chrome.runtime.getURL('food.png'),
  };

  // ── 設定管理 ──────────────────────────────────────────────────────────────
  const DEFAULT_SETTINGS = { eatDuration: 10, activity: 'high', alwaysEat: false };
  let settings = { ...DEFAULT_SETTINGS };
  try {
    const saved = JSON.parse(localStorage.getItem('pomepome_settings') || '{}');
    settings = { ...DEFAULT_SETTINGS, ...saved };
  } catch(e) {}

  function saveSettings() {
    try { localStorage.setItem('pomepome_settings', JSON.stringify(settings)); } catch(e) {}
  }

  // 活動量による倍率
  function actSpeed()    { return { high: 1.0, medium: 0.55, low: 0.25 }[settings.activity] ?? 1.0; }
  function actDuration() { return { high: 1.0, medium: 1.8,  low: 3.2  }[settings.activity] ?? 1.0; }
  function actInterval() { return { high: 1.0, medium: 1.5,  low: 2.5  }[settings.activity] ?? 1.0; }

  // ── DOM構築（ポメラニアン） ────────────────────────────────────────────────
  const container = document.createElement('div');
  container.id = 'pomepome-container';
  container.style.cssText = `
    position: fixed !important;
    z-index: 2147483647 !important;
    pointer-events: auto !important;
    cursor: pointer !important;
    user-select: none !important;
    width: 100px;
    height: 100px;
    left: 0px;
    top: 0px;
  `;

  const img = document.createElement('img');
  img.src = IMG.stand;
  img.style.cssText = `
    width: 100% !important;
    height: 100% !important;
    object-fit: contain !important;
    display: block !important;
    transform-origin: center bottom !important;
    transition: transform 0.08s linear !important;
  `;
  img.draggable = false;
  container.appendChild(img);
  document.body.appendChild(container);

  // ── SE再生 ────────────────────────────────────────────────────────────────
  const barkAudio = new Audio(chrome.runtime.getURL('bark.mp3'));
  barkAudio.preload = 'auto';
  function playBark() {
    try { barkAudio.currentTime = 0; barkAudio.play(); } catch(e) {}
  }

  // ── 状態管理 ──────────────────────────────────────────────────────────────
  const SIZE = 100;

  function setContainerSize(s) {
    container.style.width  = s + 'px';
    container.style.height = s + 'px';
  }

  let _burrowId = 0;
  let _peekId   = 0;
  let _eatId    = 0;

  const state = {
    x: Math.random() * (window.innerWidth  - SIZE),
    y: Math.random() * (window.innerHeight - SIZE),
    vx: 0, vy: 0,
    mode: 'walk',
    flipped: false,
    modeTimer: 0,
    animFrame: 0,
    animAccum: 0,
    lastTime: performance.now(),
    surprised: false,
    sleeping: false,
    burrow: false,
    burrowPhase: 'none',
    peek: false,
    eating: false,      // 食事中フラグ
    eatPhase: 'none',   // 'moving' | 'eating' | 'none'
  };

  const initAngle = Math.random() * Math.PI * 2;
  state.vx = Math.cos(initAngle) * 1.5;
  state.vy = Math.sin(initAngle) * 1.5;

  // ── モード制御 ────────────────────────────────────────────────────────────
  function pickNewMode() {
    const r = Math.random();
    if (r < 0.05) return 'burrow';
    if (r < 0.10) return 'peek';
    if (r < 0.46) return 'run';
    if (r < 0.72) return 'walk';
    if (r < 0.86) return 'stop';
    return 'sleep';
  }

  function modeSpeed(m) {
    const base = m === 'run'  ? 4.0 + Math.random() * 4.0
               : m === 'walk' ? 0.9 + Math.random() * 1.3
               : 0;
    return base * actSpeed();
  }

  function modeFrameInterval(m) {
    const base = m === 'run' ? 90 : 220;
    return base * actInterval();
  }

  function sleepDurationMult() {
    return { high: 1.0, medium: 3.5, low: 7.0 }[settings.activity] ?? 1.0;
  }

  function modeDuration(m) {
    if (m === 'sleep') {
      // 活動量が低いほど寝続ける
      return (3000 + Math.random() * 5000) * sleepDurationMult();
    }
    const base = m === 'run'  ? 1500 + Math.random() * 3000
               : m === 'walk' ? 2000 + Math.random() * 4000
               : m === 'stop' ? 600  + Math.random() * 2000
               :                2000 + Math.random() * 4000;
    return base * actDuration();
  }

  function setMode(m) {
    state.mode     = m;
    state.modeTimer = modeDuration(m);
    state.sleeping = (m === 'sleep');
    state.burrow   = (m === 'burrow');
    state.peek     = (m === 'peek');

    if (m === 'burrow')           { startBurrow(); }
    else if (m === 'peek')        { startPeek();   }
    else if (m === 'stop' || m === 'sleep') { state.vx = 0; state.vy = 0; }
    else {
      const speed = modeSpeed(m);
      if (Math.random() < 0.35) {
        const a = Math.random() * Math.PI * 2;
        state.vx = Math.cos(a) * speed;
        state.vy = Math.sin(a) * speed;
      } else {
        const mag = Math.sqrt(state.vx ** 2 + state.vy ** 2) || 1;
        state.vx = (state.vx / mag) * speed;
        state.vy = (state.vy / mag) * speed;
      }
    }
  }

  // ── 潜り込み演出 ──────────────────────────────────────────────────────────
  function startBurrow() {
    const id = ++_burrowId;
    setContainerSize(SIZE);
    state.burrowPhase = 'dive';
    img.src = IMG.walk1;
    state.vy = 8;
    state.vx = (Math.random() - 0.5) * 4;

    const checkDive = setInterval(() => {
      if (_burrowId !== id) { clearInterval(checkDive); return; }
      if (state.y > window.innerHeight + 20) {
        clearInterval(checkDive);
        state.burrowPhase = 'hidden';
        state.vx = 0; state.vy = 0;
        state.x = SIZE + Math.random() * (window.innerWidth - SIZE * 3);
        state.y = window.innerHeight + SIZE;
        img.src = IMG.jump;
        img.style.transform = 'scaleX(1)';

        setTimeout(() => {
          if (_burrowId !== id) return;
          state.burrowPhase = 'rise';
          state.vy = -7; state.vx = 0;

          const checkRise = setInterval(() => {
            if (_burrowId !== id) { clearInterval(checkRise); return; }
            if (state.y < window.innerHeight - SIZE * 0.6) {
              clearInterval(checkRise);
              state.vy = 0;
              state.burrowPhase = 'wait';

              setTimeout(() => {
                if (_burrowId !== id) return;
                state.burrow = false;
                state.burrowPhase = 'none';
                img.style.transform = '';
                setContainerSize(SIZE);
                setMode(Math.random() < 0.5 ? 'run' : 'walk');
              }, 2000);
            }
          }, 50);
        }, 600 + Math.random() * 400);
      }
    }, 30);
  }

  // ── 横ひょっこり演出 ──────────────────────────────────────────────────────
  function startPeek() {
    const id = ++_peekId;
    setContainerSize(SIZE);
    img.src = IMG.walk1;
    const goLeft   = Math.random() < 0.5;
    const flySpeed = 9;
    state.vx = goLeft ? -flySpeed : flySpeed;
    state.vy = 0;
    img.style.transform = goLeft ? 'scaleX(1)' : 'scaleX(-1)';

    const checkDive = setInterval(() => {
      if (_peekId !== id) { clearInterval(checkDive); return; }
      const offScreen = goLeft ? state.x < -SIZE : state.x > window.innerWidth + SIZE;
      if (offScreen) {
        clearInterval(checkDive);
        state.vx = 0;
        const peekOffsetLeft  = SIZE * 0.30;
        const peekOffsetRight = SIZE * 0.20;
        if (goLeft) {
          state.x = -peekOffsetLeft;
          img.style.transform = 'scaleX(1)';
        } else {
          state.x = window.innerWidth - SIZE + peekOffsetRight;
          img.style.transform = 'scaleX(-1)';
        }
        state.y = SIZE + Math.random() * (window.innerHeight - SIZE * 3);
        img.src = IMG.peek;

        setTimeout(() => {
          if (_peekId !== id) return;
          state.vx = goLeft ? flySpeed : -flySpeed;
          const checkReturn = setInterval(() => {
            if (_peekId !== id) { clearInterval(checkReturn); return; }
            const inside = goLeft ? state.x > 0 : state.x < window.innerWidth - SIZE;
            if (inside) {
              clearInterval(checkReturn);
              state.vx = 0;
              state.peek = false;
              img.style.transform = '';
              setMode(Math.random() < 0.5 ? 'run' : 'walk');
            }
          }, 50);
        }, 1500 + Math.random() * 500);
      }
    }, 30);
  }

  // ── 食事演出 ──────────────────────────────────────────────────────────────
  function startEating() {
    const id = ++_eatId;
    state.eating    = true;
    state.eatPhase  = 'moving';
    state.surprised = false;
    state.burrow    = false;
    state.peek      = false;
    state.sleeping  = false;

    // えさの左右どちら側に立つか：現在位置がえさ中心より左なら左側へ
    const foodCenterX = foodPos.x + FOOD_SIZE / 2;
    const fromLeft    = state.x < foodCenterX;
    const overlap     = 20; // 体をボウルに少し重ねる量

    // 目標座標（えさに体を寄せた位置）
    const getTx = () => fromLeft
      ? foodPos.x - SIZE + overlap          // 左側：右端をボウル左端に重ねる
      : foodPos.x + FOOD_SIZE - overlap;    // 右側：左端をボウル右端に重ねる
    const getTy = () => foodPos.y + (FOOD_SIZE - SIZE) / 2; // えさと縦中央を揃える

    const moveInterval = setInterval(() => {
      if (_eatId !== id) { clearInterval(moveInterval); return; }

      const tx   = getTx();
      const ty   = getTy();
      const dx   = tx - state.x;
      const dy   = ty - state.y;
      const dist = Math.sqrt(dx * dx + dy * dy);

      if (dist < 8) {
        clearInterval(moveInterval);
        // 目標にスナップ
        state.x  = tx;
        state.y  = ty;
        state.vx = 0;
        state.vy = 0;
        // えさに向けて向きを固定（左側なら右向き＝flipped true、右側なら左向き＝flipped false）
        state.flipped  = fromLeft;
        state.eatPhase = 'eating';

        // 食べるモーション：walk1↔walk2 交互＋上下バウンス
        let eatFrame = 0;
        const eatAnim = setInterval(() => {
          if (_eatId !== id) { clearInterval(eatAnim); return; }
          eatFrame = (eatFrame + 1) % 4;
          const scaleX = state.flipped ? -1 : 1;
          const bob    = (eatFrame === 1 || eatFrame === 3) ? -7 : 0;
          img.src = eatFrame < 2 ? IMG.walk1 : IMG.walk2;
          img.style.transform = `scaleX(${scaleX}) translateY(${bob}px)`;
        }, 100);

        setTimeout(() => {
          if (_eatId !== id) return;
          clearInterval(eatAnim);
          state.eating   = false;
          state.eatPhase = 'none';
          img.style.transform = '';
          if (settings.alwaysEat) {
            startEating(); // ずっと食べるON → 即ループ
          } else {
            setMode(Math.random() < 0.5 ? 'walk' : 'run');
          }
        }, settings.eatDuration * 1000);

      } else {
        const speed = 4 * actSpeed();
        state.vx = (dx / dist) * speed;
        state.vy = (dy / dist) * speed;
        state.flipped = state.vx > 0;
      }
    }, 30);
  }

  // ── ビジュアル適用 ────────────────────────────────────────────────────────
  function applyFrame() {
    container.style.left = state.x + 'px';
    container.style.top  = state.y + 'px';

    if (state.surprised) return;
    if (state.burrow)    return;
    if (state.peek)      return;
    if (state.eating && state.eatPhase === 'eating') return; // 食事アニメは startEating 内で制御

    const scaleX = state.flipped ? -1 : 1;

    if (state.sleeping) {
      img.src = IMG.sleep;
      img.style.transform = `scaleX(${scaleX})`;
    } else if (state.eating && state.eatPhase === 'moving') {
      // 移動中は走り画像
      img.src = state.animFrame === 0 ? IMG.walk1 : IMG.walk2;
      img.style.transform = `scaleX(${scaleX})`;
    } else if (state.mode === 'stop') {
      img.src = IMG.stand;
      img.style.transform = `scaleX(${scaleX})`;
    } else {
      img.src = state.animFrame === 0 ? IMG.walk1 : IMG.walk2;
      img.style.transform = `scaleX(${scaleX})`;
    }
  }

  // ── メインループ ──────────────────────────────────────────────────────────
  function tick() {
    const now = performance.now();
    const dt  = Math.min(now - state.lastTime, 50);
    state.lastTime = now;

    if (!state.surprised) {
      const busy = state.burrow || state.peek || state.eating;
      if (!busy) {
        state.modeTimer -= dt;
        if (state.modeTimer <= 0) setMode(pickNewMode());
      }

      if (!state.sleeping) {
        state.x += state.vx * (dt / 16);
        state.y += state.vy * (dt / 16);

        if (!state.burrow && !state.peek && !state.eating) {
          const maxX = window.innerWidth  - SIZE;
          const maxY = window.innerHeight - SIZE;
          if (state.x < 0)    { state.x = 0;    state.vx =  Math.abs(state.vx); }
          if (state.x > maxX) { state.x = maxX; state.vx = -Math.abs(state.vx); }
          if (state.y < 0)    { state.y = 0;    state.vy =  Math.abs(state.vy); }
          if (state.y > maxY) { state.y = maxY; state.vy = -Math.abs(state.vy); }
        }

        if (!state.burrow && !state.peek && Math.abs(state.vx) > 0.1) {
          state.flipped = state.vx > 0;
        }

        state.animAccum += dt;
        if (state.animAccum >= modeFrameInterval(state.mode)) {
          state.animAccum = 0;
          state.animFrame = state.animFrame === 0 ? 1 : 0;
        }
      }
    }

    applyFrame();
    requestAnimationFrame(tick);
  }

  setMode('walk');
  requestAnimationFrame(tick);

  // ── クリック（驚き） ──────────────────────────────────────────────────────
  container.addEventListener('click', (e) => {
    e.stopPropagation();
    e.preventDefault();
    if (state.surprised || state.eating) return;

    playBark();
    state.surprised = true;
    state.vx = 0;
    state.vy = 0;
    img.src = IMG.surprised;
    img.style.transform = 'scaleX(1)';

    let shakeCount = 0;
    const shakeInterval = setInterval(() => {
      const r = (Math.random() - 0.5) * 10;
      img.style.transform = `rotate(${r}deg)`;
      if (++shakeCount > 8) {
        clearInterval(shakeInterval);
        img.style.transform = 'rotate(0deg)';
      }
    }, 60);

    setTimeout(() => {
      state.surprised = false;
      img.style.transform = '';
      setMode(Math.random() < 0.6 ? 'run' : 'walk');
    }, 1200 + Math.random() * 600);
  });

  // 設定パネルはえさの右クリックで開く（後で foodEl に設定）

  // ── えさオブジェクト ──────────────────────────────────────────────────────
  const FOOD_SIZE = 112;
  const foodPos   = {
    x: window.innerWidth  - FOOD_SIZE - 20,
    y: window.innerHeight - FOOD_SIZE - 20,
  };

  const foodEl = document.createElement('div');
  foodEl.id = 'pomepome-food';
  foodEl.style.cssText = `
    position: fixed !important;
    z-index: 2147483645 !important;
    width: ${FOOD_SIZE}px !important;
    height: ${FOOD_SIZE}px !important;
    left: ${foodPos.x}px !important;
    top:  ${foodPos.y}px !important;
    cursor: grab !important;
    pointer-events: auto !important;
    user-select: none !important;
    filter: drop-shadow(0 2px 4px rgba(0,0,0,0.3)) !important;
    transition: filter 0.15s !important;
  `;

  const foodImg = document.createElement('img');
  foodImg.src = IMG.food;
  foodImg.style.cssText = 'width:100%;height:100%;object-fit:contain;pointer-events:none;';
  foodImg.draggable = false;
  foodEl.appendChild(foodImg);
  document.body.appendChild(foodEl);

  // ドラッグ
  let dragging = false;
  let dragOffX = 0, dragOffY = 0;

  foodEl.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    dragging = true;
    dragOffX = e.clientX - foodPos.x;
    dragOffY = e.clientY - foodPos.y;
    foodEl.style.cursor = 'grabbing !important';
    clearTimeout(tooltipTimer);
    foodTooltip.style.display = 'none';
    e.stopPropagation();
  });
  document.addEventListener('mousemove', (e) => {
    if (!dragging) return;
    foodPos.x = Math.max(0, Math.min(window.innerWidth  - FOOD_SIZE, e.clientX - dragOffX));
    foodPos.y = Math.max(0, Math.min(window.innerHeight - FOOD_SIZE, e.clientY - dragOffY));
    foodEl.style.left = foodPos.x + 'px';
    foodEl.style.top  = foodPos.y + 'px';
  });
  document.addEventListener('mouseup', () => {
    dragging = false;
    foodEl.style.cursor = 'grab !important';
  });

  // ホバー時ツールチップ
  const foodTooltip = document.createElement('div');
  foodTooltip.textContent = '右クリで設定';
  foodTooltip.style.cssText = `
    position: fixed !important;
    z-index: 2147483646 !important;
    background: rgba(0,0,0,0.7) !important;
    color: white !important;
    font: 11px sans-serif !important;
    padding: 4px 8px !important;
    border-radius: 4px !important;
    pointer-events: none !important;
    display: none !important;
    white-space: nowrap !important;
  `;
  document.body.appendChild(foodTooltip);

  let tooltipTimer = null;

  foodEl.addEventListener('mouseenter', (e) => {
    if (dragging) return;
    tooltipTimer = setTimeout(() => {
      if (!dragging) {
        foodTooltip.style.left = (e.clientX + 12) + 'px';
        foodTooltip.style.top  = (e.clientY - 28) + 'px';
        foodTooltip.style.display = 'block';
      }
    }, 500);
  });
  foodEl.addEventListener('mousemove', (e) => {
    foodTooltip.style.left = (e.clientX + 12) + 'px';
    foodTooltip.style.top  = (e.clientY - 28) + 'px';
    if (dragging) foodTooltip.style.display = 'none';
  });
  foodEl.addEventListener('mouseleave', () => {
    clearTimeout(tooltipTimer);
    foodTooltip.style.display = 'none';
  });

  // 左クリックで食事開始（食事中でも上書き可）
  foodEl.addEventListener('click', (e) => {
    e.stopPropagation();
    if (state.burrow || state.peek || state.surprised) return;
    foodEl.style.filter = 'drop-shadow(0 0 8px #FFD700) brightness(1.3) !important';
    setTimeout(() => {
      foodEl.style.filter = 'drop-shadow(0 2px 4px rgba(0,0,0,0.3)) !important';
    }, 300);
    startEating(); // _eatId をインクリメントして前のセッションを無効化
  });

  // 右クリックで設定パネルを開く
  foodEl.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    e.stopPropagation();
    showSettings();
  });

  // ── 設定パネル ────────────────────────────────────────────────────────────
  const settingsPanel = document.createElement('div');
  settingsPanel.id = 'pomepome-settings';
  settingsPanel.style.cssText = `
    display: none !important;
    position: fixed !important;
    z-index: 2147483646 !important;
    top: 50% !important;
    left: 50% !important;
    transform: translate(-50%, -50%) !important;
    background: #FFF8F0 !important;
    border: 2px solid #E8A44A !important;
    border-radius: 16px !important;
    padding: 24px 28px !important;
    min-width: 280px !important;
    box-shadow: 0 8px 32px rgba(0,0,0,0.18) !important;
    font-family: 'Helvetica Neue', Arial, sans-serif !important;
    color: #3a2010 !important;
    pointer-events: auto !important;
    user-select: none !important;
  `;
  settingsPanel.innerHTML = `
    <div style="font-size:18px;font-weight:bold;margin-bottom:18px;display:flex;align-items:center;gap:8px;">
      🐾 ポメポメ設定
    </div>

    <div style="margin-bottom:16px;">
      <div style="font-size:13px;font-weight:bold;margin-bottom:8px;">🍖 えさを食べる時間</div>
      <div style="display:flex;align-items:center;gap:10px;">
        <input id="pome-eat-range" type="range" min="3" max="30" step="1" value="${settings.eatDuration}"
          style="flex:1;accent-color:#E8A44A;">
        <span id="pome-eat-label" style="font-weight:bold;min-width:36px;">${settings.eatDuration}秒</span>
      </div>
    </div>

    <div style="margin-bottom:22px;">
      <div style="font-size:13px;font-weight:bold;margin-bottom:8px;">⚡ 活動量</div>
      <div style="display:flex;gap:10px;">
        ${['high','medium','low'].map((v, i) => {
          const label = ['高','中','低'][i];
          const checked = settings.activity === v ? 'checked' : '';
          return `<label style="display:flex;align-items:center;gap:4px;cursor:pointer;font-size:14px;">
            <input type="radio" name="pome-activity" value="${v}" ${checked}
              style="accent-color:#E8A44A;"> ${label}
          </label>`;
        }).join('')}
      </div>
    </div>

    <div style="margin-bottom:18px;">
      <label style="display:flex;align-items:center;gap:8px;cursor:pointer;font-size:14px;font-weight:bold;">
        <input id="pome-always-eat" type="checkbox" ${settings.alwaysEat ? 'checked' : ''}
          style="accent-color:#E8A44A;width:16px;height:16px;">
        🍖 ずっと食べる
      </label>
    </div>

    <div style="display:flex;justify-content:flex-end;gap:8px;">
      <button id="pome-settings-save" style="
        background:#E8A44A;color:white;border:none;border-radius:8px;
        padding:8px 20px;font-size:14px;font-weight:bold;cursor:pointer;">
        保存
      </button>
      <button id="pome-settings-close" style="
        background:#ddd;color:#333;border:none;border-radius:8px;
        padding:8px 16px;font-size:14px;cursor:pointer;">
        閉じる
      </button>
    </div>
  `;
  document.body.appendChild(settingsPanel);

  function showSettings() {
    // 現在値を反映
    settingsPanel.querySelector('#pome-eat-range').value = settings.eatDuration;
    settingsPanel.querySelector('#pome-eat-label').textContent = settings.eatDuration + '秒';
    settingsPanel.querySelectorAll('[name="pome-activity"]').forEach(r => {
      r.checked = r.value === settings.activity;
    });
    settingsPanel.querySelector('#pome-always-eat').checked = settings.alwaysEat;
    settingsPanel.style.display = 'block';
  }

  settingsPanel.querySelector('#pome-eat-range').addEventListener('input', (e) => {
    settingsPanel.querySelector('#pome-eat-label').textContent = e.target.value + '秒';
  });

  settingsPanel.querySelector('#pome-settings-save').addEventListener('click', () => {
    settings.eatDuration = parseInt(settingsPanel.querySelector('#pome-eat-range').value);
    const checked = settingsPanel.querySelector('[name="pome-activity"]:checked');
    if (checked) settings.activity = checked.value;
    settings.alwaysEat = settingsPanel.querySelector('#pome-always-eat').checked;
    saveSettings();
    settingsPanel.style.display = 'none';
  });

  settingsPanel.querySelector('#pome-settings-close').addEventListener('click', () => {
    settingsPanel.style.display = 'none';
  });

  // パネル外クリックで閉じる
  document.addEventListener('click', (e) => {
    if (settingsPanel.style.display === 'block'
        && !settingsPanel.contains(e.target)
        && e.target !== container) {
      settingsPanel.style.display = 'none';
    }
  });

  // ── リサイズ対応 ──────────────────────────────────────────────────────────
  window.addEventListener('resize', () => {
    state.x = Math.min(state.x, window.innerWidth  - SIZE);
    state.y = Math.min(state.y, window.innerHeight - SIZE);
    foodPos.x = Math.min(foodPos.x, window.innerWidth  - FOOD_SIZE);
    foodPos.y = Math.min(foodPos.y, window.innerHeight - FOOD_SIZE);
    foodEl.style.left = foodPos.x + 'px';
    foodEl.style.top  = foodPos.y + 'px';
  });


})();
