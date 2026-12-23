/* Giao diện Sổ học viên. Quyền xem do máy chủ quyết định, trang này chỉ hiển thị dữ liệu nhận được. */
(function () {
  'use strict';
  const { RANKS, PASS, clean, plain, round2, rankOf, term, summarize, average, needed } = window.Calc;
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
  const RANK_COLOR = ['--g1', '--g2', '--g3', '--g4', '--g5'];
  const rankChip = name => name ? h('span', { class: 'chip', style: { '--c': `var(${RANK_COLOR[RANKS.findIndex(r => r.name === name)]})` } }, name) : h('span', { class: 'sub' }, '–');
  const debtText = s => s.sum.debtTc ? s.sum.debtTc + ' TC' : s.sum.debts.length ? 'Môn điều kiện' : '';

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
      if (s) s.grades.push({ sem: g[1], course: g[2], tc: Number(g[3]) || 0, ten: g[4], letter: g[6] });
    });
    const last = n => plain(n).split(' ').pop();
    students.forEach(s => { s.sum = summarize(s.grades); });
    students.sort((a, b) => a.cls.localeCompare(b.cls, 'vi') || last(a.name).localeCompare(last(b.name), 'vi') || a.name.localeCompare(b.name, 'vi'));
    const uniq = list => [...new Map(list.map(x => [x.key, x])).values()].sort((a, b) => a.key.localeCompare(b.key));
    const years = uniq(students.flatMap(s => s.sum.years)), terms = uniq(students.flatMap(s => s.sum.terms));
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

  const OWN_TABS = [['bang-diem', 'Bảng điểm'], ['thong-tin', 'Thông tin'], ['du-tinh', 'Dự tính điểm']];
  function menu() {
    const shared = [['tong-quan', 'Tổng quan'], ['hoc-vien', 'Học viên'], ['theo-doi', 'Trượt và thi lại'], ['mon-hoc', 'Môn học']];
    if (db.role === ADMIN) return [...shared, ['nhap-du-lieu', 'Nhập dữ liệu'], ['tai-khoan', 'Tài khoản']];
    if (db.role === LEADER) return [...shared, ['cua-toi', 'Của tôi']];
    return OWN_TABS;
  }
  function render() {
    if (!db) return;
    const [page, id, sub] = path(), items = menu();
    const now = items.some(m => m[0] === page) ? page : items[0][0];
    const self = db.byId.get(db.user);
    const views = {
      'tong-quan': overview, 'hoc-vien': () => id ? studentView(db.byId.get(id.toLowerCase()), sub, '#/hoc-vien/' + encodeURIComponent(id) + '/') : listView(),
      'theo-doi': watchView, 'mon-hoc': courseView, 'nhap-du-lieu': importView, 'tai-khoan': accountView,
      'cua-toi': () => studentView(self, id, '#/cua-toi/'),
      ...Object.fromEntries(OWN_TABS.map(([k]) => [k, () => studentView(self, k)]))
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
  function select(options, value, onchange, label) {
    return h('select', { 'aria-label': label, onchange: e => onchange(e.target.value) }, options.map(([v, t]) => h('option', { value: v, selected: v === value }, t)));
  }
  const classOptions = () => [['', 'Tất cả các lớp'], ...db.classes.map(c => [c, c])];
  // Khoảng thời gian: rỗng là toàn khoá, "y2024" là năm học, "t2024-1" là học kỳ
  const periodOptions = first => [['', first], ...db.years.flatMap(y => [[y.key, y.name], ...db.terms.filter(t => t.key.startsWith('t' + y.year)).map(t => [t.key, t.short])])];
  const inPeriod = (g, p) => !p || g.term.main === p || 'y' + g.term.year === p;
  const periodName = p => !p ? 'toàn khoá' : (db.years.find(x => x.key === p)?.name || '').toLowerCase() || db.terms.find(x => x.key === p).short;
  const setFilter = (k, v) => { filters[k] = v; render(); };
  const courseLink = list => list.map(c => c.name).join(', ');
  const avgOf = (s, p) => (!p ? s.sum : s.sum.years.find(x => x.key === p) || s.sum.terms.find(x => x.key === p) || { avg: null }).avg;

  function stats(list, p) {
    const g = list.map(s => avgOf(s, p)).filter(x => x != null);
    return {
      size: list.length, graded: g.length, avg: g.length ? g.reduce((a, b) => a + b, 0) / g.length : null,
      ranks: RANKS.map(r => g.filter(x => rankOf(x) === r.name).length), good: g.filter(x => round2(x) >= RANKS[2].min).length,
      debtors: list.filter(s => s.sum.debts.length).length, debtTc: list.reduce((a, s) => a + s.sum.debtTc, 0)
    };
  }
  const trend = series => Charts.lines(db.terms.map(t => t.short), series.map(x => ({ name: x.name, values: db.terms.map(t => x.of(t.key)) })), 'Điểm trung bình qua các học kỳ', 10);

  /* ---------- Tổng quan ---------- */
  function overview() {
    if (!db.students.length) return [h('h1', {}, 'Chưa có học viên'), h('p', { class: 'lead' }, 'Bắt đầu bằng cách nhập tệp bảng điểm Excel.'), h('p', { style: { 'margin-top': '18px' } }, h('a', { class: 'btn main', href: '#/nhap-du-lieu' }, 'Nhập dữ liệu'))];
    const p = filters.p || '', all = stats(db.students, p), groups = db.classes.length > 1 ? db.classes : [];
    const of = c => db.students.filter(s => s.cls === c);
    const rows = [...groups.map(c => ({ name: c, cls: c, s: stats(of(c), p) })), { name: groups.length ? 'Tất cả' : db.classes[0], cls: '', total: true, s: all }];
    const debtors = db.students.filter(s => s.sum.debtTc > 0).sort((a, b) => b.sum.debtTc - a.sum.debtTc || b.sum.debts.length - a.sum.debts.length);
    const courses = courseStats(db.students, p).filter(c => c.failed).sort((a, b) => b.failed / b.taken - a.failed / a.taken);
    const pending = db.students.filter(s => s.sum.pending.length);
    // Mỗi cột rộng 0,2 điểm; các mốc xếp loại đều rơi đúng ranh giới cột
    const steps = db.students.map(s => avgOf(s, p)).filter(g => g != null).map(g => Math.min(49, Math.floor(round2(g) * 5 + 1e-6))), bins = [];
    if (steps.length) for (let k = Math.min(...steps); k <= Math.max(...steps); k++) {
      const n = steps.filter(t => t === k).length, rank = rankOf(k / 5);
      bins.push({ label: num(k / 5, 1), n, color: `var(${RANK_COLOR[RANKS.findIndex(x => x.name === rank)]})`, tip: [`Từ ${num(k / 5, 1)} đến ${k === 49 ? '10' : 'dưới ' + num((k + 1) / 5, 1)}`, `${n} học viên, loại ${rank.toLowerCase()}`] });
    }
    return [
      h('div', { class: 'head' }, h('h1', {}, groups.length ? 'Tổng quan ' + groups.length + ' lớp' : 'Lớp ' + db.classes[0]),
        h('div', { class: 'tools no-print' }, select(periodOptions('Toàn khoá'), p, v => setFilter('p', v), 'Khoảng thời gian'), h('button', { class: 'btn', onclick: () => print() }, 'In'))),
      summary([['Điểm trung bình', num(all.avg)], ['Khá trở lên', pct(all.good, all.graded)], ['Học viên', all.size], ['Đang nợ môn', all.debtors + ' người', all.debtors], ['Tín chỉ nợ', all.debtTc, all.debtTc]]),
      pending.length > 0 && h('p', { class: 'notice' }, `${pending.length} học viên chưa có điểm môn ${[...new Set(pending.flatMap(s => s.sum.pending.map(c => c.name)))].join(', ')}. Môn này chưa tính vào trung bình.`),
      h('section', { class: 'panel' }, h('h2', {}, 'Xếp loại'),
        h('p', { class: 'key' }, RANKS.map((x, i) => h('span', { style: { '--c': `var(${RANK_COLOR[i]})` } }, x.name + (x.min ? ' từ ' + x.min : ' dưới 5')))),
        Charts.stack(rows.map(x => ({ ...x, side: pct(x.s.good, x.s.graded), parts: RANKS.map((k, i) => ({ label: k.name, n: x.s.ranks[i], color: `var(${RANK_COLOR[i]})`, dark: i < 2 || i > 3 })) })),
          (x, i) => { filters = { p, cls: x.cls, rank: RANKS[i].name }; go('hoc-vien'); }),
        h('p', { class: 'sub', style: { 'margin-top': '10px' } }, 'Bấm vào một đoạn để xem danh sách. Số bên phải là tỉ lệ khá trở lên.'),
        h('details', {}, h('summary', {}, 'Bảng số liệu'), table(['Lớp', ['Sĩ số', 'n'], ['Điểm TB', 'n'], ...RANKS.map(x => [x.name, 'n']), ['Nợ môn', 'n'], ['Nợ TC', 'n']],
          rows.map(x => h('tr', { class: x.total && 'total' }, td('', x.name), td('n', x.s.size), td('n', num(x.s.avg)), x.s.ranks.map(n => td('n', n)), td('n', x.s.debtors), td('n', x.s.debtTc)))))),
      h('div', { class: 'cols' },
        h('section', { class: 'panel' }, h('h2', {}, 'Phân bố điểm trung bình'), h('p', { class: 'sub' }, 'Số học viên ở mỗi mức điểm'), Charts.columns(bins, 'Phân bố điểm trung bình')),
        h('section', { class: 'panel' }, h('h2', {}, 'Trung bình qua các học kỳ'), trend(db.classes.map(c => ({ name: c, of: k => stats(of(c), k).avg })))),
        h('section', { class: 'panel' }, h('h2', {}, 'Môn trượt nhiều nhất'), h('p', { class: 'sub' }, 'Tỉ lệ học viên trượt ở lần học đầu'),
          courses.length ? Charts.bars(courses.slice(0, 6).map(c => ({ name: c.name, value: pct(c.failed, c.taken), share: c.failed / c.taken, tip: [c.name, `${c.failed} trên ${c.taken} học viên`] })), 'var(--g5)') : h('p', { class: 'empty' }, 'Không có môn nào bị trượt.'),
          h('a', { class: 'link', href: '#/mon-hoc' }, 'Tất cả môn học')),
        h('section', { class: 'panel' }, h('h2', {}, 'Nợ nhiều tín chỉ nhất'), h('p', { class: 'sub' }, 'Số tín chỉ còn nợ'),
          debtors.length ? Charts.bars(debtors.slice(0, 6).map(s => ({ name: h('a', { class: 'name', href: studentPath(s) }, s.name), value: s.sum.debtTc, share: s.sum.debtTc / debtors[0].sum.debtTc, tip: [s.name + ', ' + s.cls, courseLink(s.sum.debts)] })), 'var(--g5)') : h('p', { class: 'empty' }, 'Không có học viên nào nợ tín chỉ.'),
          all.debtors > 0 && h('a', { class: 'link', href: '#/theo-doi' }, 'Tất cả học viên nợ môn')))
    ];
  }
  /** Dải số liệu chính ở đầu trang. */
  const summary = items => h('dl', { class: 'score' }, items.map(([t, v, bad]) => h('div', {}, h('dt', {}, t), h('dd', { class: bad && 'red' }, v))));

  /* ---------- Danh sách học viên ---------- */
  function listView() {
    const f = filters, p = f.p || '', by = f.sort || 'name';
    const shown = db.students.filter(s => (!f.cls || s.cls === f.cls) && (!f.rank || rankOf(avgOf(s, p)) === f.rank) && (!f.q || plain(Object.values(s.info).join(' ')).includes(plain(f.q))));
    if (by === 'avg') shown.sort((a, b) => (avgOf(b, p) ?? -1) - (avgOf(a, p) ?? -1));
    if (by === 'debt') shown.sort((a, b) => b.sum.debtTc - a.sum.debtTc || b.sum.debts.length - a.sum.debts.length);
    const refocus = at => { render(); const n = app.querySelector('input[type=search]'); n.focus(); if (at != null) n.setSelectionRange(at, at); };
    const search = h('input', { type: 'search', placeholder: 'Tìm tên, mã số, quê quán', 'aria-label': 'Tìm học viên', value: f.q || '',
      oninput: e => { filters.q = e.target.value; if (!e.isComposing) refocus(e.target.selectionStart); }, oncompositionend: e => { filters.q = e.target.value; refocus(); } });
    // Luôn hiện từng năm học và toàn khoá; chọn một học kỳ thì thêm cột của học kỳ đó
    const cols = [...(p.startsWith('t') ? [[p, periodName(p)]] : []), ...db.years.map(y => [y.key, y.short]), ['', 'Toàn khoá']];
    return [
      h('div', { class: 'head' }, h('h1', {}, 'Học viên'),
        h('div', { class: 'tools no-print' }, db.role === ADMIN && h('button', { class: 'btn main', onclick: () => editStudent() }, 'Thêm học viên'), h('button', { class: 'btn', onclick: e => exportStudents(shown, e.target) }, 'Xuất Excel'))),
      h('div', { class: 'tools filter no-print' }, search,
        db.classes.length > 1 && select(classOptions(), f.cls || '', v => setFilter('cls', v), 'Lớp'),
        select(periodOptions('Điểm toàn khoá'), p, v => setFilter('p', v), 'Khoảng thời gian'),
        select([['', 'Mọi xếp loại'], ...RANKS.map(x => [x.name, x.name])], f.rank || '', v => setFilter('rank', v), 'Xếp loại'),
        select([['name', 'Xếp theo tên'], ['avg', 'Điểm cao trước'], ['debt', 'Nợ nhiều trước']], by, v => setFilter('sort', v), 'Sắp xếp'),
        (f.q || f.cls || f.rank || p) && h('button', { class: 'link', onclick: () => { filters = {}; render(); } }, 'Bỏ lọc')),
      h('p', { class: 'sub', style: { margin: '0 0 6px' } }, `${shown.length} học viên, xếp loại theo điểm ${periodName(p)}`),
      shown.length ? table(['Học viên', db.classes.length > 1 && ['Lớp', 'hide-s'], ...cols.map(([k, t]) => [t, k === p ? 'n' : 'n hide-s']), ['Xếp loại', 'hide-s'], 'Nợ', ['', 'no-print']].filter(Boolean), shown.map(s => h('tr', {},
        td('', h('a', { class: 'name', href: studentPath(s) + '/thong-tin' }, s.name), h('div', { class: 'sub' }, s.id), h('div', { class: 'only-s' }, rankChip(rankOf(avgOf(s, p))))), db.classes.length > 1 && td('hide-s', s.cls),
        cols.map(([k]) => td(k === p ? 'n on' : 'n hide-s', num(avgOf(s, k)))), td('hide-s', rankChip(rankOf(avgOf(s, p)))), td('red', debtText(s)),
        td('no-print', h('a', { class: 'link', href: studentPath(s) }, 'Bảng điểm'))))) : h('p', { class: 'empty' }, 'Không có học viên nào khớp. Thử bỏ bớt điều kiện lọc.')
    ];
  }

  /* ---------- Một học viên ---------- */
  /** base có giá trị thì hiện thanh chuyển mục; học viên thường đã có ba mục này trên thanh điều hướng. */
  function studentView(s, tab, base) {
    if (!s) return [h('h1', {}, 'Không tìm thấy học viên'), h('p', { class: 'lead' }, 'Mã số không tồn tại hoặc bạn không có quyền xem.')];
    const x = s.sum, now = OWN_TABS.some(t => t[0] === tab) ? tab : 'bang-diem', other = path()[0] === 'hoc-vien';
    return [
      h('div', { class: 'head' }, h('div', {}, other && h('a', { class: 'link no-print', href: '#/hoc-vien' }, 'Danh sách học viên'), h('h1', {}, s.name), h('p', { class: 'lead' }, `${s.id}, lớp ${s.cls}`)),
        h('div', { class: 'tools no-print' }, now === 'bang-diem' && x.terms.length > 0 && h('button', { class: 'btn', onclick: () => print() }, 'In bảng điểm'),
          now === 'thong-tin' && db.role === ADMIN && [accountButton(s, 'btn'), h('button', { class: 'btn main', onclick: () => editStudent(s) }, 'Sửa thông tin')])),
      summary([['Trung bình tích luỹ', num(x.avg)], ['Tổng tín chỉ', x.tc], ['Đang nợ', x.debtTc ? x.debtTc + ' tín chỉ' : x.debts.length ? x.debts.length + ' môn' : 'Không', x.debts.length], ['Xếp loại chung', rankChip(x.rank)]]),
      base && h('div', { class: 'tabs no-print' }, OWN_TABS.map(([k, t]) => h('a', { href: base + k, 'aria-current': k === now && 'page' }, t))),
      ...(now === 'bang-diem' ? transcript(s) : now === 'thong-tin' ? [h('dl', { class: 'facts' }, db.headers.map(k => h('div', {}, h('dt', {}, k), h('dd', {}, s.info[k] || h('span', { class: 'sub' }, 'Chưa có')))))] : planner(s))
    ];
  }

  /** Bảng điểm theo cấp: năm học, trong đó là học kỳ, trong đó là môn học. */
  function transcript(s) {
    const x = s.sum;
    if (!x.terms.length) return [h('p', { class: 'empty' }, 'Chưa có điểm nào.')];
    const row = c => {
      const tries = c.tries.filter(g => g.letter);
      return h('tr', { class: c.state === 'debt' && 'owed' }, td('', c.name,
        c.state === 'debt' && h('span', { class: 'tag' }, 'Đang nợ'),
        tries.length > 1 && h('div', { class: 'sub' }, 'Điểm các lần: ' + tries.map(g => mark(g.ten)).join(', '))),
      td('n', c.tc), td('n', c.best ? mark(c.best.ten) : h('span', { class: 'sub' }, 'Chưa có')));
    };
    return [
      ...x.years.map((y, i) => h('section', { class: 'year' }, h('h2', {}, 'Năm thứ ' + (i + 1), h('small', {}, y.name)),
        h('div', { class: 'terms' }, y.terms.map(t => h('div', { class: 'term' }, h('h3', {}, t.name),
          table(['Môn học', ['TC', 'n'], ['Điểm', 'n']], [t.courses.map(row), h('tr', { class: 'avg' }, td('', 'Trung bình ' + t.name.toLowerCase(), ' ', rankChip(rankOf(t.avg))), td('n', t.tc), td('n', num(t.avg)))])))),
        h('p', { class: 'yearavg' }, h('span', {}, 'Trung bình năm học'), h('b', {}, num(y.avg)), rankChip(rankOf(y.avg))))),
      h('p', { class: 'sub' }, 'Môn thi lại được tính ở học kỳ học lần đầu, lấy điểm cao nhất. Môn 0 tín chỉ là môn điều kiện, không tính vào trung bình.'),
      x.terms.length > 1 && h('section', { class: 'panel no-print' }, h('h2', {}, 'Trung bình qua các học kỳ'), trend([{ name: s.name, of: k => avgOf(s, k) }]))
    ];
  }

  /** Dự tính: nhập điểm mong đợi cho môn nợ, môn chưa có điểm và môn sắp học. */
  function planner(s) {
    const x = s.sum, rows = [...x.debts, ...x.pending].filter(c => c.tc > 0).map(c => ({ course: c, name: c.name, tc: c.tc, ten: '' }));
    if (!rows.length) rows.push({ name: '', tc: 3, ten: '' });
    const body = h('tbody'), result = h('div', { class: 'result', 'aria-live': 'polite' });
    let target = '8', remain = '';
    function update() {
      const best = x.courses.filter(c => c.best).map(c => c.best);
      rows.forEach(k => {
        const ten = parseFloat(String(k.ten).replace(',', '.')), tc = Number(k.tc);
        if (!(ten >= 0 && ten <= 10) || !(tc > 0)) return;
        const g = { tc, ten, letter: '-' }, i = k.course && k.course.best ? best.indexOf(k.course.best) : -1;
        if (i < 0) best.push(g); else if (ten > best[i].ten) best[i] = g;
      });
      const g = average(best);
      result.replaceChildren(h('span', {}, 'Tích luỹ dự tính'), h('b', {}, num(g)), rankChip(rankOf(g)), h('span', { class: 'sub' }, 'Hiện tại ' + num(x.avg)));
    }
    function draw() {
      body.replaceChildren(...rows.map(k => h('tr', {}, td('', k.course ? k.name : h('input', { class: 'wide', value: k.name, placeholder: 'Tên môn', 'aria-label': 'Tên môn', oninput: e => { k.name = e.target.value; } })),
        td('n', k.course ? k.tc : h('input', { type: 'number', min: 1, max: 15, value: k.tc, 'aria-label': 'Số tín chỉ', oninput: e => { k.tc = e.target.value; update(); } })),
        td('n', h('input', { inputmode: 'decimal', placeholder: '0 đến 10', value: k.ten, 'aria-label': 'Điểm dự kiến ' + k.name, oninput: e => { k.ten = e.target.value; update(); } })))));
      update();
    }
    const out = h('b', {}, '–'), tip = h('span', { class: 'sub' });
    function drawGoal() {
      const n = needed(x, Number(target), Number(remain));
      out.textContent = n == null ? '–' : num(Math.max(0, n));
      tip.textContent = n == null ? 'Nhập số tín chỉ còn phải học.' : n > 10 ? 'Vượt quá 10 nên không thể đạt mốc này.' : n < PASS ? 'Chỉ cần qua hết các môn còn lại.' : 'mỗi môn, tính trên các tín chỉ còn lại.';
    }
    draw();
    drawGoal();
    return [h('div', { class: 'cols' },
      h('section', { class: 'panel' }, h('h2', {}, 'Nếu đạt điểm này'), h('p', { class: 'sub' }, 'Nhập điểm dự kiến để xem trung bình tích luỹ thay đổi. Không lưu lại.'),
        h('div', { class: 'scroll' }, h('table', { class: 'plan' }, h('thead', {}, h('tr', {}, h('th', {}, 'Môn'), h('th', { class: 'n' }, 'Tín chỉ'), h('th', { class: 'n' }, 'Điểm'))), body)),
        h('button', { class: 'link', onclick: () => { rows.push({ name: '', tc: 3, ten: '' }); draw(); } }, 'Thêm môn'), result),
      h('section', { class: 'panel' }, h('h2', {}, 'Muốn đạt xếp loại'), h('p', { class: 'sub' }, 'Tính điểm trung bình cần có ở những môn còn lại.'),
        h('div', { class: 'tools', style: { margin: '14px 0' } }, select(RANKS.slice(0, 4).map(k => [String(k.min), k.name + ' (từ ' + k.min + ')']), target, v => { target = v; drawGoal(); }, 'Mục tiêu'), h('span', {}, 'khi còn'),
          h('input', { type: 'number', min: 1, max: 300, style: { width: '92px' }, 'aria-label': 'Số tín chỉ còn lại', oninput: e => { remain = e.target.value; drawGoal(); } }), h('span', {}, 'tín chỉ')),
        h('div', { class: 'result' }, h('span', {}, 'Cần trung bình'), out, tip)))];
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
    const tab = filters.tab || 'debt', p = filters.p || '', cls = filters.cls || '', rows = [];
    db.students.filter(s => !cls || s.cls === cls).forEach(s => s.sum.courses.forEach(c => {
      const graded = c.tries.filter(g => g.letter);
      if (tab === 'debt' && c.state === 'debt' && inPeriod(c.tries[0], p)) rows.push({ s, c, g: c.best });
      if (tab === 'fail') graded.forEach(g => { if (g.letter === 'F' && inPeriod(g, p)) rows.push({ s, c, g }); });
      if (tab === 'again' && graded.length > 1 && inPeriod(graded[graded.length - 1], p)) rows.push({ s, c, g: graded[graded.length - 1] });
    }));
    const who = s => td('', h('a', { class: 'name', href: studentPath(s) }, s.name), h('div', { class: 'sub' }, s.id));
    const multi = db.classes.length > 1;
    let heads, body;
    if (tab === 'debt') {
      const by = new Map();
      rows.forEach(x => by.has(x.s) ? by.get(x.s).push(x.c) : by.set(x.s, [x.c]));
      heads = ['Học viên', multi && ['Lớp', 'hide-s'], 'Môn đang nợ', ['Tín chỉ nợ', 'n']];
      body = [...by].map(([s, cs]) => ({ s, cs, tc: cs.reduce((a, c) => a + c.tc, 0) })).sort((a, b) => b.tc - a.tc || b.cs.length - a.cs.length)
        .map(x => h('tr', {}, who(x.s), multi && td('hide-s', x.s.cls), td('', x.cs.map(c => h('div', {}, c.name, h('span', { class: 'sub' }, c.tc ? ` ${c.tc} TC` : ' điều kiện')))), td('n red', x.tc)));
    } else {
      heads = ['Học viên', multi && ['Lớp', 'hide-s'], 'Môn', ['Học kỳ', 'hide-s'], tab === 'again' && ['Lần đầu', 'n'], [tab === 'again' ? 'Lần cuối' : 'Điểm', 'n'], 'Hiện tại'];
      body = rows.map(({ s, c, g }) => h('tr', {}, who(s), multi && td('hide-s', s.cls), td('', c.name), td('hide-s', g.term.short), tab === 'again' && td('n', mark(c.tries[0].ten)), td('n', mark(g.ten)), td(c.state === 'pass' ? '' : 'red', c.state === 'pass' ? 'Đã đạt' : 'Đang nợ')));
    }
    return [
      h('div', { class: 'head' }, h('h1', {}, 'Trượt và thi lại'),
        h('div', { class: 'tools no-print' }, multi && select(classOptions(), cls, v => setFilter('cls', v), 'Lớp'), select(periodOptions('Toàn khoá'), p, v => setFilter('p', v), 'Thời gian'),
          h('button', { class: 'btn', onclick: e => exportRows('Trượt và thi lại', rows.map(x => ({ 'Mã SV': x.s.id, 'Họ và tên': x.s.name, 'Lớp': x.s.cls, 'Môn học': x.c.name, 'Số tín chỉ': x.c.tc, 'Học kỳ': x.g.sem, 'Điểm': x.g.ten, 'Hiện tại': x.c.state === 'pass' ? 'Đã đạt' : 'Đang nợ' })), e.target) }, 'Xuất Excel'))),
      h('div', { class: 'tabs no-print' }, [['debt', 'Đang nợ'], ['fail', 'Đã trượt'], ['again', 'Đã thi lại']].map(([k, t]) => h('button', { 'aria-pressed': String(k === tab), onclick: () => setFilter('tab', k) }, t))),
      h('p', { class: 'sub', style: { margin: '0 0 6px' } }, `${new Set(rows.map(x => x.s)).size} học viên, ${rows.length} lượt môn`),
      body.length ? table(heads.filter(Boolean), body) : h('p', { class: 'empty' }, 'Không có học viên nào trong danh sách này.')
    ];
  }

  /* ---------- Môn học ---------- */
  function courseStats(list, p) {
    const m = new Map();
    list.forEach(s => s.sum.courses.forEach(c => {
      const g = c.tries.find(t => t.letter); // tỉ lệ trượt và điểm trung bình tính theo lần học đầu
      if (!g || !inPeriod(c.tries[0], p)) return;
      if (!m.has(c.key)) m.set(c.key, { name: c.name, tc: c.tc, classes: new Set(), taken: 0, failed: 0, debt: 0, ten: 0 });
      const x = m.get(c.key);
      x.classes.add(s.cls);
      x.taken++;
      x.ten += Number(g.ten);
      if (g.letter === 'F') x.failed++;
      if (c.state === 'debt') x.debt++;
    }));
    return [...m.values()];
  }
  function courseView() {
    const cls = filters.cls || '', p = filters.p || '', by = filters.csort || 'fail', multi = db.classes.length > 1;
    const list = courseStats(db.students.filter(s => !cls || s.cls === cls), p), name = (a, b) => a.name.localeCompare(b.name, 'vi');
    list.sort(by === 'fail' ? (a, b) => b.failed / b.taken - a.failed / a.taken || name(a, b) : by === 'avg' ? (a, b) => a.ten / a.taken - b.ten / b.taken : name);
    return [
      h('div', { class: 'head' }, h('h1', {}, 'Môn học'),
        h('div', { class: 'tools no-print' }, multi && select(classOptions(), cls, v => setFilter('cls', v), 'Lớp'), select(periodOptions('Toàn khoá'), p, v => setFilter('p', v), 'Thời gian'),
          select([['fail', 'Trượt nhiều trước'], ['avg', 'Điểm thấp trước'], ['name', 'Theo tên môn']], by, v => setFilter('csort', v), 'Sắp xếp'))),
      h('p', { class: 'sub', style: { margin: '0 0 6px' } }, `${list.length} môn. Điểm trung bình và tỉ lệ trượt tính theo lần học đầu.`),
      list.length ? table(['Môn', ['TC', 'n'], multi && ['Lớp', 'hide-s'], ['Số học viên', 'n hide-s'], ['Điểm TB', 'n'], ['Trượt', 'n'], ['Còn nợ', 'n']].filter(Boolean), list.map(c => h('tr', {}, td('', c.name), td('n', c.tc),
        multi && td('sub hide-s', c.classes.size === db.classes.length ? 'Tất cả' : [...c.classes].join(', ')), td('n hide-s', c.taken), td('n', num(c.ten / c.taken)),
        td(c.failed ? 'n red' : 'n', c.failed ? `${c.failed} (${pct(c.failed, c.taken)})` : '0'), td('n', c.debt)))) : h('p', { class: 'empty' }, 'Chưa có điểm môn nào.')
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
  const exportStudents = (list, b) => exportRows('Danh sách học viên', list.map(s => ({ ...s.info,
    ...Object.fromEntries(periodOptions('Toàn khoá').slice(1).concat([['', 'Toàn khoá']]).map(([p, n]) => ['TB ' + n, avgOf(s, p) == null ? '' : round2(avgOf(s, p))])),
    'Xếp loại': s.sum.rank || '', 'Tín chỉ nợ': s.sum.debtTc, 'Môn đang nợ': courseLink(s.sum.debts) })), b);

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
      h('p', { class: 'sub', style: { margin: '12px 0' } }, 'Học viên bắt buộc phải tự đổi mật khẩu này ngay khi đăng nhập.'),
      h('p', { class: 'err', role: 'alert' }),
      h('div', { class: 'tools' }, h('button', { type: 'button', class: 'btn', onclick: () => d.close() }, 'Huỷ'), h('button', { type: 'submit', class: 'btn main' }, old ? 'Đổi mật khẩu' : 'Cấp tài khoản'))), async v => {
      const pass = v.pass.trim();
      db.accounts = (await call('setPassword', { id: s.id, pass, role: v.role })).accounts;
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
          td('hide-s', !a ? '' : a.blocked ? h('span', { class: 'red' }, 'Đã khoá') : a.locked ? h('span', { class: 'red' }, 'Tạm khoá do nhập sai') : a.mustChange ? 'Chờ đổi mật khẩu' : 'Đang dùng'),
          td('acts', accountButton(s, 'link'), a && a.role !== ADMIN && (a.locked ? h('button', { class: 'link', onclick: () => act('unlock', { id: s.id }, 'Đã mở khoá.') }, 'Mở khoá') : h('button', { class: 'link', onclick: () => act('block', { id: s.id }, 'Đã khoá tài khoản của ' + s.name + '.') }, 'Khoá'))));
      }))
    ];
  }

  /* ---------- Khởi động ---------- */
  if (token) { waiting(); start(); } else loginView();
})();
