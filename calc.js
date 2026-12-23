/* Đọc tệp điểm và tính toán. Không đụng tới giao diện nên kiểm thử được độc lập. */
(function (root) {
  'use strict';

  // Xếp loại theo điểm trung bình hệ 10. Muốn đổi mốc chỉ cần sửa cột min.
  const RANKS = [
    { name: 'Xuất sắc', min: 9 }, { name: 'Giỏi', min: 8 }, { name: 'Khá', min: 7 },
    { name: 'Trung bình', min: 5 }, { name: 'Yếu', min: 0 }
  ];
  const PASS = 4; // dưới 4,0 là trượt (điểm F)

  const clean = s => String(s == null ? '' : s).normalize('NFC').replace(/\s+/g, ' ').trim();
  const plain = s => clean(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase();
  const round2 = n => Math.round((n + 1e-9) * 100) / 100;
  const rankOf = g => g == null ? null : RANKS.find(r => round2(g) >= r.min).name;
  /** Tách tên học kỳ như "Học kỳ phụ (1) Học kỳ 1 năm học 2024 - 2025". */
  function term(name) {
    const y = /(\d{4})\s*-\s*(\d{4})/.exec(name);
    const n = /(?:học kỳ|hk)\s*(\d)(?!\d)/i.exec(name.replace(/phụ\s*(\(\d+\))?/i, ''));
    const summer = /hè/i.test(name), extra = summer || /phụ/i.test(name);
    const no = n ? Number(n[1]) : summer ? 2 : 1;
    const years = y ? y[1].slice(2) + '–' + y[2].slice(2) : '';
    return {
      name, extra, no, years, main: 't' + (y ? y[1] : '') + '-' + no, year: y ? y[1] : '', yearName: y ? 'Năm học ' + y[1] + ' - ' + y[2] : 'Chưa rõ năm học', order: (y ? Number(y[1]) : 0) * 10 + no * 2 + (extra ? 1 : 0),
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

  const average = list => {
    const l = list.filter(g => g.tc > 0 && g.letter);
    const tc = l.reduce((x, g) => x + g.tc, 0);
    return tc ? l.reduce((x, g) => x + g.tc * g.ten, 0) / tc : null;
  };
  const sumTc = list => list.reduce((x, c) => x + c.tc, 0);

  /**
   * Tổng hợp một học viên theo cấp: môn trong học kỳ, học kỳ trong năm học, năm học trong khoá.
   * Môn học nhiều lần chỉ tính một lần: đặt ở học kỳ học đầu tiên, lấy điểm cao nhất.
   */
  function summarize(list) {
    const courses = new Map();
    list.forEach(g => {
      const k = plain(g.course);
      if (!courses.has(k)) courses.set(k, { key: k, name: g.course, tries: [] });
      courses.get(k).tries.push(Object.assign(g, { term: term(g.sem) }));
    });
    const C = [...courses.values()], years = new Map();
    C.forEach(c => {
      c.tries.sort((a, b) => a.term.order - b.term.order);
      const graded = c.tries.filter(g => g.letter);
      c.best = graded.reduce((b, g) => !b || g.ten > b.ten ? g : b, null);
      c.tc = c.tries[c.tries.length - 1].tc;
      c.state = !c.best ? 'pending' : c.best.letter === 'F' ? 'debt' : 'pass';
      const t = c.tries[0].term;
      if (!years.has(t.year)) years.set(t.year, { key: 'y' + t.year, name: t.yearName, short: 'Năm ' + t.years, year: t.year, terms: new Map() });
      const y = years.get(t.year);
      if (!y.terms.has(t.main)) y.terms.set(t.main, { key: t.main, no: t.no, name: 'Học kỳ ' + t.no, short: 'HK' + t.no + ' ' + t.years, courses: [] });
      y.terms.get(t.main).courses.push(c);
    });
    const best = cs => cs.filter(c => c.best).map(c => c.best);
    const Y = [...years.values()].sort((a, b) => a.year.localeCompare(b.year));
    Y.forEach(y => {
      y.terms = [...y.terms.values()].sort((a, b) => a.no - b.no);
      y.terms.forEach(t => { t.avg = average(best(t.courses)); t.tc = sumTc(t.courses); });
      const all = y.terms.flatMap(t => t.courses);
      y.avg = average(best(all));
      y.tc = sumTc(all);
    });
    const debts = C.filter(c => c.state === 'debt'), avg = average(best(C));
    return {
      years: Y, terms: Y.flatMap(y => y.terms), courses: C, debts, pending: C.filter(c => c.state === 'pending'),
      retakes: C.filter(c => c.tries.filter(g => g.letter).length > 1),
      avg, rank: rankOf(avg), tc: sumTc(C), debtTc: sumTc(debts)
    };
  }

  /** Điểm cần đạt trung bình ở số tín chỉ còn lại để chạm mốc. */
  function needed(sum, target, remaining) {
    const l = sum.courses.filter(c => c.best && c.tc > 0), tc = sumTc(l), pts = l.reduce((x, c) => x + c.tc * c.best.ten, 0);
    return remaining > 0 ? (target * (tc + remaining) - pts) / remaining : null;
  }

  root.Calc = { RANKS, PASS, clean, plain, round2, rankOf, term, parseSheet, summarize, average, needed };
})(typeof window === 'undefined' ? globalThis : window);
