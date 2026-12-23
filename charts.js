/* Biểu đồ vẽ bằng HTML và SVG, không dùng thư viện ngoài. */
(function (root) {
  'use strict';
  const NS = 'http://www.w3.org/2000/svg';
  const LINE_COLORS = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac'];
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const svg = (tag, attrs, text) => { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); if (text != null) e.textContent = text; return e; };
  const vi = (n, d) => n.toFixed(d).replace('.', ',');

  /* Chú giải khi rê chuột, chạm hoặc chuyển tới bằng bàn phím */
  let box;
  function showTip(x, y, lines) {
    if (!box) { box = el('div', 'tip'); document.body.append(box); }
    box.replaceChildren(...lines.map((l, i) => el('div', i ? '' : 'h', l)));
    box.hidden = false;
    const w = box.offsetWidth, hgt = box.offsetHeight;
    box.style.left = Math.max(8, Math.min(innerWidth - w - 8, x - w / 2)) + 'px';
    box.style.top = (y - hgt - 12 < 8 ? y + 18 : y - hgt - 12) + 'px';
  }
  const hideTip = () => { if (box) box.hidden = true; };
  addEventListener('hashchange', hideTip);
  addEventListener('scroll', hideTip, { passive: true });
  function tip(e, lines) {
    e.addEventListener('pointermove', ev => showTip(ev.clientX, ev.clientY, lines));
    e.addEventListener('pointerleave', hideTip);
    e.addEventListener('focus', () => { const r = e.getBoundingClientRect(); showTip(r.left + r.width / 2, r.top, lines); });
    e.addEventListener('blur', hideTip);
    return e;
  }

  /** Thanh ngang xếp chồng 100%. rows: [{name, parts:[{label, n, color, dark}], side, total}] */
  function stack(rows, onPick) {
    const wrap = el('div', 'c-stack');
    rows.forEach(r => {
      const sum = r.parts.reduce((a, p) => a + p.n, 0), bar = el('div', 'c-bar');
      r.parts.forEach((p, i) => {
        if (!p.n) return;
        const share = p.n / sum, b = tip(el('button', 'c-seg', share >= 0.045 ? p.n : ''), [r.name, p.label + ': ' + p.n + ' học viên (' + Math.round(share * 100) + '%)']);
        b.type = 'button';
        b.style.cssText = `flex:${p.n} 1 0;background:${p.color};color:${p.dark ? '#fff' : '#111'}`;
        b.setAttribute('aria-label', `${r.name}, ${p.label}: ${p.n} học viên. Xem danh sách`);
        b.addEventListener('click', () => { hideTip(); onPick(r, i); });
        bar.append(b);
      });
      if (!sum) bar.append(el('span', 'sub', 'Chưa có điểm'));
      wrap.append(el('div', r.total ? 'c-name all' : 'c-name', r.name), el('div', 'c-side', r.side), bar);
    });
    return wrap;
  }

  /** Cột đứng. items: [{label, n, color, tip, axis}] ; axis=false thì ẩn nhãn trục cho đỡ dày */
  function columns(items, label) {
    const top = Math.max(1, ...items.map(i => i.n)), wrap = el('div', 'c-cols');
    wrap.setAttribute('role', 'group');
    wrap.setAttribute('aria-label', label);
    items.forEach(i => {
      const c = tip(el('div', 'c-col'), i.tip);
      c.tabIndex = 0;
      c.setAttribute('role', 'img');
      c.setAttribute('aria-label', i.tip.join(', '));
      const plot = el('div', 'c-plot'), bar = el('i');
      bar.style.cssText = `height:${i.n / top * 100}%;background:${i.color}`;
      if (i.n) plot.append(el('b', '', i.n), bar);
      c.append(plot, el('span', '', i.axis === false ? '\u00a0' : String(i.label).replace('–', '\u2060–\u2060')));
      wrap.append(c);
    });
    return wrap;
  }

  /** Đường theo học kỳ. series: [{name, values:[số hoặc null]}]. Quá 5 lớp thì vẽ xám, rê vào để làm nổi. */
  function lines(ticks, series, label, max) {
    const many = series.length > LINE_COLORS.length, color = i => many ? '#a9ae9f' : LINE_COLORS[i];
    const wrap = el('div', 'c-lines'), all = series.flatMap(s => s.values).filter(v => v != null);
    if (!all.length) return el('p', 'empty', 'Chưa có điểm.');
    const lo = Math.max(0, Math.floor((Math.min(...all) - 0.1) * 2) / 2), hi = Math.min(max, Math.max(lo + 1, Math.ceil((Math.max(...all) + 0.05) * 2) / 2)), step = hi - lo > 3 ? 1 : 0.5;
    if (series.length > 1 && !many) {
      const key = el('p', 'key line');
      series.forEach((s, i) => { const k = el('span', '', s.name); k.style.setProperty('--c', color(i)); key.append(k); });
      wrap.append(key);
    }
    const holder = el('div');
    wrap.append(holder);
    function draw() {
      const W = holder.clientWidth;
      if (!W) return;
      const H = 230, L = 34, R = 44, T = 14, B = 30, x = i => ticks.length === 1 ? (L + W - R) / 2 : L + 14 + i * (W - L - R - 28) / (ticks.length - 1), y = v => T + (hi - v) / (hi - lo) * (H - T - B);
      const s = svg('svg', { width: W, height: H, role: 'img', 'aria-label': label });
      for (let v = lo; v <= hi + 1e-9; v += step) {
        s.append(svg('line', { x1: L, x2: W - R, y1: y(v), y2: y(v), class: 'grid' }), svg('text', { x: L - 8, y: y(v) + 4, 'text-anchor': 'end' }, vi(v, 1)));
      }
      ticks.forEach((t, i) => s.append(svg('text', { x: x(i), y: H - 8, 'text-anchor': 'middle' }, W < 420 && ticks.length > 5 && i % 2 ? '' : t)));
      const guide = svg('line', { y1: T, y2: H - B, class: 'guide', visibility: 'hidden' });
      s.append(guide);
      const ends = [];
      series.forEach((r, i) => {
        const pts = r.values.map((v, k) => v == null ? null : [x(k), y(v), v]).filter(Boolean);
        if (!pts.length) return;
        s.append(svg('path', { d: 'M' + pts.map(p => p[0] + ' ' + p[1]).join('L'), fill: 'none', stroke: color(i), 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
        pts.forEach(p => s.append(svg('circle', { cx: p[0], cy: p[1], r: 4.5, fill: color(i), stroke: '#fff', 'stroke-width': 2 })));
        ends.push(pts[pts.length - 1]);
      });
      // Chỉ ghi số ở cuối đường khi các đầu mút không đè lên nhau
      ends.sort((a, b) => a[1] - b[1]);
      if (!many) ends.forEach((p, i) => { if (!i || p[1] - ends[i - 1][1] > 15) s.append(svg('text', { x: p[0] + 10, y: p[1] + 5, class: 'val' }, vi(p[2], 2))); });
      const near = ev => { const px = ev.clientX - s.getBoundingClientRect().left; return ticks.map((_, i) => i).reduce((a, i) => Math.abs(x(i) - px) < Math.abs(x(a) - px) ? i : a, 0); };
      s.addEventListener('pointermove', ev => {
        const i = near(ev), rows = series.map(r => [r.name, r.values[i]]).filter(r => r[1] != null).sort((a, b) => b[1] - a[1]);
        guide.setAttribute('x1', x(i));
        guide.setAttribute('x2', x(i));
        guide.setAttribute('visibility', 'visible');
        showTip(ev.clientX, ev.clientY, [ticks[i], ...rows.map(r => r[0] + ': ' + vi(r[1], 2))]);
      });
      s.addEventListener('pointerleave', () => { guide.setAttribute('visibility', 'hidden'); hideTip(); });
      holder.replaceChildren(s);
    }
    new ResizeObserver(draw).observe(holder);
    return wrap;
  }

  /** Thanh ngang đơn. items: [{name: Node|string, value, share, tip}] */
  function bars(items, color) {
    const ul = el('ul', 'bars');
    items.forEach(i => {
      const li = tip(el('li'), i.tip), name = el('span'), b = el('div', 'b'), fill = el('i');
      name.append(i.name);
      fill.style.cssText = `width:${i.share * 100}%;background:${color}`;
      b.append(fill);
      li.append(name, el('span', 'n', i.value), b);
      ul.append(li);
    });
    return ul;
  }

  root.Charts = { stack, columns, lines, bars };
})(window);
