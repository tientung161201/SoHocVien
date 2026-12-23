/* Đọc tệp điểm và tính toán. Không đụng tới giao diện nên kiểm thử được độc lập. */
(function (root) {
  'use strict';

  const RANKS = [
    { name: 'Xuất sắc', min: 3.6 }, { name: 'Giỏi', min: 3.2 }, { name: 'Khá', min: 2.5 },
    { name: 'Trung bình khá', min: 2.3 }, { name: 'Trung bình', min: 2.0 }, { name: 'Yếu', min: 0 }
  ];
  const SCALE = [[9, 'A+', 4], [8.5, 'A', 3.7], [8, 'B+', 3.5], [7, 'B', 3], [6.5, 'C+', 2.5], [5.5, 'C', 2], [5, 'D+', 1.5], [4, 'D', 1], [0, 'F', 0]];

  const clean = s => String(s == null ? '' : s).normalize('NFC').replace(/\s+/g, ' ').trim();
  const plain = s => clean(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase();
  const round2 = n => Math.round((n + 1e-9) * 100) / 100;
  const rankOf = g => g == null ? null : RANKS.find(r => round2(g) >= r.min).name;
  const fromTen = h => { const x = SCALE.find(r => h >= r[0] - 1e-9); return { letter: x[1], four: x[2] }; };

  /** Tách tên học kỳ như "Học kỳ phụ (1) Học kỳ 1 năm học 2024 - 2025". */
  function term(name) {
    const y = /(\d{4})\s*-\s*(\d{4})/.exec(name);
    const n = /(?:học kỳ|hk)\s*(\d)(?!\d)/i.exec(name.replace(/phụ\s*(\(\d+\))?/i, ''));
    const summer = /hè/i.test(name), extra = summer || /phụ/i.test(name);
    const no = n ? Number(n[1]) : summer ? 2 : 1;
    const years = y ? y[1].slice(2) + '–' + y[2].slice(2) : '';
    return {
      name, extra, year: y ? y[1] : '', yearName: y ? 'Năm học ' + y[1] + ' - ' + y[2] : 'Chưa rõ năm học', order: (y ? Number(y[1]) : 0) * 10 + no * 2 + (extra ? 1 : 0),
      short: (summer ? 'Hè ' : extra ? 'Phụ HK' + no + ' ' : 'HK' + no + ' ') + years
    };
  }

  /** Bảng điểm toàn khoá: mỗi học viên một khối bắt đầu bằng "Họ và tên:". */
  function parseTranscript(rows) {
    const students = [], grades = [], warnings = [];
    let s = null, sem = '';
    const after = v => clean(String(v).slice(String(v).indexOf(':') + 1));
    rows.forEach((r, i) => {
      const cells = r.map(clean);
      const a = cells[0] || '';
      if (/^Họ và tên\s*:/i.test(a)) {
        s = { 'Họ và tên': after(a) };
        s.row = i + 1;
        students.push(s);
        sem = '';
      }
      if (s) {
        cells.forEach(c => {
          const m = /^(Mã SV|Mã HV|Mã sinh viên|Mã học viên|Ngày sinh|Hình thức đào tạo|Ngành|Lớp)\s*:/i.exec(c);
          if (!m) return;
          const k = /^Mã/i.test(m[1]) ? 'Mã SV' : m[1][0].toUpperCase() + m[1].slice(1);
          if (!s[k]) s[k] = after(c);
        });
      }
      if (/^Học kỳ/i.test(a)) { sem = a; return; }
      const course = cells[1] || '', tc = r[8];
      if (!s || !sem || !course || typeof tc !== 'number' || /^Trung bình/i.test(course)) return;
      const letter = cells[16] || '';
      grades.push([s['Mã SV'], sem, course, tc, letter && r[14] != null ? r[14] : '', letter && r[15] != null ? r[15] : '', letter]);
      if (!letter) warnings.push(s['Họ và tên'] + ': ' + course + ' (' + term(sem).short + ') chưa có điểm');
    });
    const bad = students.filter(x => !x['Mã SV'] || !x['Lớp']);
    if (bad.length) throw new Error('Có học viên thiếu mã hoặc lớp, dòng ' + bad.map(x => x.row).join(', ') + '.');
    students.forEach(x => delete x.row);
    return { kind: 'grades', students, grades, warnings };
  }

  /** Danh sách thông tin học viên: có dòng tiêu đề chứa "Mã SV" và "Họ và tên". */
  function parseRoster(rows) {
    const at = rows.findIndex(r => r.some(c => /^(mã (sv|hv|sinh viên|học viên))$/i.test(clean(c))));
    if (at < 0) return null;
    const heads = rows[at].map(c => { const h = clean(c); return /^mã (sv|hv|sinh viên|học viên)$/i.test(h) ? 'Mã SV' : /^họ (và )?tên$/i.test(h) ? 'Họ và tên' : h; });
    const students = rows.slice(at + 1).map(r => {
      const s = {};
      heads.forEach((h, c) => { if (h && clean(r[c])) s[h] = clean(r[c]); });
      return s;
    }).filter(s => s['Mã SV']);
    return students.length ? { kind: 'roster', students, grades: [], warnings: [] } : null;
  }

  function parseSheet(rows) {
    if (rows.some(r => /^Họ và tên\s*:/i.test(clean(r[0])))) return parseTranscript(rows);
    const roster = parseRoster(rows);
    if (roster) return roster;
    throw new Error('Không nhận ra cấu trúc tệp. Cần bảng điểm toàn khoá, hoặc danh sách có cột "Mã SV".');
  }

  const average = (list, field) => {
    const l = list.filter(g => g.tc > 0 && g.letter);
    const tc = l.reduce((x, g) => x + g.tc, 0);
    return tc ? l.reduce((x, g) => x + g.tc * g[field], 0) / tc : null;
  };

  /** Tổng hợp một học viên. Môn học nhiều lần thì lấy lần có điểm cao nhất. */
  function summarize(list) {
    const terms = new Map(), courses = new Map();
    list.forEach(g => {
      if (!terms.has(g.sem)) terms.set(g.sem, Object.assign(term(g.sem), { list: [] }));
      terms.get(g.sem).list.push(g);
      const k = plain(g.course);
      if (!courses.has(k)) courses.set(k, { key: k, name: g.course, tries: [] });
      courses.get(k).tries.push(g);
    });
    const T = [...terms.values()].sort((a, b) => a.order - b.order);
    T.forEach(t => { t.gpa4 = average(t.list, 'four'); t.gpa10 = average(t.list, 'ten'); t.tc = t.list.reduce((x, g) => x + g.tc, 0); });
    const C = [...courses.values()];
    C.forEach(c => {
      c.tries.sort((a, b) => terms.get(a.sem).order - terms.get(b.sem).order);
      const graded = c.tries.filter(g => g.letter);
      c.best = graded.reduce((b, g) => !b || g.four > b.four || (g.four === b.four && g.ten > b.ten) ? g : b, null);
      c.tc = c.tries[c.tries.length - 1].tc;
      c.state = !c.best ? 'pending' : c.best.letter === 'F' ? 'debt' : 'pass';
      c.failed = graded.filter(g => g.letter === 'F').length;
    });
    // Trung bình năm học: gộp mọi học kỳ trong năm (kể cả kỳ phụ, kỳ hè), môn học lại trong năm lấy lần cao nhất
    const Y = [...new Set(T.map(t => t.year))].map(year => {
      const inYear = T.filter(t => t.year === year), top = new Map();
      inYear.forEach(t => t.list.forEach(g => {
        const k = plain(g.course), o = top.get(k);
        if (g.letter && (!o || g.four > o.four || (g.four === o.four && g.ten > o.ten))) top.set(k, g);
      }));
      const list = [...top.values()];
      return { key: 'y' + year, name: inYear[0].yearName, short: 'Năm ' + inYear[0].short.split(' ').pop(), gpa4: average(list, 'four'), gpa10: average(list, 'ten'), tc: list.reduce((x, g) => x + g.tc, 0) };
    });
    const best = C.filter(c => c.best).map(c => c.best);
    const debts = C.filter(c => c.state === 'debt');
    const gpa4 = average(best, 'four');
    return {
      terms: T, years: Y, courses: C, debts, pending: C.filter(c => c.state === 'pending'),
      retakes: C.filter(c => c.tries.filter(g => g.letter).length > 1),
      gpa4, gpa10: average(best, 'ten'), rank: rankOf(gpa4),
      doneTc: C.filter(c => c.state === 'pass').reduce((x, c) => x + c.tc, 0),
      debtTc: debts.reduce((x, c) => x + c.tc, 0)
    };
  }

  /** Điểm cần đạt trung bình ở số tín chỉ còn lại để chạm mốc. */
  function needed(sum, target, remaining) {
    const l = sum.courses.filter(c => c.best && c.tc > 0);
    const tc = l.reduce((x, c) => x + c.tc, 0), pts = l.reduce((x, c) => x + c.tc * c.best.four, 0);
    return remaining > 0 ? (target * (tc + remaining) - pts) / remaining : null;
  }

  root.Calc = { RANKS, SCALE, clean, plain, round2, rankOf, fromTen, term, parseSheet, summarize, average, needed };
})(typeof window === 'undefined' ? globalThis : window);
