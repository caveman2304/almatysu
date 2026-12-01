if (location.search.indexOf('embed') !== -1) document.body.classList.add('embed');
(function () {
  var EMBEDDED = null;
  var snap = EMBEDDED || { assets: [], sources: {}, series: {} };

  var METRIC = {
    pressure: ['Давление', 'бар', 2],
    flow: ['Расход', 'м³/ч', 0],
    chlorine: ['Остаточный хлор', 'мг/л', 2],
    turbidity: ['Мутность', 'NTU', 2],
    consumption: ['Потребление за месяц', 'м³', 0]
  };
  var TYPE_RU = { building: 'Здание', pipe: 'Трубопровод', sensor: 'Датчик / точка контроля', soil_layer: 'Слой грунта', valve: 'Задвижка', pump: 'Насос' };
  var SRC_RU = { gis: 'ГИС', scada: 'SCADA', billing: 'Биллинг', lab: 'Лаборатория' };
  var $ = function (id) { return document.getElementById(id); };
  var css = function (n) { return getComputedStyle(document.documentElement).getPropertyValue(n).trim(); };

  function h(tag, cls, text) {
    var el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text !== undefined) el.textContent = text;
    return el;
  }
  function fmt(n, d) { return Number(n).toLocaleString('ru-RU', { minimumFractionDigits: d, maximumFractionDigits: d }); }
  function when(iso) { return new Date(iso).toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'short' }); }

  /* ---------- Источники ---------- */
  function renderSources() {
    var box = $('sources');
    box.replaceChildren();
    Object.keys(SRC_RU).forEach(function (k) {
      var s = (snap.sources || {})[k];
      var card = h('div', 'src');
      card.appendChild(h('b', '', SRC_RU[k]));
      var n = h('span', 'n', s ? s.records + ' записей' : 'нет данных');
      if (s && s.rejected) { n.appendChild(h('span', 'rej', ' · отбраковано ' + s.rejected)); }
      card.appendChild(n);
      if (s) card.appendChild(h('span', 'n', 'обновлено ' + when(s.lastIngest)));
      box.appendChild(card);
    });
  }

  /* ---------- Сцена ---------- */
  var stage = $('stage');
  if (!window.THREE || !THREE.OrbitControls) {
    stage.appendChild(h('div', 'fail', 'Не удалось загрузить библиотеку 3D. Проверьте подключение к сети и обновите страницу.'));
    renderSources();
    return;
  }

  var renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.localClippingEnabled = true;
  stage.insertBefore(renderer.domElement, stage.firstChild);

  var scene = new THREE.Scene();
  var camera = new THREE.PerspectiveCamera(42, 1, 0.5, 600);
  var controls = new THREE.OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.maxPolarAngle = Math.PI * 0.62;

  scene.add(new THREE.HemisphereLight(0xffffff, 0x445555, 0.85));
  var sun = new THREE.DirectionalLight(0xffffff, 0.8);
  sun.position.set(40, 70, 50);
  scene.add(sun);

  var cutPlane = new THREE.Plane(new THREE.Vector3(0, 0, -1), 3);
  var world = new THREE.Group();
  scene.add(world);

  var pickables = [];
  var waterTextures = [];
  var scaleables = [];
  var soilMats = [];
  var labels = [];
  var selectedId = null;

  function applyTheme() {
    scene.background = new THREE.Color(css('--scene-bg') || '#dfe7e8');
  }

  function stripeTexture() {
    var c = document.createElement('canvas');
    c.width = 8; c.height = 128;
    var g = c.getContext('2d');
    g.fillStyle = 'rgba(255,255,255,0.55)';
    g.fillRect(0, 0, 8, 128);
    g.fillStyle = 'rgba(255,255,255,1)';
    g.fillRect(0, 0, 8, 40);
    var t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    return t;
  }
  var baseStripe = stripeTexture();

  function clear() {
    while (world.children.length) {
      var o = world.children.pop();
      o.traverse(function (n) {
        if (n.geometry) n.geometry.dispose();
        if (n.material) { (Array.isArray(n.material) ? n.material : [n.material]).forEach(function (m) { m.dispose(); }); }
      });
    }
    pickables = []; waterTextures = []; scaleables = []; soilMats = [];
    labels.forEach(function (l) { l.el.remove(); });
    labels = [];
  }

  function addLabel(obj, text) {
    var el = h('div', 'tag', text);
    $('labels').appendChild(el);
    labels.push({ el: el, obj: obj });
  }

  function latestVal(a, m) { return a.latest && a.latest[m] ? a.latest[m] : null; }

  function segment(a, b, radius, mat) {
    var va = new THREE.Vector3(a[0], a[1], a[2]);
    var vb = new THREE.Vector3(b[0], b[1], b[2]);
    var dir = vb.clone().sub(va);
    var len = dir.length();
    var mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, len, 24, 1, true), mat);
    mesh.position.copy(va).add(vb).multiplyScalar(0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    return { mesh: mesh, len: len };
  }

  function build() {
    clear();
    applyTheme();
    var assets = snap.assets || [];
    var sensors = assets.filter(function (a) { return a.type === 'sensor'; });
    var flows = sensors.map(function (a) { return latestVal(a, 'flow'); }).filter(Boolean);
    var pressures = sensors.map(function (a) { return latestVal(a, 'pressure'); }).filter(Boolean);
    var flowNow = flows.length ? flows[0].value : 0;
    var lowP = pressures.some(function (p) { return p.value < 2.5; });
    var waterColor = new THREE.Color(lowP ? css('--warn') : css('--water'));
    var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var buildings = [];

    assets.forEach(function (a) {
      var g = a.geometry;
      if (!g) return;

      if (a.type === 'soil_layer') {
        var w = g.extent.x[1] - g.extent.x[0];
        var d = g.extent.z[1] - g.extent.z[0];
        var t = g.bottom - g.top;
        var mat = new THREE.MeshStandardMaterial({
          color: new THREE.Color((a.props && a.props.color) || '#8a7a60'),
          transparent: true, opacity: Number($('soilOpacity').value) / 100,
          side: THREE.DoubleSide, depthWrite: false, clippingPlanes: [cutPlane]
        });
        soilMats.push(mat);
        var box = new THREE.Mesh(new THREE.BoxGeometry(w, t, d), mat);
        box.position.set((g.extent.x[0] + g.extent.x[1]) / 2, -(g.top + g.bottom) / 2, (g.extent.z[0] + g.extent.z[1]) / 2);
        box.userData = { assetId: a.id, soil: true };
        var edges = new THREE.LineSegments(new THREE.EdgesGeometry(box.geometry),
          new THREE.LineBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.25, clippingPlanes: [cutPlane] }));
        box.add(edges);
        world.add(box);
        pickables.push(box);
      }

      if (a.type === 'building') {
        var s = g.size, c = g.center;
        buildings.push({ min: [c[0] - s[0] / 2, c[2] - s[2] / 2], max: [c[0] + s[0] / 2, c[2] + s[2] / 2] });
        var grp = new THREE.Group();
        var shell = new THREE.Mesh(new THREE.BoxGeometry(s[0], s[1], s[2]),
          new THREE.MeshStandardMaterial({ color: 0xd9d4c8, roughness: 0.9, transparent: true, opacity: 0.92 }));
        shell.position.set(c[0], c[1], c[2]);
        shell.userData = { assetId: a.id };
        grp.add(shell);
        pickables.push(shell);
        var floors = (a.props && a.props.floors) || 1;
        for (var i = 0; i <= floors; i++) {
          var slab = new THREE.Mesh(new THREE.BoxGeometry(s[0] + 0.5, 0.25, s[2] + 0.5), new THREE.MeshStandardMaterial({ color: 0x6f7573 }));
          slab.position.set(c[0], c[1] - s[1] / 2 + (s[1] / floors) * i, c[2]);
          grp.add(slab);
        }
        world.add(grp);
        var cons = latestVal(a, 'consumption');
        addLabel(shell, a.name + (cons ? ' · ' + fmt(cons.value, 0) + ' м³' : ''));
      }
    });

    assets.forEach(function (a) {
      var g = a.geometry;
      if (!g) return;

      if (a.type === 'pipe' && g.kind === 'path') {
        var steel = new THREE.MeshStandardMaterial({ color: 0x8b949a, metalness: 0.5, roughness: 0.45, transparent: true, opacity: 0.55, side: THREE.DoubleSide });
        var isMain = g.radius >= 0.15;
        for (var i = 0; i < g.path.length - 1; i++) {
          var outer = segment(g.path[i], g.path[i + 1], g.radius, steel);
          outer.mesh.userData = { assetId: a.id };
          scaleables.push(outer.mesh);
          world.add(outer.mesh);
          pickables.push(outer.mesh);

          var tex = baseStripe.clone();
          tex.needsUpdate = true;
          tex.repeat.set(1, Math.max(1, outer.len / 2.5));
          waterTextures.push({ tex: tex, speed: reduce ? 0 : (isMain ? flowNow : flowNow * 0.3) / 400 });
          var wmat = new THREE.MeshBasicMaterial({ map: tex, color: waterColor, transparent: true, opacity: 0.95, side: THREE.DoubleSide });
          var inner = segment(g.path[i], g.path[i + 1], g.radius * 0.82, wmat);
          scaleables.push(inner.mesh);
          world.add(inner.mesh);
        }
        // Стояк: если труба заканчивается под зданием, показываем подъём к вводу.
        var end = g.path[g.path.length - 1];
        buildings.forEach(function (b) {
          if (end[0] >= b.min[0] - 0.6 && end[0] <= b.max[0] + 0.6 && end[2] >= b.min[1] - 0.6 && end[2] <= b.max[1] + 0.6) {
            var riser = segment([end[0], end[1], end[2]], [end[0], 1.2, end[2]], g.radius, steel);
            scaleables.push(riser.mesh);
            world.add(riser.mesh);
          }
        });
      }

      if (a.type === 'sensor' && g.kind === 'point') {
        var bad = Object.keys(a.latest || {}).some(function (k) { return a.latest[k] && a.latest[k].quality !== 'good'; });
        var has = Object.keys(a.latest || {}).length > 0;
        var col = !has ? 0x8a9a96 : (bad ? new THREE.Color(css('--warn')) : new THREE.Color(css('--good')));
        var ball = new THREE.Mesh(new THREE.SphereGeometry(0.9, 20, 16), new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.35 }));
        ball.position.set(g.position[0], g.position[1], g.position[2]);
        ball.userData = { assetId: a.id };
        world.add(ball);
        pickables.push(ball);
        var first = (a.props && a.props.measures || []).map(function (m) { return latestVal(a, m); }).filter(Boolean)[0];
        var m0 = first ? METRIC[first.metric] : null;
        addLabel(ball, m0 ? fmt(first.value, m0[2]) + ' ' + m0[1] : a.name);
      }
    });

    applyScale();
    applyCut();
    highlight();
  }

  function applyScale() {
    var k = Number($('pipeScale').value);
    $('pipeScaleVal').textContent = String(k);
    scaleables.forEach(function (m) { m.scale.set(k, 1, k); });
  }
  function applyCut() { cutPlane.constant = Number($('cut').value); }
  function highlight() {
    pickables.forEach(function (m) {
      if (!m.material || !m.material.emissive || m.userData.soil) return;
      m.material.emissiveIntensity = m.userData.assetId === selectedId ? 0.9 : 0.35;
    });
  }

  /* ---------- Панель актива ---------- */
  function spark(points) {
    var NS = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', 'spark');
    svg.setAttribute('viewBox', '0 0 120 30');
    svg.setAttribute('preserveAspectRatio', 'none');
    if (points.length < 2) return svg;
    var vs = points.map(function (p) { return p.value; });
    var lo = Math.min.apply(null, vs), hi = Math.max.apply(null, vs);
    var span = hi - lo || 1;
    var xy = points.map(function (p, i) { return [4 + (i / (points.length - 1)) * 112, 26 - ((p.value - lo) / span) * 22]; });
    var line = document.createElementNS(NS, 'polyline');
    line.setAttribute('points', xy.map(function (q) { return q[0].toFixed(1) + ',' + q[1].toFixed(1); }).join(' '));
    line.setAttribute('fill', 'none');
    line.setAttribute('stroke', css('--water'));
    line.setAttribute('stroke-width', '1.5');
    line.setAttribute('vector-effect', 'non-scaling-stroke');
    svg.appendChild(line);
    var last = xy[xy.length - 1];
    var dot = document.createElementNS(NS, 'circle');
    dot.setAttribute('cx', last[0]); dot.setAttribute('cy', last[1]); dot.setAttribute('r', '2.5');
    dot.setAttribute('fill', css('--water'));
    svg.appendChild(dot);
    return svg;
  }

  function renderInfo() {
    var box = $('info');
    box.replaceChildren();
    var a = (snap.assets || []).filter(function (x) { return x.id === selectedId; })[0];
    if (!a) {
      box.appendChild(h('h2', '', 'Выберите объект'));
      box.appendChild(h('p', 'kind', 'здание · труба · датчик · грунт'));
      box.appendChild(h('p', 'note', 'Здесь появятся реквизиты из ГИС, телеметрия SCADA, потребление из биллинга и пробы лаборатории для выбранного объекта.'));
      return;
    }
    box.appendChild(h('h2', '', a.name));
    box.appendChild(h('p', 'kind', (TYPE_RU[a.type] || a.type) + ' · ' + a.id));
    var chips = h('div', 'chips');
    (a.sources || []).forEach(function (s) { chips.appendChild(h('span', 'chip', SRC_RU[s] || s)); });
    box.appendChild(chips);

    var P = a.props || {};
    var rows = [];
    if (a.type === 'pipe') rows = [['Диаметр', P.diameter_mm + ' мм'], ['Материал', P.material], ['Заглубление', fmt(P.depth_m, 1) + ' м'], ['Год укладки', P.year]];
    if (a.type === 'building') rows = [['Этажей', P.floors], ['Адрес', P.address]];
    if (a.type === 'soil_layer') rows = [['Грунт', P.soil]];
    if (a.geometry && a.geometry.kind === 'layer') rows.push(['Глубина', fmt(a.geometry.top, 1) + ' – ' + fmt(a.geometry.bottom, 1) + ' м']);
    var dl = h('dl');
    rows.forEach(function (r) { dl.appendChild(h('dt', '', r[0])); dl.appendChild(h('dd', '', String(r[1]))); });
    if (rows.length) box.appendChild(dl);

    Object.keys(a.latest || {}).forEach(function (m) {
      var r = a.latest[m];
      var meta = METRIC[m] || [m, r.unit, 2];
      var wrap = h('div', 'metric');
      var row = h('div', 'row');
      row.appendChild(h('span', '', meta[0]));
      var v = h('span', 'val', fmt(r.value, meta[2]) + ' ');
      v.appendChild(h('small', '', meta[1]));
      if (r.quality !== 'good') v.appendChild(h('span', 'pill', 'проверить'));
      row.appendChild(v);
      wrap.appendChild(row);
      wrap.appendChild(h('div', 'meta', (SRC_RU[r.source] || r.source) + ' · ' + when(r.ts)));
      var hist = (snap.series || {})[a.id + '|' + m] || [];
      if (hist.length > 1) wrap.appendChild(spark(hist));
      box.appendChild(wrap);
    });
    if (!Object.keys(a.latest || {}).length) box.appendChild(h('p', 'note', 'Показаний по этому объекту пока нет.'));
  }

  function select(id) { selectedId = id; highlight(); renderInfo(); }

  /* ---------- Выбор мышью ---------- */
  var ray = new THREE.Raycaster();
  var down = null;
  renderer.domElement.addEventListener('pointerdown', function (e) { down = [e.clientX, e.clientY]; });
  renderer.domElement.addEventListener('pointerup', function (e) {
    if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return;
    var r = renderer.domElement.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
    var hits = ray.intersectObjects(pickables, false).filter(function (x) {
      return !x.object.userData.soil || x.point.z <= cutPlane.constant;
    });
    var solid = hits.filter(function (x) { return !x.object.userData.soil; })[0];
    var hit = solid || hits[0];
    select(hit ? hit.object.userData.assetId : null);
  });

  /* ---------- Размер, подписи, цикл ---------- */
  function resize() {
    var w = stage.clientWidth, hgt = stage.clientHeight;
    renderer.setSize(w, hgt, false);
    camera.aspect = w / hgt;
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(stage);

  var v3 = new THREE.Vector3();
  function placeLabels() {
    var w = stage.clientWidth, hgt = stage.clientHeight;
    labels.forEach(function (l) {
      l.obj.getWorldPosition(v3);
      v3.project(camera);
      var visible = v3.z < 1;
      l.el.hidden = !visible;
      if (visible) {
        l.el.style.left = ((v3.x * 0.5 + 0.5) * w) + 'px';
        l.el.style.top = ((-v3.y * 0.5 + 0.5) * hgt) + 'px';
      }
    });
  }

  var last = performance.now();
  function frame(now) {
    var dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    waterTextures.forEach(function (w) { w.tex.offset.y -= w.speed * dt; });
    controls.update();
    renderer.render(scene, camera);
    placeLabels();
    requestAnimationFrame(frame);
  }

  function view(pos, target) {
    camera.position.set(pos[0], pos[1], pos[2]);
    controls.target.set(target[0], target[1], target[2]);
    controls.update();
  }
  $('viewOverview').addEventListener('click', function () { view([62, 30, 62], [0, -2, -4]); });
  $('viewSide').addEventListener('click', function () { $('cut').value = 4; applyCut(); view([0, -2.5, 78], [0, -2.5, 0]); });
  $('cut').addEventListener('input', applyCut);
  $('pipeScale').addEventListener('input', applyScale);
  $('soilOpacity').addEventListener('input', function () {
    var o = Number(this.value) / 100;
    soilMats.forEach(function (m) { m.opacity = o; });
  });

  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', function () { applyTheme(); build(); });
  new MutationObserver(function () { applyTheme(); build(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

  /* ---------- Данные ---------- */
  function apply(next) { snap = next; renderSources(); build(); renderInfo(); }

  apply(EMBEDDED || { assets: [], sources: {}, series: {} });
  resize();
  view([62, 30, 62], [0, -2, -4]);
  requestAnimationFrame(frame);

  // Режим «живых» данных: страница открыта как …#live с хаба, который отдаёт /api/snapshot.
  if (/^https?:$/.test(location.protocol)) {
    var lastAssets = '';
    var poll = function () {
      fetch('/api/snapshot').then(function (r) { return r.ok ? r.json() : null; })
        .then(function (j) {
          if (!j) return;
          var key = JSON.stringify(j.assets);
          if (key !== lastAssets) { lastAssets = key; apply(j); }
        }).catch(function () {});
    };
    poll();
    setInterval(poll, 15000);
  }
})();
