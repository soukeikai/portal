/*!
 * 蒼渓会 名簿確認の部品（gate.js） v1.0  2026-12-11
 * -----------------------------------------------------------------
 * アプリの <head> のいちばん上に、この1行を足すだけで使えます。
 *   <script src="https://soukeikai.github.io/portal/gate.js" data-app="アプリの名前"></script>
 *
 * ・名簿で「在籍」と確かめられるまで、アプリの画面を隠してログイン画面を出す。
 * ・ポータルや他のアプリでログイン済みなら、そのまま入れる（同じ soukeikai.github.io の中だけ）。
 * ・使っている途中も、ポータルと同じように名簿を確かめ直す（10分ごと／画面に戻ったとき）。
 * ・アプリからは SoukeikaiGate.ready / user() / credential() / logout() が使える。
 *
 * 大事な注意：画面を隠すのは「入口の扉」で、金庫ではない。
 *   データは HTML に書かず、SoukeikaiGate.ready のあとで読みこむこと。
 *   データを本当に守るのは、データの置き場所（Apps Script・Firebase など）の側の確認。
 *
 * 覚えておく場所について（localStorage を使う理由）
 *   ポータルからアプリはべつのタブで開くので、タブごとに消える sessionStorage ではログインを引き継げない。
 *   そこで localStorage に入れるが、中身は Google のログイン証明（約1時間で切れる）と氏名・所属だけ。
 *   期限が切れたら使わずに消す。ブラウザを閉じても最長1時間で無効になる。名簿そのものは持たない。
 *   ログアウトすると、ポータルと全部のアプリから同時に消える。
 */
(function () {
  'use strict';
  if (window.SoukeikaiGate) return;

  /* 設定（秘密の情報ではない。ポータルと同じ値） */
  var CONFIG = {
    CLIENT_ID: '173622810616-rs8snmhhau3hkgknr7mi6th0mj6kp55m.apps.googleusercontent.com',
    CHECK_URL: 'https://script.google.com/macros/s/AKfycbxuOiRzfJHU3uDzVlr2gLXqE9fY-Jj3S6iq88KIWg47X7GVW12lK8vJF77xbkGhel00ow/exec',
    PORTAL_URL: 'https://soukeikai.github.io/portal/',
    RECHECK_MIN: 10,      // 前の確認からこの分数以上たっていたら、名簿を確かめ直す
    EXP_MARGIN_SEC: 30,   // 期限ぎりぎりのログイン証明は使わない
  };
  var KEY = 'soukeikai-gate-session';   // ポータルと共通

  var REASONS = {
    not_listed: 'このGoogleアカウントは、法人の名簿に載っていません。法人で配られたアカウント（〜.soukeikai97@gmail.com など）でログインしているか確かめてください。',
    inactive: 'このアカウントは、いまアプリを使えない状態になっています。法人の管理者に聞いてください。',
    bad_token: 'ログインの確認がうまくいきませんでした。もう一度ログインしてください。',
    no_token: 'ログインの確認がうまくいきませんでした。もう一度ログインしてください。',
    server_error: '名簿の確認でエラーが出ました。少し待ってからもう一度ためしてください。続くときは管理者に知らせてください。',
    network: 'ネットにつながっていないか、名簿の確認に時間がかかっています。電波のよいところでもう一度ためしてください。',
    expired: 'しばらく時間がたったので、もう一度ログインしてください。',
    logout: 'ログアウトしました。',
    other_tab: 'ほかの画面でログアウトしました。続けるときは、もう一度ログインしてください。',
  };

  var me0 = document.currentScript;
  var APP_NAME = (me0 && me0.getAttribute('data-app')) || '';
  var IS_LOCAL = location.protocol === 'file:' || ['localhost', '127.0.0.1', '[::1]'].indexOf(location.hostname) >= 0;

  /* ---------- まず画面を隠す（アプリの中身が一瞬でも見えないように） ---------- */
  var root = document.documentElement;
  root.classList.add('skg-lock');
  var FONT = "'Zen Kaku Gothic New', -apple-system, 'Hiragino Sans', 'Hiragino Kaku Gothic ProN', 'Yu Gothic UI', 'Meiryo', system-ui, sans-serif";
  var style = document.createElement('style');
  style.textContent = [
    'html.skg-lock body > *:not(#skg){display:none !important}',
    'html.skg-lock, html.skg-lock body{overflow:hidden !important}',
    '#skg{position:fixed;inset:0;z-index:2147483000;display:flex;overflow:auto;background:radial-gradient(130% 55% at 50% 0%,#e6f0fa 0%,rgba(230,240,250,0) 70%),#fff;color:#1c2330;text-align:center;-webkit-font-smoothing:antialiased}',
    '#skg[hidden]{display:none !important}',
    '#skg, #skg *{box-sizing:border-box;margin:0;padding:0;font-family:' + FONT + ';letter-spacing:.02em}',
    '#skg .skg-in{margin:auto;width:100%;max-width:420px;min-height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:48px 28px calc(28px + env(safe-area-inset-bottom,0px))}',
    '#skg .skg-kicker{font-size:12px;font-weight:700;color:#1d5fa6;letter-spacing:.14em}',
    '#skg h1{font-size:24px;font-weight:700;margin:10px 0 8px;letter-spacing:.06em;line-height:1.4}',
    '#skg .skg-lead{font-size:14px;color:#5f6b7a;line-height:1.9;margin-bottom:28px}',
    '#skg #skg-btn{min-height:44px;display:flex;justify-content:center}',
    '#skg .skg-busy{font-size:13px;color:#5f6b7a;margin-top:16px;display:none}',
    '#skg .skg-busy.on{display:block}',
    '#skg .skg-msg{margin-top:18px;font-size:13px;line-height:1.8;padding:12px 14px;border-radius:14px;max-width:340px;display:none;text-align:left}',
    '#skg .skg-msg.on{display:block}',
    '#skg .skg-msg.err{background:#fdeeed;color:#8d2f27}',
    '#skg .skg-msg.info{background:#edf3fa;color:#123f73}',
    '#skg .skg-demo{margin-top:14px;font-size:13px;color:#1d5fa6;font-weight:700;padding:10px 16px;border-radius:12px;border:1.5px dashed #b9cde2;background:none;cursor:pointer}',
    '#skg .skg-fine{margin-top:24px;font-size:12px;color:#9aa4b2;line-height:1.8}',
    '#skg .skg-portal{margin-top:18px;font-size:14px;font-weight:700;color:#1d5fa6;text-decoration:none;padding:10px 18px;border-radius:999px}',
    '#skg .skg-portal:active{background:rgba(29,95,166,.08)}',
    '#skg .skg-org{margin-top:auto;padding-top:36px;font-size:11px;color:#9aa4b2;letter-spacing:.12em}',
  ].join('\n');
  (document.head || root).appendChild(style);

  /* ---------- 覚えているログイン ---------- */
  var me = null;          // { name, dept, exp, sub, checkedAt, credential, demo }
  var lastSub = null;     // 画面をロックしたときの人（別の人が入ったら、画面を読み直す）
  var unlocked = false;
  var resolveReady;
  var ready = new Promise(function (r) { resolveReady = r; });

  function now() { return Date.now(); }
  function alive(s) { return !!(s && s.exp && now() < (s.exp - CONFIG.EXP_MARGIN_SEC) * 1000); }
  function load() {
    try {
      var s = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (alive(s) && (!s.demo || IS_LOCAL)) return s;
    } catch (e) { /* 壊れていたら捨てる */ }
    try { localStorage.removeItem(KEY); } catch (e) {}
    return null;
  }
  function save(s) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) {} }
  function forget() { try { localStorage.removeItem(KEY); } catch (e) {} }
  function subOf(credential) {
    try {
      var p = credential.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
      return JSON.parse(atob(p + '==='.slice((p.length + 3) % 4))).sub || null;
    } catch (e) { return null; }
  }
  function samePerson(a, b) {
    if (!a || !b) return true;
    if (a.sub && b.sub) return a.sub === b.sub;
    return a.name === b.name && a.dept === b.dept && (a.role || '') === (b.role || '');
  }

  // 名簿の最新（氏名・所属・権限）を、覚えているログインに写す。変わったら true
  function refresh(s, r) {
    var n = { name: r.name || '', dept: r.dept || '', role: r.role || '' };
    var changed = s.name !== n.name || s.dept !== n.dept || (s.role || '') !== n.role;
    s.name = n.name; s.dept = n.dept; s.role = n.role;
    return changed;
  }

  function checkRoster(credential) {
    // text/plain で送る（Apps Script 向け。ポータルと同じ）
    return fetch(CONFIG.CHECK_URL, { method: 'POST', body: JSON.stringify({ credential: credential }) })
      .then(function (res) { if (!res.ok) throw new Error('http ' + res.status); return res.json(); });
  }

  /* ---------- ログイン画面 ---------- */
  var box = null;
  function $(sel) { return box && box.querySelector(sel); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function whenBody(fn) {
    if (document.body) fn();
    else document.addEventListener('DOMContentLoaded', fn, { once: true });
  }
  function build() {
    if (box) return;
    var name = APP_NAME || (document.title || '').trim() || 'アプリ';
    box = document.createElement('div');
    box.id = 'skg';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-labelledby', 'skg-ttl');
    box.hidden = true;
    box.innerHTML =
      '<div class="skg-in">' +
        '<p class="skg-kicker">蒼渓会のアプリ</p>' +
        '<h1 id="skg-ttl">' + esc(name) + '</h1>' +
        '<p class="skg-lead">法人の名簿に登録された<br>Googleアカウントでログインしてください</p>' +
        '<div id="skg-btn"></div>' +
        '<div class="skg-busy" role="status">名簿を確かめています…</div>' +
        '<div class="skg-msg" role="alert"></div>' +
        (IS_LOCAL ? '<button type="button" class="skg-demo">見本で入る（このPCで試すときだけ）</button>' : '') +
        '<p class="skg-fine">名簿に「在籍」で載っているアカウントだけが入れます。<br>入れないときは、法人の管理者に聞いてください。</p>' +
        '<a class="skg-portal" href="' + CONFIG.PORTAL_URL + '">蒼渓会ポータルへ</a>' +
        '<p class="skg-org">社会福祉法人 蒼渓会</p>' +
      '</div>';
    document.body.appendChild(box);
    var demo = $('.skg-demo');
    if (demo) demo.addEventListener('click', demoLogin);
  }
  function showMsg(text, kind) {
    var m = $('.skg-msg'); if (!m) return;
    if (!text) { m.className = 'skg-msg'; m.textContent = ''; return; }
    m.textContent = text; m.className = 'skg-msg on ' + (kind || 'err');
  }
  function busy(on) { var b = $('.skg-busy'); if (b) b.classList.toggle('on', !!on); }
  function showButton(on) { var b = $('#skg-btn'); if (b) b.style.display = on ? '' : 'none'; }

  /* ---------- Google ログイン ---------- */
  var gisState = 'none';   // none / loading / ready / failed
  var gisWaiters = [];
  function withGis(fn) {
    if (window.google && google.accounts && google.accounts.id) gisState = 'ready';
    if (gisState === 'ready') { fn(); return; }
    gisWaiters.push(fn);
    if (gisState === 'loading') return;
    gisState = 'loading';
    var s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = function () {
      gisState = (window.google && google.accounts && google.accounts.id) ? 'ready' : 'failed';
      flushGis();
    };
    s.onerror = function () { gisState = 'failed'; flushGis(); };
    document.head.appendChild(s);
  }
  function flushGis() {
    var w = gisWaiters; gisWaiters = [];
    if (gisState !== 'ready') { busy(false); showMsg(REASONS.network); return; }
    w.forEach(function (fn) { fn(); });
  }
  var gisInited = false;
  function startGoogle() {
    withGis(function () {
      if (!gisInited) {
        google.accounts.id.initialize({ client_id: CONFIG.CLIENT_ID, callback: onCredential, auto_select: true, ux_mode: 'popup' });
        gisInited = true;
      }
      var el = $('#skg-btn');
      if (el) { el.innerHTML = ''; google.accounts.id.renderButton(el, { theme: 'outline', size: 'large', text: 'signin_with', shape: 'pill', locale: 'ja', width: 260 }); }
      showButton(true);
      google.accounts.id.prompt();
    });
  }
  function disableAuto() {
    try { if (window.google && google.accounts && google.accounts.id) google.accounts.id.disableAutoSelect(); } catch (e) {}
  }

  function onCredential(resp) {
    showMsg(''); busy(true);
    return checkRoster(resp && resp.credential).then(function (r) {
      busy(false);
      if (!r || !r.ok) { showMsg(REASONS[r && r.reason] || REASONS.server_error); disableAuto(); return; }
      enter({ name: r.name || '', dept: r.dept || '', role: r.role || '', exp: Number(r.exp), sub: subOf(resp.credential), checkedAt: now(), credential: resp.credential });
    }, function () {
      busy(false); showMsg(REASONS.network);
    });
  }

  function demoLogin() {
    if (!IS_LOCAL) return;
    enter({ name: '見本 太郎', dept: 'ボヤージュ', exp: Math.floor(now() / 1000) + 3600, sub: 'demo', checkedAt: now(), credential: '', demo: true });
  }

  /* ---------- 開ける・閉じる ---------- */
  function enter(s) {
    // ロック中に別の人が入ったら、前の人の画面を残さないように読み直す
    if (lastSub && !samePerson(lastSub, s)) { save(s); location.reload(); return; }
    me = s; save(s);
    unlock();
  }
  function unlock() {
    lastSub = null;
    root.classList.remove('skg-lock');
    if (box) box.hidden = true;
    busy(false); showMsg('');
    var u = api.user();
    if (!unlocked) { unlocked = true; resolveReady(u); }
    fire(u);
  }
  function lock(text, kind) {
    if (me) lastSub = { sub: me.sub, name: me.name, dept: me.dept };
    me = null;
    root.classList.add('skg-lock');
    whenBody(function () {
      build();
      box.hidden = false;
      busy(false);
      showMsg(text, kind);
      startGoogle();
    });
    fire(null);
  }
  function fire(u) {
    try { window.dispatchEvent(new CustomEvent('soukeikai-gate', { detail: { user: u } })); } catch (e) {}
  }

  /* ---------- 使っている途中の確かめ直し（ポータルと同じ考え方） ---------- */
  var rechecking = null;
  function recheck(force) {
    if (!me || me.demo) return Promise.resolve();
    if (!alive(me)) { forget(); lock(REASONS.expired, 'info'); return Promise.resolve(); }
    if (!force && now() - me.checkedAt < CONFIG.RECHECK_MIN * 60000) return Promise.resolve();
    if (rechecking) return rechecking;
    var s = me;
    rechecking = checkRoster(s.credential).then(function (r) {
      if (me !== s) return;
      if (!r || !r.ok) { forget(); disableAuto(); lock(REASONS[r && r.reason] || REASONS.bad_token); return; }
      var changed = refresh(s, r);
      s.checkedAt = now(); save(s);
      if (changed) location.reload();   // 所属・権限が変わった：画面を作り直す
    }, function () {
      /* 電波が悪いだけのときは、そのまま使えるようにする（ログイン証明は期限内） */
    }).then(function () { rechecking = null; });
    return rechecking;
  }
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') recheck(); });
  setInterval(function () { recheck(); }, 60000);

  // ポータルや別のタブでログアウト・ログインしたとき
  window.addEventListener('storage', function (e) {
    if (e.key !== KEY && e.key !== null) return;
    var s = load();
    if (!s && me) { lock(REASONS.other_tab, 'info'); return; }
    if (s && !me) enter(s);
  });

  /* ---------- アプリから使うもの ---------- */
  var api = {
    version: '1.0',
    /** 名簿で確かめられたら { name, dept, role, admin, demo } が届く（admin＝名簿の「権限」が「管理者」）。データの読みこみはこのあとで */
    ready: ready,
    /** いまの人。ロック中は null */
    user: function () { return me ? { name: me.name, dept: me.dept, role: me.role || '', admin: me.role === '管理者', demo: !!me.demo } : null; },
    /** Google のログイン証明（Apps Script 側で本人確認するとき用）。見本・期限切れは null */
    credential: function () { return me && !me.demo && alive(me) ? me.credential : null; },
    /** ログアウト（ポータルと全部のアプリから消える） */
    logout: function () { forget(); disableAuto(); lock(REASONS.logout, 'info'); },
    /** すぐに名簿を確かめ直す */
    recheck: function () { return recheck(true); },
  };
  window.SoukeikaiGate = api;

  /* ---------- はじめに ---------- */
  me = load();
  if (me && (me.demo || now() - (me.checkedAt || 0) < CONFIG.RECHECK_MIN * 60000)) {
    unlock();
  } else if (me) {
    // 前の確認から時間がたっている：確かめてから開ける
    whenBody(function () { build(); box.hidden = false; showButton(false); busy(true); });
    var s0 = me;
    checkRoster(s0.credential).then(function (r) {
      if (me !== s0) return;
      if (!r || !r.ok) { forget(); lock(REASONS[r && r.reason] || REASONS.bad_token); return; }
      refresh(s0, r); s0.checkedAt = now(); save(s0); unlock();
    }, function () {
      if (me === s0) unlock();   // 電波が悪いだけ。ログイン証明は期限内なので開ける
    });
  } else {
    lock('');
  }
})();
