/* Giao diện Sổ học viên. Quyền xem do máy chủ quyết định, trang này chỉ hiển thị dữ liệu nhận được. */
(function () {
  'use strict';
  const { RANKS, SCALE, clean, plain, round2, rankOf, fromTen, term, summarize, average, needed } = window.Calc;
  const XLSX_URL = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js';
  const XLSX_SRI = 'sha512-r22gChDnGvBylk90+2e/ycr3RVrDi8DIOkIGNhJlKfuyQM4tIRAI062MaV8sfjQKYVGjOBaZBOA87z+IhZE9DA==';
  const app = document.getElementById('app');
  const ADMIN = 'Quản trị viên', LEADER = 'Lớp trưởng';

  /* ---------- Tiện ích ---------- */
  // Mọi chữ đều đưa vào dạng văn bản, không ghép HTML, để dữ liệu nhập vào không chạy được thành mã
  function h(tag, props, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else if (k === 'class') e.className = v;
      else if (k === 'style') Object.entries(v).forEach(([a, b]) => e.style.setProperty(a, b));
      else if (k === 'value') e.value = v;
      else e.setAttribute(k, v === true ? '' : v);
    }
    e.append(...kids.flat(Infinity).filter(x => x != null && x !== false));
    return e;
  }
  const num = (n, d = 2) => n == null ? '–' : round2(n).toFixed(d).replace('.', ',');
  const mark = n => n === '' || n == null ? '–' : String(n).replace('.', ',');
  const pct = (a, b) => b ? Math.round(a / b * 100) + '%' : '–';
  const store = {
    get(k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { v == null ? sessionStorage.removeItem(k) : sessionStorage.setItem(k, v); } catch (e) {} }
  };
  let toastTimer;
  function toast(text) {
    clearTimeout(toastTimer);
    document.getElementById('toast').textContent = text;
    toastTimer = setTimeout(() => { document.getElementById('toast').textContent = ''; }, 5000);
  }
  const table = (heads, rows, cls) => h('div', { class: 'scroll' }, h('table', { class: cls },
    h('thead', {}, h('tr', {}, heads.map(x => { const [t, c] = [].concat(x); return h('th', { class: c, scope: 'col' }, t); }))), h('tbody', {}, rows)));
  const td = (c, ...k) => h('td', { class: c }, ...k);
  const letterClass = l => l ? l.replace('+', 'p') : 'none';
  const LETTER_COLOR = { A: '--g1', B: '--g2', C: '--g3', D: '--g5', F: '--g6' };
  const debtText = s => s.sum.debtTc || (s.sum.debts.length ? 'Điều kiện' : '0');
  const letterTag = l => l ? h('span', { class: 'letter', style: { '--c': 'var(' + LETTER_COLOR[l[0]] + ')' } }, l) : h('span', { class: 'sub' }, 'Chưa có');

  /* ---------- Gọi máy chủ ---------- */
  let token = store.get('token'), db = null;
  async function call(action, body) {
    let data;
    try {
      const res = await fetch(window.API_URL, {
        method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ action, token, ...body })
      });
      data = await res.json();
    } catch (e) {
      throw new Error('Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.');
    }
    if (data.status === 'success') return data;
    if (data.code === 'AUTH') { signOut(data.message); }
    const err = new Error(data.message);
    err.code = data.code;
    throw err;
  }
  function setToken(t) { token = t; store.set('token', t); }
  function signOut(message) {
    setToken(null);
    db = null;
    document.querySelectorAll('dialog').forEach(d => d.remove());
    history.replaceState(null, '', location.pathname);
    loginView(message);
  }

  /** Chuyển dữ liệu thô thành danh sách học viên kèm phần tổng hợp. */
  function take(data) {
    const byId = new Map();
    const students = data.students.map(r => {
      const info = {};
      data.headers.forEach((x, i) => { info[x] = r[i]; });
      const s = { id: info['Mã SV'], name: info['Họ và tên'], cls: info['Lớp'] || 'Chưa xếp lớp', info, grades: [] };
      byId.set(s.id.toLowerCase(), s);
      return s;
    });
    data.grades.forEach(g => {
      const s = byId.get(g[0].trim().toLowerCase());
      if (s) s.grades.push({ sem: g[1], course: g[2], tc: Number(g[3]) || 0, ten: g[4], four: g[5], letter: g[6] });
    });
    const last = n => plain(n).split(' ').pop();
    students.forEach(s => { s.sum = summarize(s.grades); });
    students.sort((a, b) => a.cls.localeCompare(b.cls, 'vi') || last(a.name).localeCompare(last(b.name), 'vi') || a.name.localeCompare(b.name, 'vi'));
    const terms = [...new Map(students.flatMap(s => s.sum.terms).map(t => [t.name, t])).values()].sort((a, b) => a.order - b.order);
    const years = [...new Map(students.flatMap(s => s.sum.years).map(y => [y.key, y])).values()].sort((a, b) => a.key.localeCompare(b.key));
    db = { role: data.role, user: data.user, name: data.name, headers: data.headers, students, byId, terms, years, classes: [...new Set(students.map(s => s.cls))], accounts: data.accounts || {} };
  }
  async function refresh() { take(await call('data')); }

  /* ---------- Đăng nhập ---------- */
  function passField(label, name, auto) {
    const input = h('input', { type: 'password', name, required: true, autocomplete: auto });
    const b = h('button', { type: 'button', onclick: () => { const show = input.type === 'password'; input.type = show ? 'text' : 'password'; b.textContent = show ? 'Ẩn' : 'Hiện'; } }, 'Hiện');
    return h('label', { class: 'f' }, h('span', {}, label), h('span', { class: 'pass' }, input, b));
  }
  function submitting(form, fn) {
    form.addEventListener('submit', async e => {
      e.preventDefault();
      const b = form.querySelector('[type=submit]'), err = form.querySelector('.err'), old = b.textContent;
      b.disabled = true;
      b.textContent = 'Đang xử lý';
      err.textContent = '';
      try { await fn(Object.fromEntries(new FormData(form))); } catch (x) { err.textContent = x.message; }
      b.disabled = false;
      b.textContent = old;
    });
    return form;
  }
  function loginView(message) {
    const form = submitting(h('form', {},
      h('h1', {}, 'Sổ học viên'),
      h('label', { class: 'f' }, h('span', {}, 'Tên đăng nhập'), h('input', { name: 'user', required: true, autocomplete: 'username', autocapitalize: 'none', spellcheck: 'false', placeholder: 'Mã số của bạn' })),
      passField('Mật khẩu', 'pass', 'current-password'),
      h('p', { class: 'err', role: 'alert' }, message || ''),
      h('button', { class: 'btn main', type: 'submit' }, 'Đăng nhập'),
      h('p', { class: 'sub' }, 'Quên mật khẩu thì liên hệ quản trị viên để được cấp lại.')
    ), async v => {
      const r = await call('login', { user: v.user.trim(), pass: v.pass });
      setToken(r.token);
      if (r.mustChange) return passwordView(v.pass);
      waiting();
      await start();
    });
    app.replaceChildren(h('div', { class: 'login' }, form, h('div', { class: 'side' }, h('p', {}, 'Tra cứu thông tin, bảng điểm và số tín chỉ còn nợ.'))));
  }
  function changeForm(current, done) {
    return submitting(h('form', {},
      current ? null : passField('Mật khẩu hiện tại', 'current', 'current-password'),
      passField('Mật khẩu mới, ít nhất 8 ký tự', 'next', 'new-password'),
      passField('Nhập lại mật khẩu mới', 'again', 'new-password'),
      h('p', { class: 'err', role: 'alert' }),
      h('div', { class: 'tools' }, h('button', { class: 'btn main', type: 'submit' }, 'Đổi mật khẩu'))
    ), async v => {
      if (v.next !== v.again) throw new Error('Hai lần nhập mật khẩu mới không giống nhau.');
      setToken((await call('changePassword', { current: current || v.current, next: v.next })).token);
      await done();
    });
  }
  function passwordView(current) {
    const form = changeForm(current, async () => { waiting(); await start(); toast('Đã đổi mật khẩu.'); });
    form.prepend(h('h1', {}, 'Đặt mật khẩu riêng'), h('p', { class: 'lead' }, 'Mật khẩu được cấp chỉ dùng cho lần đăng nhập đầu tiên.'));
    app.replaceChildren(h('div', { class: 'login' }, form, h('div', { class: 'side' })));
  }
  const waiting = () => app.replaceChildren(h('p', { class: 'wait' }, 'Đang tải dữ liệu'));

  function dialog(title, ...body) {
    const d = h('dialog', { onclose: () => d.remove() }, h('h2', {}, title), ...body);
    document.body.append(d);
    d.showModal();
    return d;
  }

  /* ---------- Khung trang và điều hướng ---------- */
  const path = () => decodeURI(location.hash.slice(2)).split('/').filter(Boolean);
  const go = p => { location.hash = '#/' + p; };
  const studentPath = s => '#/hoc-vien/' + encodeURIComponent(s.id);
  let filters = {};

  function menu() {
    if (db.role === ADMIN) return [['tong-quan', 'Tổng quan'], ['hoc-vien', 'Học viên'], ['theo-doi', 'Trượt và thi lại'], ['mon-hoc', 'Môn học'], ['nhap-du-lieu', 'Nhập dữ liệu'], ['tai-khoan', 'Tài khoản']];
    if (db.role === LEADER) return [['tong-quan', 'Tổng quan lớp'], ['hoc-vien', 'Học viên'], ['theo-doi', 'Trượt và thi lại'], ['mon-hoc', 'Môn học'], ['cua-toi', 'Của tôi']];
    return [['cua-toi', 'Thông tin'], ['bang-diem', 'Bảng điểm']];
  }
  function render() {
    if (!db) return;
    const [page, id, sub] = path(), items = menu();
    const now = items.some(m => m[0] === page) ? page : items[0][0];
    const self = db.byId.get(db.user);
    const views = {
      'tong-quan': overview, 'hoc-vien': () => id ? studentView(db.byId.get(id.toLowerCase()), sub) : listView(),
      'theo-doi': watchView, 'mon-hoc': courseView, 'nhap-du-lieu': importView, 'tai-khoan': accountView,
      'cua-toi': () => studentView(self, id), 'bang-diem': () => studentView(self, 'bang-diem')
    };
    const view = h('main', { class: 'view' });
    view.append(...[].concat(views[now]()).filter(Boolean));
    app.replaceChildren(
      h('header', { class: 'bar' }, h('div', { class: 'in' },
        h('a', { class: 'brand', href: '#/' }, 'Sổ học viên'),
        h('nav', { class: 'nav' }, items.map(([k, t]) => h('a', { href: '#/' + k, 'aria-current': k === now && 'page' }, t))),
        h('div', { class: 'who' }, h('span', { class: 'nm' }, db.name),
          h('button', { onclick: () => { const d = dialog('Đổi mật khẩu', changeForm(null, async () => { d.close(); toast('Đã đổi mật khẩu.'); })); } }, 'Đổi mật khẩu'),
          h('button', { onclick: () => signOut() }, 'Đăng xuất')))),
      view);
    app.querySelector('.nav [aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'center' });
  }
  window.addEventListener('hashchange', () => { render(); scrollTo(0, 0); });
  async function start() {
    try { await refresh(); render(); } catch (e) {
      if (e.code === 'AUTH') return;
      if (e.code === 'MUST_CHANGE') return signOut('Hãy đăng nhập lại để đặt mật khẩu mới.');
      app.replaceChildren(h('div', { class: 'wait' }, h('p', { class: 'err' }, e.message), h('p', {}, h('button', { class: 'btn', onclick: () => { waiting(); start(); } }, 'Thử lại'), ' ', h('button', { class: 'link', onclick: () => signOut() }, 'Đăng xuất'))));
    }
  }

  /* ---------- Thành phần dùng lại ---------- */
  function strip(s, big) {
    const label = s.sum.courses.length + ' môn, ' + s.sum.debts.length + ' môn đang nợ';
    return h('div', { class: big ? 'strip big' : 'strip', role: 'img', 'aria-label': 'Dải điểm: ' + label },
      s.sum.terms.map(t => h('span', { 'data-t': t.short, class: t.list.length < 7 && 'few' }, t.list.map(g => h('i', { class: letterClass(g.letter), title: g.course + ': ' + (g.letter ? mark(g.ten) + ' (' + g.letter + ')' : 'chưa có điểm') })))));
  }
  const stripKey = () => h('p', { class: 'key' }, [['A', '--g1'], ['B', '--g2'], ['C', '--g3'], ['D', '--g5'], ['F, trượt', '--g6']].map(([t, c]) => h('span', { style: { '--c': 'var(' + c + ')' } }, t)));
  const RANK_COLOR = ['--g1', '--g2', '--g3', '--g4', '--g5', '--g6'];
  function select(options, value, onchange, label) {
    return h('select', { 'aria-label': label, onchange: e => onchange(e.target.value) }, options.map(([v, t]) => h('option', { value: v, selected: v === value }, t)));
  }
  const classOptions = () => [['', 'Tất cả các lớp'], ...db.classes.map(c => [c, c])];
  // Khoảng thời gian: rỗng là toàn khoá, "y2024" là năm học, còn lại là tên học kỳ
  const periodOptions = first => [['', first], ...db.years.map(y => [y.key, y.name]), ...db.terms.map(t => [t.name, t.short])];
  const inPeriod = (sem, p) => !p || sem === p || 'y' + term(sem).year === p;
  const periodName = p => { const y = db.years.find(x => x.key === p); return !p ? 'toàn khoá' : y ? y.name.toLowerCase() : term(p).short; };
  const setFilter = (k, v) => { filters[k] = v; render(); };
  const courseLink = (list) => list.map(c => c.name).join(', ');

  const periodOf = (s, p) => !p ? s.sum : s.sum.years.find(x => x.key === p) || s.sum.terms.find(x => x.name === p) || { gpa4: null, gpa10: null };
  const gpaOf = (s, p) => periodOf(s, p).gpa4;   // dùng để xếp loại
  const tenOf = (s, p) => periodOf(s, p).gpa10;  // dùng để hiển thị
  function stats(list, sem) {
    const g = list.map(s => gpaOf(s, sem)), have = g.filter(x => x != null), ten = list.map(s => tenOf(s, sem)).filter(x => x != null);
    const mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
    return {
      size: list.length, graded: have.length, ranks: RANKS.map(r => g.filter(x => rankOf(x) === r.name).length),
      avg: mean(ten), avg4: mean(have),
      good: have.filter(x => round2(x) >= 2.5).length,
      debtors: list.filter(s => s.sum.debts.length).length, debtTc: list.reduce((a, s) => a + s.sum.debtTc, 0)
    };
  }

  /** Đường điểm trung bình hệ 10, chuyển được giữa học kỳ và năm học. of(khoảng) trả về điểm. */
  function trend(series) {
    const byYear = filters.trend === 'year';
    const list = byYear ? db.years.map(y => [y.key, y.short]) : db.terms.filter(t => !t.extra).map(t => [t.name, t.short]);
    return h('section', {}, h('h2', {}, 'Điểm trung bình theo thời gian'), h('p', { class: 'sub' }, byYear ? 'Hệ 10, cả năm học gồm kỳ phụ và kỳ hè' : 'Hệ 10, các học kỳ chính'),
      h('div', { class: 'tabs no-print', style: { 'margin-bottom': '6px' } }, [['', 'Theo học kỳ'], ['year', 'Theo năm học']].map(([k, t]) => h('button', { 'aria-pressed': String((filters.trend || '') === k), onclick: () => setFilter('trend', k) }, t))),
      Charts.lines(list.map(x => x[1]), series.map(r => ({ name: r.name, values: list.map(x => r.of(x[0])) })), 'Điểm trung bình hệ 10 theo thời gian', 10));
  }

  /* ---------- Tổng quan ---------- */
  function overview() {
    const sem = filters.sem || '', all = stats(db.students, sem);
    if (!db.students.length) return [h('h1', {}, 'Chưa có học viên'), h('p', { class: 'lead' }, 'Bắt đầu bằng cách nhập tệp bảng điểm Excel.'), h('p', { style: { 'margin-top': '18px' } }, h('a', { class: 'btn main', href: '#/nhap-du-lieu' }, 'Nhập dữ liệu'))];
    const openList = (cls, rank) => { filters = { ...filters, cls, rank, q: '', debt: '' }; go('hoc-vien'); };
    const row = (name, list, total) => {
      const s = stats(list, sem), cls = total ? '' : name;
      return h('tr', { class: total && 'total' }, td('', name), td('n', s.size), td('n', num(s.avg)), td('n', num(s.avg4)), td('n', pct(s.good, s.graded)),
        td('n', s.debtors), td('n', s.debtTc),
        s.ranks.map((n, i) => td('n', n ? h('button', { class: 'cell', title: 'Xem danh sách', onclick: () => openList(cls, RANKS[i].name) }, n) : h('span', { class: 'sub' }, '0'))));
    };
    const debtors = db.students.filter(s => s.sum.debtTc > 0).sort((a, b) => b.sum.debtTc - a.sum.debtTc || b.sum.debts.length - a.sum.debts.length);
    const courses = courseStats(db.students, sem).filter(c => c.failed).sort((a, b) => b.failed / b.taken - a.failed / a.taken);
    const pending = db.students.filter(s => s.sum.pending.length);
    const groups = db.role === ADMIN && db.classes.length > 1 ? db.classes : [];
    const totalName = groups.length ? 'Tất cả' : db.classes[0];
    const stackRow = (name, list, total) => {
      const s = stats(list, sem);
      return { name, total, cls: total ? '' : name, side: pct(s.good, s.graded), parts: RANKS.map((r, i) => ({ label: r.name, n: s.ranks[i], color: `var(${RANK_COLOR[i]})`, dark: i < 2 || i > 3 })) };
    };
    // Mỗi cột rộng 0,2 điểm hệ 10
    const steps = db.students.map(s => tenOf(s, sem)).filter(g => g != null).map(g => Math.min(49, Math.floor(round2(g) * 5 + 1e-6)));
    const bins = [];
    if (steps.length) for (let k = Math.max(0, Math.min(...steps) - 1); k <= Math.min(49, Math.max(...steps) + 1); k++) {
      const n = steps.filter(t => t === k).length;
      bins.push({ label: num(k / 5, 1), n, color: 'var(--g2)', tip: [`Từ ${num(k / 5, 1)} đến ${k === 49 ? '10' : 'dưới ' + num((k + 1) / 5, 1)}`, n + ' học viên'] });
    }
    const fails = db.terms.map(t => {
      let n = 0;
      db.students.forEach(s => (s.sum.terms.find(x => x.name === t.name)?.list || []).forEach(g => { if (g.letter === 'F') n++; }));
      return { label: t.short, n, color: 'var(--red)', tip: [t.short, n + ' lượt môn bị điểm F'] };
    });
    const topTc = debtors.length ? debtors[0].sum.debtTc : 1;
    const legend = () => h('p', { class: 'key' }, RANKS.map((r, i) => h('span', { style: { '--c': 'var(' + RANK_COLOR[i] + ')' } }, r.name + (r.min ? ' từ ' + num(r.min, 1) : ' dưới 2,0'))));
    return [
      h('div', { class: 'head' },
        h('div', {}, h('h1', {}, groups.length ? 'Kết quả toàn bộ ' + groups.length + ' lớp' : 'Lớp ' + db.classes[0]),
          h('p', { class: 'lead' }, `${all.good} trên ${all.graded} học viên đạt loại khá trở lên (${pct(all.good, all.graded)}). ${all.debtors} học viên đang nợ môn, tổng cộng ${all.debtTc} tín chỉ.`)),
        h('div', { class: 'tools no-print' }, select(periodOptions('Tích luỹ toàn khoá'), sem, v => setFilter('sem', v), 'Khoảng thời gian'), h('button', { class: 'btn', onclick: () => print() }, 'In'))),
      h('section', {}, h('h2', {}, 'Xếp loại theo lớp'),
        h('p', { class: 'sub' }, 'Kết quả ' + periodName(sem) + ', xếp loại theo hệ 4. Số trong thanh là số học viên, bấm vào để xem danh sách. Bên phải là tỉ lệ khá trở lên.'), legend(),
        Charts.stack([...groups.map(c => stackRow(c, db.students.filter(s => s.cls === c))), stackRow(totalName, db.students, true)], (r, i) => openList(r.cls, RANKS[i].name)),
        h('details', {}, h('summary', {}, 'Xem bảng số liệu'),
          table(['Lớp', ['Sĩ số', 'n'], ['TB hệ 10', 'n'], ['TB hệ 4', 'n'], ['Khá trở lên', 'n'], ['Nợ môn', 'n'], ['Nợ TC', 'n'], ...RANKS.map(r => [r.name, 'n'])],
            [groups.map(c => row(c, db.students.filter(s => s.cls === c))), row(totalName, db.students, true)])),
        pending.length > 0 && h('p', { class: 'notice' }, `${pending.length} học viên có môn chưa vào điểm (${[...new Set(pending.flatMap(s => s.sum.pending.map(c => c.name)))].join(', ')}). Các môn này chưa tính vào điểm trung bình.`)),
      h('div', { class: 'cols' },
        h('section', {}, h('h2', {}, 'Phân bố điểm trung bình'), h('p', { class: 'sub' }, 'Số học viên ở mỗi mức điểm hệ 10, ' + periodName(sem)), Charts.columns(bins, 'Phân bố điểm trung bình')),
        trend(db.classes.map(c => ({ name: c, of: p => stats(db.students.filter(s => s.cls === c), p).avg })))),
      h('div', { class: 'cols' },
        h('section', {}, h('h2', {}, 'Môn có tỉ lệ trượt cao nhất'), h('p', { class: 'sub' }, 'Tính theo lần học đầu tiên'),
          courses.length ? Charts.bars(courses.slice(0, 8).map(c => ({ name: c.name, value: pct(c.failed, c.taken), share: c.failed / c.taken, tip: [c.name, `${c.failed} trên ${c.taken} học viên trượt lần đầu`] })), 'var(--red)')
            : h('p', { class: 'empty' }, 'Không có môn nào bị trượt.'),
          h('a', { class: 'link', href: '#/mon-hoc' }, 'Xem tất cả môn học')),
        h('section', {}, h('h2', {}, 'Nợ nhiều tín chỉ nhất'), h('p', { class: 'sub' }, 'Số tín chỉ mỗi người còn nợ'),
          debtors.length ? Charts.bars(debtors.slice(0, 8).map(s => ({ name: h('a', { class: 'name', href: studentPath(s) }, s.name), value: s.sum.debtTc, share: s.sum.debtTc / topTc, tip: [s.name + ', ' + s.cls, courseLink(s.sum.debts)] })), 'var(--red)')
            : h('p', { class: 'empty' }, 'Không có học viên nào nợ tín chỉ.'),
          all.debtors > 0 && h('a', { class: 'link', href: '#/theo-doi' }, `Xem cả ${all.debtors} học viên nợ môn, gồm môn điều kiện`))),
      h('section', {}, h('h2', {}, 'Số lượt trượt qua các học kỳ'), h('p', { class: 'sub' }, 'Đếm mọi điểm F, gồm cả môn điều kiện và lần thi lại'), Charts.columns(fails, 'Số lượt trượt qua các học kỳ'))
    ];
  }

  /* ---------- Danh sách học viên ---------- */
  function listView() {
    const f = filters, sem = f.sem || '';
    const shown = db.students.filter(s => (!f.cls || s.cls === f.cls) && (!f.rank || rankOf(gpaOf(s, sem)) === f.rank) &&
      (!f.debt || (f.debt === 'yes') === s.sum.debts.length > 0) && (!f.q || plain(s.name + ' ' + s.id + ' ' + Object.values(s.info).join(' ')).includes(plain(f.q))));
    const by = f.sort || 'name';
    if (by === 'gpa') shown.sort((a, b) => (tenOf(b, sem) ?? -1) - (tenOf(a, sem) ?? -1));
    if (by === 'debt') shown.sort((a, b) => b.sum.debtTc - a.sum.debtTc || b.sum.debts.length - a.sum.debts.length);
    const search = h('input', { type: 'search', placeholder: 'Tìm tên, mã số, quê quán', 'aria-label': 'Tìm học viên', value: f.q || '', oninput: e => {
      filters.q = e.target.value;
      const at = e.target.selectionStart;
      if (e.isComposing) return;
      render();
      const n = app.querySelector('input[type=search]');
      n.focus();
      n.setSelectionRange(at, at);
    }, oncompositionend: e => { filters.q = e.target.value; render(); app.querySelector('input[type=search]').focus(); } });
    return [
      h('div', { class: 'head' }, h('div', {}, h('h1', {}, 'Học viên'), h('p', { class: 'lead' }, shown.length + ' trên ' + db.students.length + ' học viên' + ', điểm ' + periodName(sem))),
        h('div', { class: 'tools no-print' }, db.role === ADMIN && h('button', { class: 'btn', onclick: () => editStudent() }, 'Thêm học viên'), h('button', { class: 'btn', onclick: e => exportStudents(shown, e.target) }, 'Xuất Excel'))),
      h('div', { class: 'tools no-print', style: { 'margin-bottom': '14px' } }, search,
        select(periodOptions('Điểm toàn khoá'), sem, v => setFilter('sem', v), 'Khoảng thời gian'),
        db.classes.length > 1 && select(classOptions(), f.cls || '', v => setFilter('cls', v), 'Lớp'),
        select([['', 'Mọi xếp loại'], ...RANKS.map(r => [r.name, r.name])], f.rank || '', v => setFilter('rank', v), 'Xếp loại'),
        select([['', 'Nợ môn: tất cả'], ['yes', 'Đang nợ môn'], ['no', 'Không nợ môn']], f.debt || '', v => setFilter('debt', v), 'Nợ môn'),
        select([['name', 'Xếp theo tên'], ['gpa', 'Điểm cao trước'], ['debt', 'Nợ nhiều trước']], by, v => setFilter('sort', v), 'Sắp xếp'),
        (f.q || f.cls || f.rank || f.debt || sem) && h('button', { class: 'link', onclick: () => { filters = {}; render(); } }, 'Bỏ lọc')),
      shown.length ? table(['Học viên', ['Lớp', 'hide-s'], ['Dải điểm', 'hide-s'], ['Hệ 10', 'n'], ['Hệ 4', 'n hide-s'], 'Xếp loại', ['Nợ TC', 'n'], ['', 'no-print']], shown.map(s => {
        const g = gpaOf(s, sem), ten = tenOf(s, sem);
        return h('tr', {}, td('', h('a', { class: 'name', href: studentPath(s) }, s.name), h('div', { class: 'sub' }, s.id)), td('hide-s', s.cls), td('hide-s', strip(s)), td('n', num(ten)), td('n hide-s', num(g)), td('', rankOf(g) || '–'),
          td('n' + (s.sum.debts.length ? ' red' : ''), debtText(s)), td('no-print', h('a', { class: 'link', href: studentPath(s) + '/bang-diem' }, 'Bảng điểm')));
      })) : h('p', { class: 'empty' }, 'Không có học viên nào khớp. Thử bỏ bớt điều kiện lọc.'),
      h('div', { class: 'hide-s' }, stripKey())
    ];
  }

  /* ---------- Một học viên ---------- */
  function studentView(s, sub) {
    if (!s) return [h('h1', {}, 'Không tìm thấy học viên'), h('p', { class: 'lead' }, 'Mã số không tồn tại hoặc bạn không có quyền xem.')];
    const x = s.sum, own = s.id.toLowerCase() === db.user && db.role !== ADMIN, transcript = sub === 'bang-diem';
    const base = own && db.role !== LEADER ? '#/cua-toi' : own && path()[0] !== 'hoc-vien' ? '#/cua-toi' : studentPath(s);
    const toMarks = base === '#/cua-toi' && db.role !== LEADER ? '#/bang-diem' : base + '/bang-diem';
    const head = h('div', { class: 'head' },
      h('div', {}, !own && h('a', { class: 'link no-print', href: '#/hoc-vien' }, 'Danh sách học viên'), h('h1', {}, s.name), h('p', { class: 'lead' }, s.id + ', lớp ' + s.cls)),
      h('div', { class: 'tools no-print' },
        transcript ? [h('a', { class: 'btn', href: base }, 'Xem thông tin'), h('button', { class: 'btn', onclick: () => print() }, 'In bảng điểm')]
          : [db.role === ADMIN && [accountButton(s, 'btn'), h('button', { class: 'btn', onclick: () => editStudent(s) }, 'Sửa thông tin')], h('a', { class: 'btn main', href: toMarks }, 'Xem bảng điểm')]));
    const score = h('dl', { class: 'score' }, [['Tích luỹ hệ 10', num(x.gpa10)], ['Tích luỹ hệ 4', num(x.gpa4)], ['Xếp loại', x.rank || '–'], ['Tín chỉ đã đạt', x.doneTc], ['Tín chỉ đang nợ', debtText(s), x.debts.length]]
      .map(([t, v, bad]) => h('div', {}, h('dt', {}, t), h('dd', { class: bad && 'red' }, v))));
    const debts = (x.debts.length > 0 || x.pending.length > 0) && h('section', {},
      x.debts.length > 0 && [h('h2', {}, 'Môn đang nợ'), table(['Môn', ['Tín chỉ', 'n'], ['Điểm cao nhất', 'n'], ['Số lần học', 'n']], x.debts.map(c => h('tr', {}, td('', c.name), td('n', c.tc || 'Điều kiện'), td('n red', mark(c.best.ten)), td('n', c.tries.length))))],
      x.pending.length > 0 && h('p', { class: 'notice' }, 'Chưa có điểm: ' + courseLink(x.pending) + '.'));
    if (!transcript) return [head, score,
      h('section', {}, h('h2', {}, 'Thông tin học viên'), h('dl', { class: 'facts' }, db.headers.map(k => h('div', {}, h('dt', {}, k), h('dd', {}, s.info[k] || h('span', { class: 'sub' }, 'Chưa có')))))),
      x.terms.length > 0 && h('section', {}, h('h2', {}, 'Dải điểm toàn khoá'), strip(s, true), stripKey()),
x.terms.length > 0 && averages(x), x.terms.length > 1 && trend([{ name: s.name, of: p => tenOf(s, p) }]), debts];

    const latest = new Map(x.courses.map(c => [c.key, c]));
    return [head, score, x.terms.length > 0 && averages(x), debts,
      h('section', {}, h('h2', {}, 'Bảng điểm'), !x.terms.length && h('p', { class: 'empty' }, 'Chưa có điểm nào.'),
        x.terms.map(t => h('div', { class: 'term' }, h('h3', {}, t.name, h('small', {}, t.gpa4 == null ? 'Môn điều kiện' : `Trung bình ${num(t.gpa10)} (hệ 4: ${num(t.gpa4)}), ${t.tc} tín chỉ`)),
          table(['Môn học', ['TC', 'n'], ['Hệ 10', 'n'], ['Hệ 4', 'n'], ['Chữ', 'n'], ['Ghi chú', 'hide-s']], t.list.map(g => {
            const c = latest.get(plain(g.course)), i = c.tries.indexOf(g);
            const notes = [g.tc === 0 && 'Môn điều kiện', i > 0 && 'Thi lại lần ' + i, g.letter === 'F' && (c.state === 'pass' ? 'Đã đạt ở ' + term(c.best.sem).short : i === c.tries.length - 1 && 'Đang nợ')].filter(Boolean).join(', ');
            return h('tr', {}, td('', g.course), td('n', g.tc), td('n' + (g.letter === 'F' ? ' red' : ''), mark(g.ten)), td('n', mark(g.four)), td('n', letterTag(g.letter)), td('sub hide-s', notes));
          }))))),
      h('section', { class: 'no-print' }, planner(s))];
  }

  /** Bảng trung bình: từng học kỳ, cả năm học, rồi tích luỹ toàn khoá. */
  function averages(x) {
    const line = (name, p, tc, cls) => h('tr', { class: cls }, td('', name), td('n', num(p.gpa10)), td('n', num(p.gpa4)), td('', rankOf(p.gpa4) || (p.tc === 0 ? 'Môn điều kiện' : '–')), td('n', tc));
    return h('section', {}, h('h2', {}, 'Điểm trung bình'), table(['Thời gian', ['Hệ 10', 'n'], ['Hệ 4', 'n'], 'Xếp loại', ['Tín chỉ', 'n']], [
      x.years.map(y => [x.terms.filter(t => 'y' + t.year === y.key).map(t => line((t.name.replace(/\s*(-\s*)?năm học.*$/i, '') || t.name).replace(/^(Học kỳ (?:phụ|hè).*?)\s*Học kỳ\s*/i, '$1 HK'), t, t.tc, 'inner')), line(y.name, y, y.tc, 'year')]),
      line('Tích luỹ toàn khoá', x, x.doneTc + x.debtTc, 'total')]),
      h('p', { class: 'sub', style: { 'margin-top': '8px' } }, 'Trung bình năm học và toàn khoá lấy lần học có điểm cao nhất của mỗi môn. Xếp loại theo hệ 4.'));
  }

  /** Dự tính: nhập điểm mong đợi cho môn nợ, môn chưa có điểm và môn sắp học. */
  function planner(s) {
    const x = s.sum, rows = [...x.debts, ...x.pending].filter(c => c.tc > 0).map(c => ({ course: c, name: c.name, tc: c.tc, ten: '' }));
    const body = h('tbody'), result = h('div', { class: 'result', 'aria-live': 'polite' }), goal = h('div', { class: 'result' });
    let target = '3.2', remain = '';
    function update() {
      const best = x.courses.filter(c => c.best).map(c => c.best);
      rows.forEach(r => {
        const ten = parseFloat(String(r.ten).replace(',', '.')), tc = Number(r.tc);
        if (!(ten >= 0 && ten <= 10) || !(tc > 0)) return;
        const g = { tc, ten, ...fromTen(ten) }, i = r.course && r.course.best ? best.indexOf(r.course.best) : -1;
        if (i < 0) best.push(g); else if (g.four > best[i].four) best[i] = g;
      });
      const g = average(best, 'four'), ten = average(best, 'ten');
      result.replaceChildren(h('span', {}, 'Tích luỹ dự tính'), h('b', {}, num(ten)), h('span', {}, 'hệ 4: ' + num(g) + (g == null ? '' : ', loại ' + rankOf(g).toLowerCase())), h('span', { class: 'sub' }, 'Hiện tại ' + num(x.gpa10) + ' (hệ 4: ' + num(x.gpa4) + ')'));
    }
    function draw() {
      body.replaceChildren(...rows.map(r => h('tr', {}, td('', r.course ? r.name : h('input', { class: 'wide', value: r.name, placeholder: 'Tên môn', 'aria-label': 'Tên môn', oninput: e => { r.name = e.target.value; } })),
        td('n', r.course ? r.tc : h('input', { type: 'number', min: 1, max: 15, value: r.tc, 'aria-label': 'Số tín chỉ', oninput: e => { r.tc = e.target.value; update(); } })),
        td('n', h('input', { inputmode: 'decimal', placeholder: '0 đến 10', value: r.ten, 'aria-label': 'Điểm dự kiến ' + r.name, oninput: e => { r.ten = e.target.value; update(); } })))));
      update();
    }
    const out = h('b', {}, '–'), tip = h('span', { class: 'sub' });
    function drawGoal() {
      const n = needed(x, Number(target), Number(remain));
      out.textContent = n == null ? '–' : n <= 0 ? '0' : num(n);
      tip.textContent = n == null ? 'Nhập số tín chỉ còn phải học.' : n > 4 ? 'Vượt quá 4,0 nên không thể đạt mốc này.' : n <= 0 ? 'Đã chắc chắn đạt mốc.' : `theo hệ 4, tức khoảng ${mark(SCALE.filter(r => r[2] >= n - 1e-9).pop()[0])} điểm hệ 10 trở lên mỗi môn.`;
    }
    goal.append(h('label', {}, 'Muốn đạt ', select(RANKS.slice(0, 5).map(r => [String(r.min), r.name + ' (' + num(r.min, 1) + ')']), target, v => { target = v; drawGoal(); }, 'Mục tiêu')),
      h('label', {}, 'khi còn ', h('input', { type: 'number', min: 1, max: 300, style: { width: '84px' }, 'aria-label': 'Số tín chỉ còn lại', oninput: e => { remain = e.target.value; drawGoal(); } }), ' tín chỉ thì cần trung bình'), out, tip);
    draw();
    drawGoal();
    return [h('h2', {}, 'Dự tính kết quả'), h('p', { class: 'lead' }, 'Nhập điểm dự kiến để xem trung bình thay đổi thế nào. Số liệu ở đây không được lưu.'),
      h('div', { class: 'scroll' }, h('table', { class: 'plan' }, h('thead', {}, h('tr', {}, h('th', {}, 'Môn'), h('th', { class: 'n' }, 'Tín chỉ'), h('th', { class: 'n' }, 'Điểm hệ 10'))), body)),
      h('button', { class: 'link', onclick: () => { rows.push({ name: '', tc: 3, ten: '' }); draw(); } }, 'Thêm môn'), result, goal];
  }

  function editStudent(s) {
    const heads = db.headers.filter(k => s || k !== 'Mã SV');
    const field = k => h('label', { class: 'f' }, h('span', {}, k), h('input', { name: k, value: s ? s.info[k] : '', readonly: s && k === 'Mã SV', required: ['Mã SV', 'Họ và tên', 'Lớp'].includes(k), list: k === 'Lớp' && 'classes', autocomplete: 'off' }));
    const form = submitting(h('form', {}, h('div', { class: 'grid' }, !s && field('Mã SV'), heads.map(field)), h('datalist', { id: 'classes' }, db.classes.map(c => h('option', { value: c }))),
      h('p', { class: 'err', role: 'alert' }),
      h('div', { class: 'tools' }, s && h('button', { type: 'button', class: 'btn danger', style: { 'margin-right': 'auto' }, onclick: () => { d.close(); removeStudent(s); } }, 'Xoá học viên'),
        h('button', { type: 'button', class: 'btn', onclick: () => d.close() }, 'Huỷ'), h('button', { type: 'submit', class: 'btn main' }, 'Lưu'))), async v => {
      take(await call('saveStudents', { students: [v], isNew: !s, allowEmpty: true }));
      d.close();
      render();
      toast('Đã lưu ' + v['Họ và tên'] + '.');
    });
    const d = dialog(s ? 'Sửa thông tin' : 'Thêm học viên', form);
  }
  function removeStudent(s) {
    const form = submitting(h('form', {}, h('p', { class: 'lead' }, `Thông tin, ${s.grades.length} dòng điểm và tài khoản của ${s.name} sẽ bị xoá. Gõ lại mã số ${s.id} để xác nhận.`),
      h('p', { style: { margin: '16px 0' } }, h('input', { name: 'id', required: true, autocomplete: 'off', 'aria-label': 'Mã số xác nhận' })), h('p', { class: 'err', role: 'alert' }),
      h('div', { class: 'tools' }, h('button', { type: 'button', class: 'btn', onclick: () => d.close() }, 'Huỷ'), h('button', { type: 'submit', class: 'btn danger' }, 'Xoá học viên'))), async v => {
      if (v.id.trim() !== s.id) throw new Error('Mã số chưa đúng.');
      take(await call('deleteStudent', { id: s.id }));
      d.close();
      go('hoc-vien');
      render();
      toast('Đã xoá ' + s.name + '.');
    });
    const d = dialog('Xoá học viên', form);
  }

  /* ---------- Trượt, thi lại, nợ môn ---------- */
  function watchView() {
    const tab = filters.tab || 'debt', sem = filters.wsem || '', cls = filters.cls || '';
    const list = db.students.filter(s => !cls || s.cls === cls), rows = [];
    const inSem = g => inPeriod(g.sem, sem);
    if (tab === 'debt') list.forEach(s => s.sum.debts.forEach(c => { if (c.tries.some(inSem)) rows.push({ s, c, g: c.best }); }));
    if (tab === 'fail') list.forEach(s => s.sum.courses.forEach(c => c.tries.forEach(g => { if (g.letter === 'F' && inSem(g)) rows.push({ s, c, g }); })));
    if (tab === 'again') list.forEach(s => s.sum.retakes.forEach(c => { const g = c.tries.filter(t => t.letter).pop(); if (inSem(g)) rows.push({ s, c, g }); }));
    const people = new Set(rows.map(r => r.s)).size;
    const status = c => c.state === 'pass' ? 'Đã đạt' : h('span', { class: 'red' }, 'Đang nợ');
    const lead = { debt: 'chưa đạt sau tất cả các lần thi, cần đăng ký học hoặc thi lại', fail: 'bị điểm F, gồm cả những môn sau đó đã thi lại đạt', again: 'đã học hoặc thi lại ít nhất một lần' }[tab];
    let heads, make;
    if (tab === 'debt') {
      // Gộp theo người để thấy ngay tổng số tín chỉ nợ
      const g = new Map();
      rows.forEach(r => g.has(r.s) ? g.get(r.s).push(r.c) : g.set(r.s, [r.c]));
      heads = ['Học viên', ['Lớp', 'hide-s'], 'Môn đang nợ', ['Số môn', 'n'], ['Tín chỉ nợ', 'n']];
      make = [...g].map(([s, cs]) => ({ s, cs, tc: cs.reduce((a, c) => a + c.tc, 0) })).sort((a, b) => b.tc - a.tc || b.cs.length - a.cs.length)
        .map(x => h('tr', {}, td('', h('a', { class: 'name', href: studentPath(x.s) + '/bang-diem' }, x.s.name), h('div', { class: 'sub' }, x.s.id)), td('hide-s', x.s.cls), td('', x.cs.map(c => h('div', {}, c.name, h('span', { class: 'sub' }, c.tc ? ' ' + c.tc + ' TC' : ' điều kiện')))), td('n', x.cs.length), td('n red', x.tc || 'Điều kiện')));
    } else {
      heads = ['Học viên', ['Lớp', 'hide-s'], 'Môn', ['Học kỳ', 'hide-s'], ...(tab === 'again' ? [['Lần đầu', 'n'], ['Lần cuối', 'n']] : [['Điểm', 'n']]), 'Hiện tại'];
      make = rows.map(({ s, c, g }) => h('tr', {}, td('', h('a', { class: 'name', href: studentPath(s) + '/bang-diem' }, s.name), h('div', { class: 'sub' }, s.id)), td('hide-s', s.cls), td('', c.name), td('hide-s', term(g.sem).short),
        tab === 'again' && td('n', mark(c.tries[0].ten)), td('n', mark(g.ten)), td('', status(c))));
    }
    return [
      h('div', { class: 'head' }, h('div', {}, h('h1', {}, 'Trượt và thi lại'), h('p', { class: 'lead' }, `${people} học viên, ${rows.length} lượt môn ${lead}.`)),
        h('div', { class: 'tools no-print' }, db.classes.length > 1 && select(classOptions(), cls, v => setFilter('cls', v), 'Lớp'), select(periodOptions('Mọi học kỳ'), sem, v => setFilter('wsem', v), 'Thời gian'),
          h('button', { class: 'btn', onclick: e => exportRows('Theo dõi', rows.map(r => ({ 'Mã SV': r.s.id, 'Họ và tên': r.s.name, 'Lớp': r.s.cls, 'Môn học': r.c.name, 'Số tín chỉ': r.c.tc, 'Học kỳ': r.g.sem, 'Điểm hệ 10': r.g.ten, 'Điểm chữ': r.g.letter, 'Hiện tại': r.c.state === 'pass' ? 'Đã đạt' : 'Đang nợ' })), e.target) }, 'Xuất Excel'))),
      h('div', { class: 'tabs no-print' }, [['debt', 'Đang nợ môn'], ['fail', 'Danh sách trượt'], ['again', 'Đã thi lại']].map(([k, t]) => h('button', { 'aria-pressed': String(k === tab), onclick: () => setFilter('tab', k) }, t))),
      make.length ? table(heads, make) : h('p', { class: 'empty' }, 'Không có học viên nào trong danh sách này.')
    ];
  }

  /* ---------- Môn học ---------- */
  function courseStats(list, sem) {
    const m = new Map();
    list.forEach(s => s.sum.courses.forEach(c => {
      // Tỉ lệ trượt tính theo lần học đầu tiên; điểm hiện tại lấy lần cao nhất
      const g = c.tries.find(t => t.letter && inPeriod(t.sem, sem));
      if (!g) return;
      if (!m.has(c.key)) m.set(c.key, { name: c.name, tc: c.tc, classes: new Set(), taken: 0, failed: 0, debt: 0, ten: 0, letters: { A: 0, B: 0, C: 0, D: 0, F: 0 } });
      const x = m.get(c.key);
      x.classes.add(s.cls);
      x.taken++;
      x.ten += Number(g.ten);
      x.letters[g.letter[0]]++;
      if (g.letter === 'F') x.failed++;
      if (c.state === 'debt') x.debt++;
    }));
    return [...m.values()];
  }
  function courseView() {
    const cls = filters.cls || '', sem = filters.csem || '', by = filters.csort || 'fail';
    const list = courseStats(db.students.filter(s => !cls || s.cls === cls), sem);
    list.sort(by === 'fail' ? (a, b) => b.failed / b.taken - a.failed / a.taken || a.name.localeCompare(b.name, 'vi') : by === 'avg' ? (a, b) => a.ten / a.taken - b.ten / b.taken : (a, b) => a.name.localeCompare(b.name, 'vi'));
    return [
      h('div', { class: 'head' }, h('div', {}, h('h1', {}, 'Môn học'), h('p', { class: 'lead' }, list.length + ' môn. Tỉ lệ trượt và phân bố điểm tính theo lần học đầu tiên.')),
        h('div', { class: 'tools no-print' }, db.classes.length > 1 && select(classOptions(), cls, v => setFilter('cls', v), 'Lớp'), select(periodOptions('Mọi học kỳ'), sem, v => setFilter('csem', v), 'Thời gian'),
          select([['fail', 'Trượt nhiều trước'], ['avg', 'Điểm thấp trước'], ['name', 'Theo tên môn']], by, v => setFilter('csort', v), 'Sắp xếp'))),
      list.length ? table(['Môn', ['TC', 'n'], db.classes.length > 1 && ['Lớp học môn này', 'hide-s'], ['Lượt học', 'n hide-s'], ['Điểm TB', 'n'], ['Phân bố A B C D F', 'hide-s'], ['Trượt', 'n'], ['Còn nợ', 'n']].filter(Boolean), list.map(c => h('tr', {}, td('', c.name), td('n', c.tc),
        db.classes.length > 1 && td('sub hide-s', c.classes.size === db.classes.length ? 'Tất cả' : [...c.classes].join(', ')), td('n hide-s', c.taken), td('n', num(c.ten / c.taken)),
        td('hide-s', h('div', { class: 'stack', role: 'img', 'aria-label': Object.entries(c.letters).map(([k, n]) => k + ' ' + n).join(', ') }, Object.entries(c.letters).map(([k, n]) => n > 0 && h('i', { class: k, title: k + ': ' + n, style: { width: n / c.taken * 100 + '%' } })))),
        td('n' + (c.failed ? ' red' : ''), c.failed ? `${c.failed} (${pct(c.failed, c.taken)})` : '0'), td('n', c.debt)))) : h('p', { class: 'empty' }, 'Chưa có điểm môn nào.'),
      h('div', { class: 'hide-s' }, stripKey())
    ];
  }

  /* ---------- Excel ---------- */
  let xlsxLoading;
  function loadXlsx() {
    if (window.XLSX) return Promise.resolve();
    return xlsxLoading = xlsxLoading || new Promise((ok, no) => {
      document.head.append(h('script', { src: XLSX_URL, integrity: XLSX_SRI, crossorigin: 'anonymous', onload: () => ok(), onerror: () => { xlsxLoading = null; no(new Error('Không tải được thư viện đọc Excel. Kiểm tra mạng rồi thử lại.')); } }));
    });
  }
  async function exportRows(name, rows, button) {
    if (!rows.length) return toast('Không có dòng nào để xuất.');
    if (button) button.disabled = true;
    try {
      await loadXlsx();
      const ws = XLSX.utils.json_to_sheet(rows), wb = XLSX.utils.book_new();
      ws['!cols'] = Object.keys(rows[0]).map(k => ({ wch: Math.min(48, Math.max(k.length, ...rows.map(r => String(r[k] ?? '').length)) + 2) }));
      XLSX.utils.book_append_sheet(wb, ws, name.slice(0, 31));
      XLSX.writeFile(wb, name + '.xlsx');
    } catch (e) { toast(e.message); }
    if (button) button.disabled = false;
  }
  const exportStudents = (list, b) => exportRows('Danh sách học viên', list.map(s => ({ ...s.info, 'Tích luỹ hệ 10': s.sum.gpa10 == null ? '' : round2(s.sum.gpa10), 'Tích luỹ hệ 4': s.sum.gpa4 == null ? '' : round2(s.sum.gpa4), ...Object.fromEntries([...db.years.map(y => [y.key, y.name]), ...db.terms.map(t => [t.name, t.short])].map(([p, n]) => [n + ' (hệ 10)', tenOf(s, p) == null ? '' : round2(tenOf(s, p))])), 'Xếp loại': s.sum.rank || '', 'TC đã đạt': s.sum.doneTc, 'TC đang nợ': s.sum.debtTc, 'Môn đang nợ': courseLink(s.sum.debts) })), b);

  /* ---------- Nhập dữ liệu ---------- */
  function importView() {
    const out = h('div');
    const input = h('input', { type: 'file', multiple: true, accept: '.xls,.xlsx', onchange: () => read([...input.files]) });
    const drop = h('label', { class: 'drop', ondragover: e => { e.preventDefault(); drop.classList.add('over'); }, ondragleave: () => drop.classList.remove('over'),
      ondrop: e => { e.preventDefault(); drop.classList.remove('over'); read([...e.dataTransfer.files]); } }, input, h('strong', {}, 'Chọn hoặc kéo tệp Excel vào đây'), h('span', { class: 'sub' }, 'Nhận tệp .xls và .xlsx, chọn được nhiều tệp cùng lúc'));

    async function read(files) {
      if (!files.length) return;
      out.replaceChildren(h('p', { class: 'empty' }, 'Đang đọc tệp'));
      const good = [], bad = [];
      try { await loadXlsx(); } catch (e) { out.replaceChildren(h('p', { class: 'notice bad' }, e.message)); return; }
      for (const f of files) {
        try {
          const wb = XLSX.read(await f.arrayBuffer());
          let r = null, error;
          for (const n of wb.SheetNames) {
            try { r = window.Calc.parseSheet(XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: null })); break; } catch (e) { error = error || e; }
          }
          if (!r) throw error;
          good.push({ file: f.name, ...r });
        } catch (e) { bad.push(f.name + ': ' + e.message); }
      }
      input.value = '';
      preview(good, bad);
    }

    function preview(good, bad) {
      const gradeFiles = good.filter(g => g.kind === 'grades'), rosters = good.filter(g => g.kind === 'roster');
      const students = gradeFiles.flatMap(g => g.students), grades = gradeFiles.flatMap(g => g.grades), warnings = gradeFiles.flatMap(g => g.warnings);
      const ids = students.map(s => s['Mã SV'].toLowerCase()), twice = [...new Set(ids.filter((x, i) => ids.indexOf(x) !== i))];
      // So với dữ liệu đang có để biết điểm nào thay đổi
      const sig = g => plain(g.sem) + '|' + plain(g.course), changes = [];
      let added = 0, removed = 0;
      const incoming = new Map();
      grades.forEach(g => { const k = g[0].toLowerCase(); if (!incoming.has(k)) incoming.set(k, []); incoming.get(k).push({ sem: g[1], course: g[2], ten: g[4], letter: g[6] }); });
      students.forEach(s => {
        const old = db.byId.get(s['Mã SV'].toLowerCase()), have = new Map(old ? old.grades.map(g => [sig(g), g]) : []);
        (incoming.get(s['Mã SV'].toLowerCase()) || []).forEach(g => {
          const o = have.get(sig(g));
          if (!o) added++;
          else if (String(o.ten) !== String(g.ten) || o.letter !== g.letter) changes.push(`${s['Họ và tên']}, ${g.course}: ${mark(o.ten)} thành ${mark(g.ten)}`);
          have.delete(sig(g));
        });
        removed += have.size;
      });
      const err = h('p', { class: 'err', role: 'alert' });
      const save = h('button', { class: 'btn main', onclick: async () => {
        save.disabled = true;
        save.textContent = 'Đang ghi vào bảng tính';
        err.textContent = '';
        try {
          let data;
          if (rosters.length) data = await call('saveStudents', { students: rosters.flatMap(r => r.students) });
          if (students.length) data = await call('importGrades', { students, grades });
          take(data);
          filters = {};
          go('tong-quan');
          render();
          toast('Đã nhập xong dữ liệu.');
        } catch (e) { err.textContent = e.message; save.disabled = false; save.textContent = 'Ghi vào hệ thống'; }
      } }, 'Ghi vào hệ thống');
      out.replaceChildren(...[
        bad.length > 0 && h('div', { class: 'notice bad' }, 'Không đọc được:', h('ul', {}, bad.map(b => h('li', {}, b)))),
        twice.length > 0 && h('div', { class: 'notice bad' }, 'Có học viên nằm ở hai tệp nên chưa thể ghi: ' + twice.join(', ')),
        good.length > 0 && h('section', { style: { 'margin-top': '28px' } }, h('h2', {}, 'Kiểm tra trước khi ghi'),
          table(['Tệp', 'Nội dung', ['Học viên', 'n'], ['Môn', 'n'], ['Dòng điểm', 'n']], good.map(g => h('tr', {}, td('', g.file, h('div', { class: 'sub' }, [...new Set(g.students.map(s => s['Lớp']).filter(Boolean))].join(', '))), td('', g.kind === 'grades' ? 'Bảng điểm' : 'Thông tin học viên'), td('n', g.students.length), td('n', new Set(g.grades.map(x => plain(x[2]))).size || '–'), td('n', g.grades.length || '–')))),
          students.length > 0 && h('p', { class: 'lead', style: { 'margin-top': '14px' } }, `${added} dòng điểm mới, ${changes.length} điểm thay đổi${removed ? `, ${removed} dòng cũ không còn trong tệp sẽ bị xoá` : ''}. ${students.filter(s => !db.byId.has(s['Mã SV'].toLowerCase())).length} học viên mới.`),
          changes.length > 0 && h('div', { class: 'notice' }, 'Điểm thay đổi so với hiện tại:', h('ul', {}, changes.map(c => h('li', {}, c)))),
          warnings.length > 0 && h('div', { class: 'notice' }, warnings.length + ' môn chưa có điểm, sẽ để trống và không tính vào trung bình:', h('ul', {}, warnings.map(w => h('li', {}, w)))),
          err, h('div', { class: 'tools' }, twice.length ? null : save, h('button', { class: 'btn', onclick: () => out.replaceChildren() }, 'Bỏ')))
      ].filter(Boolean));
    }

    return [h('div', { class: 'head' }, h('div', {}, h('h1', {}, 'Nhập dữ liệu'), h('p', { class: 'lead' }, 'Tệp bảng điểm toàn khoá sẽ thay điểm cũ của những học viên có trong tệp, người khác giữ nguyên. Bạn xem lại trước khi ghi.')),
      h('div', { class: 'tools' }, h('button', { class: 'btn', onclick: e => exportRows('Mẫu thông tin học viên', db.students.length ? db.students.map(s => s.info) : [Object.fromEntries(db.headers.map(k => [k, '']))], e.target) }, 'Tải mẫu thông tin học viên'))), drop, out];
  }

  /* ---------- Tài khoản ---------- */
  let issued = null;
  function randomPassword() {
    const abc = 'abcdefghjkmnpqrstuvwxyz23456789', out = [];
    while (out.length < 9) crypto.getRandomValues(new Uint8Array(16)).forEach(b => { if (b < 248 && out.length < 9) out.push(abc[b % abc.length]); });
    return out.join('');
  }
  function accountButton(s, cls) {
    const a = db.accounts[s.id.toLowerCase()];
    if (a && a.role === ADMIN) return null;
    return h('button', { class: cls, onclick: () => passwordDialog(s) }, a ? 'Đổi mật khẩu' : 'Cấp tài khoản');
  }
  /** Tạo tài khoản hoặc đặt mật khẩu mới cho một học viên. */
  function passwordDialog(s) {
    const old = db.accounts[s.id.toLowerCase()];
    const input = h('input', { name: 'pass', required: true, minlength: 8, autocomplete: 'off', spellcheck: 'false', autocapitalize: 'none', value: randomPassword() });
    const form = submitting(h('form', {}, h('p', { class: 'lead' }, `${s.name}, tên đăng nhập ${s.id}.` + (old ? ' Mật khẩu cũ sẽ không dùng được nữa.' : '')),
      h('label', { class: 'f', style: { 'margin-top': '16px' } }, h('span', {}, 'Mật khẩu, ít nhất 8 ký tự'), h('span', { class: 'withbtn' }, input, h('button', { type: 'button', class: 'btn', onclick: () => { input.value = randomPassword(); } }, 'Tạo ngẫu nhiên'))),
      !old && h('label', { class: 'f', style: { 'margin-top': '14px' } }, h('span', {}, 'Vai trò'), h('select', { name: 'role' }, h('option', {}, 'Học viên'), h('option', {}, LEADER))),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'must', checked: true }), h('span', {}, 'Yêu cầu học viên tự đổi mật khẩu ở lần đăng nhập tới')),
      h('p', { class: 'err', role: 'alert' }),
      h('div', { class: 'tools' }, h('button', { type: 'button', class: 'btn', onclick: () => d.close() }, 'Huỷ'), h('button', { type: 'submit', class: 'btn main' }, old ? 'Đổi mật khẩu' : 'Cấp tài khoản'))), async v => {
      const pass = v.pass.trim();
      db.accounts = (await call('setPassword', { id: s.id, pass, role: v.role, mustChange: !!v.must })).accounts;
      render();
      const text = `Tên đăng nhập: ${s.id}\nMật khẩu: ${pass}\n${location.origin + location.pathname}`;
      form.replaceWith(h('div', {}, h('p', { class: 'lead' }, (old ? 'Đã đổi mật khẩu cho ' : 'Đã cấp tài khoản cho ') + s.name + '. Hãy sao chép ngay, mật khẩu sẽ không hiện lại.'),
        h('dl', { class: 'facts', style: { margin: '14px 0 20px' } }, h('div', {}, h('dt', {}, 'Tên đăng nhập'), h('dd', {}, h('code', {}, s.id))), h('div', {}, h('dt', {}, 'Mật khẩu'), h('dd', {}, h('code', {}, pass)))),
        h('div', { class: 'tools' }, h('button', { class: 'btn', onclick: async e => { try { await navigator.clipboard.writeText(text); e.target.textContent = 'Đã sao chép'; } catch (x) { toast('Trình duyệt không cho sao chép, hãy chọn và chép tay.'); } } }, 'Sao chép'), h('button', { class: 'btn main', onclick: () => d.close() }, 'Xong'))));
    });
    const d = dialog(old ? 'Đổi mật khẩu cho học viên' : 'Cấp tài khoản', form);
  }
  function accountView() {
    const cls = filters.cls || '', list = db.students.filter(s => !cls || s.cls === cls), none = list.filter(s => !db.accounts[s.id.toLowerCase()]);
    async function issue(students, onlyNew, b) {
      b.disabled = true;
      try {
        const got = [];
        for (let i = 0; i < students.length; i += 40) {
          const r = await call('issuePasswords', { ids: students.slice(i, i + 40).map(s => s.id), onlyNew });
          got.push(...r.list);
          db.accounts = r.accounts;
          issued = got.slice();
        }
        render();
        scrollTo(0, 0);
      } catch (e) { toast(e.message); b.disabled = false; if (issued) render(); }
    }
    async function act(name, body, done) {
      try { db.accounts = (await call(name, body)).accounts; toast(done); } catch (e) { toast(e.message); }
      render();
    }
    return [
      h('div', { class: 'head' }, h('div', {}, h('h1', {}, 'Tài khoản'), h('p', { class: 'lead' }, `Tên đăng nhập là mã số học viên. ${none.length ? none.length + ' người chưa có tài khoản.' : 'Mọi học viên đều đã có tài khoản.'}`)),
        h('div', { class: 'tools' }, db.classes.length > 1 && select(classOptions(), cls, v => setFilter('cls', v), 'Lớp'), none.length > 0 && h('button', { class: 'btn main', onclick: e => issue(none, true, e.target) }, `Cấp tài khoản cho cả ${none.length} người`))),
      issued && issued.length > 0 && h('section', { style: { 'margin-bottom': '32px' } }, h('div', { class: 'notice' }, 'Mật khẩu tạm chỉ hiện một lần. Hãy tải danh sách và gửi riêng cho từng người; họ phải đổi mật khẩu ở lần đăng nhập đầu.'),
        table(['Học viên', ['Lớp', 'hide-s'], 'Tên đăng nhập', 'Mật khẩu tạm'], issued.map(x => h('tr', {}, td('', x.name), td('hide-s', x.cls), td('', x.id), td('', h('code', {}, x.pass))))),
        h('div', { class: 'tools', style: { 'margin-top': '14px' } }, h('button', { class: 'btn main', onclick: e => exportRows('Mật khẩu tạm', issued.map(x => ({ 'Họ và tên': x.name, 'Lớp': x.cls, 'Tên đăng nhập': x.id, 'Mật khẩu tạm': x.pass })), e.target) }, 'Tải danh sách'), h('button', { class: 'btn', onclick: () => { issued = null; render(); } }, 'Đã gửi xong, ẩn đi'))),
      table(['Học viên', ['Lớp', 'hide-s'], 'Vai trò', ['Tình trạng', 'hide-s'], ''], list.map(s => {
        const a = db.accounts[s.id.toLowerCase()];
        return h('tr', {}, td('', h('a', { class: 'name', href: studentPath(s) }, s.name), h('div', { class: 'sub' }, s.id)), td('hide-s', s.cls),
          td('', !a ? h('span', { class: 'sub' }, 'Chưa có tài khoản') : a.role === ADMIN ? ADMIN : select([['Học viên', 'Học viên'], [LEADER, LEADER]], a.role, v => act('setRole', { id: s.id, role: v }, `${s.name} giờ là ${v.toLowerCase()}.`), 'Vai trò của ' + s.name)),
          td('hide-s', !a ? '' : a.locked ? h('span', { class: 'red' }, 'Tạm khoá') : a.mustChange ? 'Chưa đăng nhập lần đầu' : 'Đang dùng'),
          td('', a && a.locked ? h('button', { class: 'link', style: { 'margin-right': '16px' }, onclick: () => act('unlock', { id: s.id }, 'Đã mở khoá.') }, 'Mở khoá') : '', accountButton(s, 'link')));
      }))
    ];
  }

  /* ---------- Khởi động ---------- */
  if (token) { waiting(); start(); } else loginView();
})();
