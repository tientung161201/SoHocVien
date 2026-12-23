/**
 * Máy chủ của Sổ học viên. Dán vào Tiện ích mở rộng > Apps Script của bảng tính.
 *
 * Mọi quyền xem và sửa đều kiểm tra tại đây, trang web chỉ hiển thị thứ máy chủ trả về:
 *   Quản trị viên xem và sửa tất cả; Lớp trưởng xem lớp mình; Học viên xem bản thân.
 */
const SH_STUDENTS = 'Học viên';
const SH_GRADES = 'Bảng điểm';
const SH_ACCOUNTS = 'Tài khoản';
const SH_LOG = 'Nhật ký';

const STUDENT_HEADERS = ['Mã SV', 'Họ và tên', 'Ngày sinh', 'Lớp', 'Ngành', 'Hình thức đào tạo', 'Cấp bậc', 'Chức vụ',
  'Ngày nhập ngũ', 'Quê quán', 'Số điện thoại', 'Email', 'Người thân liên hệ', 'Ghi chú'];
const GRADE_HEADERS = ['Mã SV', 'Họ và tên', 'Lớp', 'Học kỳ', 'Môn học', 'Số tín chỉ', 'Hệ 10', 'Hệ 4', 'Điểm chữ'];
const ACCOUNT_HEADERS = ['Tên đăng nhập', 'Vai trò', 'Muối', 'Mã băm', 'Phải đổi mật khẩu', 'Phiên bản', 'Số lần sai', 'Khoá đến'];
const LOG_HEADERS = ['Thời gian', 'Tài khoản', 'Việc', 'Chi tiết'];

const ADMIN = 'Quản trị viên', LEADER = 'Lớp trưởng', STUDENT = 'Học viên';
const PRIVATE_HEADER = /^ghi chú/i;     // cột chỉ quản trị viên thấy
const SESSION_HOURS = 8;
const MAX_WRONG = 5, LOCK_MINUTES = 15;
const HASH_ROUNDS = 100;
const BLOCKED = 9e15; // mốc thời gian ghi vào "Khoá đến" khi quản trị viên khoá hẳn

/* ===== Thực đơn trong bảng tính ===== */

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Sổ học viên')
    .addItem('1. Thiết lập các trang tính', 'setup')
    .addItem('2. Đặt mật khẩu quản trị viên', 'setAdminPassword')
    .addToUi();
}

function setup() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  [[SH_STUDENTS, STUDENT_HEADERS], [SH_GRADES, GRADE_HEADERS], [SH_ACCOUNTS, ACCOUNT_HEADERS], [SH_LOG, LOG_HEADERS]]
    .forEach(function (x, i) {
      let sh = ss.getSheetByName(x[0]);
      if (!sh) sh = ss.insertSheet(x[0], i);
      if (sh.getLastRow() === 0) {
        sh.getRange(1, 1, 1, x[1].length).setValues([x[1]]).setFontWeight('bold');
        sh.setFrozenRows(1);
        if (i !== 1) sh.getRange(1, 1, sh.getMaxRows(), x[1].length).setNumberFormat('@');
        else sh.getRange(1, 1, sh.getMaxRows(), 5).setNumberFormat('@');
      }
    });
  const props = PropertiesService.getScriptProperties();
  if (!props.getProperty('SECRET')) {
    props.setProperty('SECRET', Utilities.getUuid() + Utilities.getUuid());
  }
  ss.getSheetByName(SH_ACCOUNTS).hideSheet();
}

function setAdminPassword() {
  const ui = SpreadsheetApp.getUi();
  setup();
  const r = ui.prompt('Mật khẩu quản trị viên', 'Tên đăng nhập là admin. Nhập mật khẩu mới, ít nhất 10 ký tự:', ui.ButtonSet.OK_CANCEL);
  if (r.getSelectedButton() !== ui.Button.OK) return;
  const pass = r.getResponseText().trim();
  if (pass.length < 10) { ui.alert('Mật khẩu phải có ít nhất 10 ký tự.'); return; }
  savePassword_(readAccounts_(), 'admin', pass, ADMIN, false);
  ui.alert('Đã lưu. Đăng nhập trên web bằng tài khoản admin.');
}

/* ===== Cổng vào ===== */

function doGet() {
  return json_({ status: 'success', app: 'Sổ học viên' });
}

function doPost(e) {
  let out;
  try {
    const p = JSON.parse(e.postData.contents);
    out = Object.assign({ status: 'success' }, route_(p));
  } catch (err) {
    out = { status: 'error', code: err.code || '', message: err.code || err.shown ? err.message : 'Máy chủ gặp lỗi: ' + err.message };
  }
  return json_(out);
}

function route_(p) {
  if (p.action === 'login') return login_(p);
  const me = authenticate_(p.token);
  if (p.action === 'changePassword') return changePassword_(me, p);
  if (me.mustChange) throw fail_('Bạn cần đổi mật khẩu trước khi tiếp tục.', 'MUST_CHANGE');
  if (p.action === 'data') return data_(me);

  if (me.role !== ADMIN) throw fail_('Tài khoản này không có quyền thực hiện việc đó.', 'FORBIDDEN');
  const admin = {
    importGrades: importGrades_, saveStudents: saveStudents_, deleteStudent: deleteStudent_,
    issuePasswords: issuePasswords_, setPassword: setPassword_, setRole: setRole_, block: block_, unlock: unlock_
  };
  if (!Object.prototype.hasOwnProperty.call(admin, p.action)) throw fail_('Yêu cầu không hợp lệ.');
  return withLock_(function () { return admin[p.action](me, p); });
}

/* ===== Đăng nhập ===== */

function login_(p) {
  const user = String(p.user || '').trim().toLowerCase();
  const pass = String(p.pass || '');
  // Khoá tuần tự để không thể gửi dồn dập nhằm vượt giới hạn số lần sai
  return withLock_(function () {
    const accounts = readAccounts_();
    const a = accounts.map[user];
    const now = Date.now();
    if (a && Number(a.lockedUntil) >= BLOCKED) throw fail_('Tài khoản đã bị quản trị viên khoá.', 'LOCKED');
    if (a && Number(a.lockedUntil) > now) {
      throw fail_('Tài khoản tạm khoá do nhập sai nhiều lần. Thử lại sau ' + Math.ceil((a.lockedUntil - now) / 60000) + ' phút.', 'LOCKED');
    }
    if (!a || !a.hash || hash_(pass, a.salt) !== a.hash) {
      if (a) {
        const wrong = Number(a.wrong || 0) + 1;
        const lock = wrong >= MAX_WRONG;
        accounts.sheet.getRange(a.row, 7, 1, 2).setValues([[lock ? '0' : String(wrong), lock ? String(now + LOCK_MINUTES * 60000) : '']]);
        if (lock) log_(user, 'Khoá tài khoản', 'Nhập sai ' + MAX_WRONG + ' lần');
      }
      throw fail_('Tên đăng nhập hoặc mật khẩu không đúng.', 'LOGIN');
    }
    if (Number(a.wrong) || a.lockedUntil) accounts.sheet.getRange(a.row, 7, 1, 2).setValues([['0', '']]);
    return { token: makeToken_(user, a.version), role: a.role, mustChange: a.mustChange };
  });
}

function changePassword_(me, p) {
  const next = String(p.next || '');
  if (next.length < 8) throw fail_('Mật khẩu mới phải có ít nhất 8 ký tự.');
  if (next.toLowerCase() === me.user) throw fail_('Mật khẩu không được trùng tên đăng nhập.');
  return withLock_(function () {
    const accounts = readAccounts_();
    const a = accounts.map[me.user];
    if (hash_(String(p.current || ''), a.salt) !== a.hash) throw fail_('Mật khẩu hiện tại không đúng.');
    if (next === String(p.current)) throw fail_('Mật khẩu mới phải khác mật khẩu hiện tại.');
    const version = savePassword_(accounts, me.user, next, a.role, false);
    return { token: makeToken_(me.user, version) };
  });
}

function makeToken_(user, version) {
  const body = Utilities.base64EncodeWebSafe(JSON.stringify({ u: user, v: String(version), e: Date.now() + SESSION_HOURS * 3600000 }), Utilities.Charset.UTF_8);
  return body + '.' + sign_('phien|' + body);
}

function authenticate_(token) {
  const parts = String(token || '').split('.');
  const expired = fail_('Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại.', 'AUTH');
  if (parts.length !== 2 || sign_('phien|' + parts[0]) !== parts[1]) throw expired;
  const t = JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(parts[0])).getDataAsString('UTF-8'));
  const a = readAccounts_().map[t.u];
  if (!a || t.e < Date.now() || String(a.version) !== t.v || Number(a.lockedUntil) >= BLOCKED) throw expired;
  return { user: t.u, role: a.role, mustChange: a.mustChange };
}

let secret_ = null; // đọc một lần cho mỗi lượt chạy, vì băm mật khẩu cần dùng khoá nhiều lần

function sign_(text) {
  const key = secret_ || (secret_ = PropertiesService.getScriptProperties().getProperty('SECRET'));
  if (!key) throw fail_('Máy chủ chưa được thiết lập.');
  return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(text, key, Utilities.Charset.UTF_8));
}

function hash_(pass, salt) {
  let h = salt + '|' + pass;
  for (let i = 0; i < HASH_ROUNDS; i++) h = sign_('mk|' + h);
  return h;
}

/* ===== Tài khoản ===== */

function readAccounts_() {
  const sheet = sheet_(SH_ACCOUNTS);
  const map = {};
  sheet.getDataRange().getDisplayValues().forEach(function (r, i) {
    if (i === 0 || !r[0]) return;
    map[r[0].trim().toLowerCase()] = {
      row: i + 1, role: r[1], salt: r[2], hash: r[3], mustChange: r[4] === 'có', version: r[5], wrong: r[6], lockedUntil: r[7]
    };
  });
  return { sheet: sheet, map: map };
}

function savePassword_(accounts, user, pass, role, mustChange) {
  const old = accounts.map[user];
  const version = Utilities.getUuid().slice(0, 8);
  const salt = Utilities.getUuid();
  const row = [user, role, salt, hash_(pass, salt), mustChange ? 'có' : '', version, '0', ''];
  const at = old ? old.row : accounts.sheet.getLastRow() + 1;
  accounts.sheet.getRange(at, 1, 1, row.length).setNumberFormat('@').setValues([row]);
  accounts.map[user] = { row: at, role: role, salt: salt, hash: row[3], mustChange: mustChange, version: version };
  return version;
}

function randomPassword_() {
  const abc = 'abcdefghjkmnpqrstuvwxyz23456789';
  const bytes = Utilities.computeHmacSha256Signature(Utilities.getUuid(), Utilities.getUuid());
  let s = '';
  for (let i = 0; i < 9; i++) s += abc[(bytes[i] + 128) % abc.length];
  return s;
}

/** Cấp mật khẩu tạm. Mật khẩu chỉ trả về đúng một lần, bảng tính chỉ giữ mã băm. */
function issuePasswords_(me, p) {
  const students = readStudents_();
  const accounts = readAccounts_();
  const list = [];
  (p.ids || []).slice(0, 200).forEach(function (raw) {
    const id = String(raw).trim().toLowerCase();
    const s = students.map[id];
    if (!s) return;
    const old = accounts.map[id];
    if (p.onlyNew && old) return;
    const pass = randomPassword_();
    savePassword_(accounts, id, pass, old ? old.role : STUDENT, true);
    list.push({ id: s['Mã SV'], name: s['Họ và tên'], cls: s['Lớp'], pass: pass });
  });
  log_(me.user, 'Cấp mật khẩu', list.length + ' tài khoản');
  return { list: list, accounts: accountStatus_() };
}

/** Quản trị viên đặt mật khẩu cho một học viên; chưa có tài khoản thì tạo mới. Học viên luôn phải tự đổi ở lần đăng nhập tới. */
function setPassword_(me, p) {
  const id = String(p.id || '').trim().toLowerCase();
  const pass = String(p.pass || '');
  if (!readStudents_().map[id]) throw fail_('Không tìm thấy học viên.');
  if (pass.length < 8) throw fail_('Mật khẩu phải có ít nhất 8 ký tự.');
  if (pass.toLowerCase() === id) throw fail_('Mật khẩu không được trùng tên đăng nhập.');
  const accounts = readAccounts_();
  const old = accounts.map[id];
  if (old && old.role === ADMIN) throw fail_('Không đổi mật khẩu của quản trị viên tại đây.');
  savePassword_(accounts, id, pass, old ? old.role : p.role === LEADER ? LEADER : STUDENT, true);
  log_(me.user, old ? 'Đổi mật khẩu cho học viên' : 'Tạo tài khoản', id);
  return { accounts: accountStatus_() };
}

function setRole_(me, p) {
  const id = String(p.id).trim().toLowerCase();
  if (p.role !== LEADER && p.role !== STUDENT) throw fail_('Vai trò không hợp lệ.');
  const accounts = readAccounts_();
  const a = accounts.map[id];
  if (!a) throw fail_('Học viên chưa có tài khoản. Hãy cấp mật khẩu trước.');
  if (a.role === ADMIN) throw fail_('Không đổi vai trò của quản trị viên tại đây.');
  accounts.sheet.getRange(a.row, 2).setValue(p.role);
  log_(me.user, 'Đổi vai trò', id + ' thành ' + p.role);
  return { accounts: accountStatus_() };
}

function block_(me, p) {
  const id = String(p.id).trim().toLowerCase();
  const accounts = readAccounts_();
  const a = accounts.map[id];
  if (!a) throw fail_('Không tìm thấy tài khoản.');
  if (a.role === ADMIN) throw fail_('Không khoá tài khoản quản trị viên tại đây.');
  accounts.sheet.getRange(a.row, 7, 1, 2).setValues([['0', String(BLOCKED)]]);
  log_(me.user, 'Khoá tài khoản', id);
  return { accounts: accountStatus_() };
}

function unlock_(me, p) {
  const accounts = readAccounts_();
  const a = accounts.map[String(p.id).trim().toLowerCase()];
  if (!a) throw fail_('Không tìm thấy tài khoản.');
  accounts.sheet.getRange(a.row, 7, 1, 2).setValues([['0', '']]);
  return { accounts: accountStatus_() };
}

function accountStatus_() {
  const map = readAccounts_().map, out = {}, now = Date.now();
  Object.keys(map).forEach(function (u) {
    out[u] = { role: map[u].role, mustChange: map[u].mustChange, locked: Number(map[u].lockedUntil) > now, blocked: Number(map[u].lockedUntil) >= BLOCKED };
  });
  return out;
}

/* ===== Đọc dữ liệu theo quyền ===== */

function data_(me) {
  const all = readStudents_();
  const self = all.map[me.user];
  let rows;
  if (me.role === ADMIN) rows = all.rows;
  else if (!self) throw fail_('Tài khoản chưa gắn với học viên nào. Hãy báo quản trị viên.');
  else if (me.role === LEADER && self['Lớp']) rows = all.rows.filter(function (s) { return s['Lớp'] === self['Lớp']; });
  else rows = [self];

  const headers = all.headers.filter(function (h) { return me.role === ADMIN || !PRIVATE_HEADER.test(h); });
  const allowed = {};
  rows.forEach(function (s) { allowed[key_(s['Mã SV'])] = true; });
  const grades = readGrades_().filter(function (g) { return allowed[key_(g[0])]; });
  const out = {
    role: me.role, user: me.user, name: self ? self['Họ và tên'] : 'Quản trị viên',
    headers: headers,
    students: rows.map(function (s) { return headers.map(function (h) { return s[h]; }); }),
    // Bỏ họ tên và lớp ở từng dòng điểm cho nhẹ: Mã SV, Học kỳ, Môn, TC, Hệ 10, Hệ 4, Chữ
    grades: grades.map(function (g) { return [String(g[0]), g[3], g[4], g[5], g[6], g[7], g[8]]; })
  };
  if (me.role === ADMIN) out.accounts = accountStatus_();
  return out;
}

function readStudents_() {
  const sheet = sheet_(SH_STUDENTS);
  const v = sheet.getDataRange().getDisplayValues();
  const headers = v[0].map(function (h) { return h.trim(); }).filter(function (h) { return h; });
  if (headers.indexOf('Mã SV') < 0) throw fail_('Trang "Học viên" thiếu cột "Mã SV".');
  const rows = [], map = {};
  v.slice(1).forEach(function (r, i) {
    const s = {};
    v[0].forEach(function (h, c) { if (h.trim()) s[h.trim()] = r[c].trim(); });
    if (!s['Mã SV']) return;
    Object.defineProperty(s, 'row_', { value: i + 2 });
    rows.push(s);
    map[key_(s['Mã SV'])] = s;
  });
  return { sheet: sheet, raw: v[0], headers: headers, rows: rows, map: map };
}

function readGrades_() {
  const sheet = sheet_(SH_GRADES);
  const n = sheet.getLastRow() - 1;
  return n < 1 ? [] : sheet.getRange(2, 1, n, GRADE_HEADERS.length).getValues();
}

/* ===== Ghi dữ liệu (quản trị viên) ===== */

/** p.students: [{Mã SV, Họ và tên,...}], p.grades: [[mã, học kỳ, môn, TC, hệ 10, hệ 4, chữ]] */
function importGrades_(me, p) {
  const incoming = {};
  (p.students || []).forEach(function (s) { incoming[key_(s['Mã SV'])] = s; });
  if (!Object.keys(incoming).length || !(p.grades || []).length) throw fail_('Tệp không có dữ liệu điểm.');

  const fresh = p.grades.map(function (g) {
    const s = incoming[key_(g[0])];
    if (!s) throw fail_('Có dòng điểm không thuộc học viên nào: ' + g[0]);
    return [text_(s['Mã SV']), text_(s['Họ và tên']), text_(s['Lớp']), text_(g[1]), text_(g[2]), number_(g[3], 0, 30), number_(g[4], 0, 10), number_(g[5], 0, 4), text_(g[6])];
  });
  // Bảng điểm trong tệp là toàn khoá, nên thay trọn điểm của những học viên có trong tệp
  const kept = readGrades_().filter(function (g) { return !incoming[key_(g[0])]; });
  const rows = kept.map(function (g) { return g.map(function (x) { return typeof x === 'string' ? text_(x) : x; }); }).concat(fresh);

  mergeStudents_(p.students, false);
  const sheet = sheet_(SH_GRADES);
  const before = sheet.getLastRow() - 1;
  ensureRows_(sheet, rows.length + 1);
  sheet.getRange(2, 1, rows.length, 5).setNumberFormat('@');
  sheet.getRange(2, 1, rows.length, GRADE_HEADERS.length).setValues(rows);
  if (before > rows.length) sheet.getRange(rows.length + 2, 1, before - rows.length, GRADE_HEADERS.length).clearContent();
  SpreadsheetApp.flush();
  log_(me.user, 'Nhập bảng điểm', Object.keys(incoming).length + ' học viên, ' + fresh.length + ' dòng điểm');
  return data_(me);
}

function saveStudents_(me, p) {
  const list = p.students || [];
  if (!list.length) throw fail_('Không có học viên nào để lưu.');
  if (p.isNew && readStudents_().map[key_(list[0]['Mã SV'])]) throw fail_('Mã SV này đã có trong danh sách.');
  mergeStudents_(list, true, p.allowEmpty === true);
  SpreadsheetApp.flush();
  log_(me.user, 'Lưu thông tin học viên', list.length === 1 ? list[0]['Mã SV'] : list.length + ' học viên');
  return data_(me);
}

/** overwrite=false: chỉ điền ô đang trống, riêng Lớp và Ngành luôn cập nhật theo tệp điểm. */
function mergeStudents_(list, overwrite, allowEmpty) {
  const all = readStudents_();
  const cols = all.raw.map(function (h) { return h.trim(); });
  const added = [];
  list.forEach(function (s) {
    const id = String(s['Mã SV'] || '').trim();
    if (!/^[\w.\-]{2,30}$/.test(id)) throw fail_('Mã SV không hợp lệ: ' + id);
    const old = all.map[key_(id)];
    const row = cols.map(function (h) {
      const now = old ? old[h] || '' : '';
      if (h === 'Mã SV') return text_(old ? now : id);
      const next = Object.prototype.hasOwnProperty.call(s, h) ? String(s[h] == null ? '' : s[h]).trim() : null;
      if (next === null || (next === '' && !allowEmpty)) return text_(now);
      return text_(overwrite || !now || h === 'Lớp' || h === 'Ngành' ? next : now);
    });
    if (old) {
      if (row.some(function (v, i) { return v !== text_(old[cols[i]] || ''); })) all.sheet.getRange(old.row_, 1, 1, cols.length).setNumberFormat('@').setValues([row]);
    } else added.push(row);
  });
  if (added.length) {
    const at = all.sheet.getLastRow() + 1;
    ensureRows_(all.sheet, at + added.length);
    all.sheet.getRange(at, 1, added.length, cols.length).setNumberFormat('@').setValues(added);
  }
}

function deleteStudent_(me, p) {
  const id = key_(p.id);
  const s = readStudents_();
  if (!s.map[id]) throw fail_('Không tìm thấy học viên.');
  const grades = readGrades_();
  const kept = grades.filter(function (g) { return key_(g[0]) !== id; });
  const sheet = sheet_(SH_GRADES);
  if (kept.length < grades.length) {
    if (kept.length) sheet.getRange(2, 1, kept.length, GRADE_HEADERS.length).setValues(kept);
    sheet.getRange(kept.length + 2, 1, grades.length - kept.length, GRADE_HEADERS.length).clearContent();
  }
  const accounts = readAccounts_();
  if (accounts.map[id] && accounts.map[id].role !== ADMIN) accounts.sheet.deleteRow(accounts.map[id].row);
  s.sheet.deleteRow(s.map[id].row_);
  SpreadsheetApp.flush();
  log_(me.user, 'Xoá học viên', p.id);
  return data_(me);
}

/* ===== Tiện ích ===== */

function sheet_(name) {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name);
  if (!sh) throw fail_('Bảng tính thiếu trang "' + name + '".');
  return sh;
}
function ensureRows_(sheet, n) {
  if (sheet.getMaxRows() < n) sheet.insertRowsAfter(sheet.getMaxRows(), n - sheet.getMaxRows());
}
function key_(v) { return String(v).trim().toLowerCase(); }
/** Dấu nháy đơn buộc Trang tính hiểu là văn bản, không phải công thức. */
function text_(v) {
  const s = String(v == null ? '' : v).trim().slice(0, 500);
  return /^[=+\-@']/.test(s) ? "'" + s : s;
}
function number_(v, min, max) {
  if (v === null || v === undefined || v === '') return '';
  const n = Number(v);
  if (!isFinite(n) || n < min || n > max) throw fail_('Có giá trị điểm hoặc tín chỉ không hợp lệ: ' + v);
  return n;
}
function withLock_(fn) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(25000)) throw fail_('Hệ thống đang bận, vui lòng thử lại.');
  try { return fn(); } finally { lock.releaseLock(); }
}
function log_(user, what, detail) {
  sheet_(SH_LOG).appendRow([Utilities.formatDate(new Date(), 'Asia/Ho_Chi_Minh', 'dd/MM/yyyy HH:mm:ss'), user, what, text_(detail)]);
}
function fail_(message, code) {
  const e = new Error(message);
  e.code = code || '';
  e.shown = true;
  return e;
}
function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
