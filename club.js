/* =====================================================
   club.js — باشگاه مشتریان کافه
   -----------------------------------------------------
   • پروفایل مشتری، سبد خرید، ثبت سفارش، فاکتور با شمارهٔ اختصاصی
   • داشبورد کارتی + اینفوگرافیک مراحل سفارش
   • نوتیفیکیشن با صدا هنگام ثبت سفارش
   • تنظیمات از window.clubSettings (در products.js، از پنل مدیریت)
   • داده‌ها فقط روی دستگاه مشتری (localStorage) نگه‌داری می‌شود.
   ===================================================== */
(function () {
    'use strict';

    var PREVIEW = !!window.__MC_PREVIEW;
    var KEY = PREVIEW ? 'mc_club_preview' : 'mc_club_v1';

    var DEFAULTS = {
        enabled: true,
        name: 'باشگاه مشتریان',
        welcome: 'به باشگاه مشتریان خوش آمدید ☕',
        invoicePrefix: 'MC',
        pointsPerAmount: 10000,
        levels: [
            { name: 'برنزی', icon: '🥉', min: 0, discount: 0 },
            { name: 'نقره‌ای', icon: '🥈', min: 50, discount: 3 },
            { name: 'طلایی', icon: '🥇', min: 150, discount: 5 }
        ],
        taxPercent: 0,
        servicePercent: 0,
        askTable: true,
        whatsapp: '',
        autoProgress: false,
        stageMinutes: [2, 5],
        sound: true
    };

    var STEPS = [
        { k: 'pending',   i: '🧾', t: 'ثبت شد' },
        { k: 'preparing', i: '☕', t: 'در حال آماده‌سازی' },
        { k: 'ready',     i: '🛎️', t: 'آماده تحویل' },
        { k: 'done',      i: '🎉', t: 'تحویل شد' }
    ];
    var STATUS_LABEL = {
        pending: 'در انتظار تأیید', preparing: 'در حال آماده‌سازی', ready: 'آماده تحویل',
        done: 'تمام‌شده', canceled: 'لغو شده'
    };
    var OPEN = ['pending', 'preparing', 'ready'];

    /* ---------- ابزارها ---------- */
    function esc(v) {
        return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;')
            .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }
    function fa2en(s) {
        return String(s == null ? '' : s).replace(/[۰-۹]/g, function (d) { return '۰۱۲۳۴۵۶۷۸۹'.indexOf(d); })
            .replace(/[٠-٩]/g, function (d) { return '٠١٢٣٤٥٦٧٨٩'.indexOf(d); });
    }
    function toFa(s) { return String(s).replace(/\d/g, function (d) { return '۰۱۲۳۴۵۶۷۸۹'[d]; }); }
    function fmt(n) { return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '،'); }
    function money(n) { return toFa(fmt(n)) + ' تومان'; }
    function num(n) { return toFa(String(n)); }
    function parsePrice(s) { var d = fa2en(s).replace(/\D/g, ''); return d ? parseInt(d, 10) : 0; }
    function $(s, r) { return (r || document).querySelector(s); }
    function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
    function clone(o) { return JSON.parse(JSON.stringify(o)); }
    var dtf = null;
    function fmtDate(ts) {
        try {
            dtf = dtf || new Intl.DateTimeFormat('fa-IR-u-ca-persian', { year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' });
            return dtf.format(new Date(ts));
        } catch (e) { return new Date(ts).toLocaleString('fa-IR'); }
    }
    function monthKey(ts) {
        try {
            var parts = new Intl.DateTimeFormat('fa-IR-u-ca-persian', { year: 'numeric', month: 'long' }).formatToParts(new Date(ts)), y = '', m = '';
            parts.forEach(function (p) { if (p.type === 'year') y = p.value; if (p.type === 'month') m = p.value; });
            return y + '|' + m;
        } catch (e) { var d = new Date(ts); return d.getFullYear() + '|' + (d.getMonth() + 1); }
    }

    /* ---------- تنظیمات ---------- */
    function cfg() {
        var s = window.clubSettings || {};
        var c = Object.assign({}, clone(DEFAULTS), s);
        var lv = Array.isArray(s.levels) && s.levels.length ? s.levels : DEFAULTS.levels;
        c.levels = lv.map(function (l) {
            return { name: String(l.name || 'سطح'), icon: typeof l.icon === 'string' ? l.icon : '🏅', min: Math.max(0, +l.min || 0), discount: Math.min(100, Math.max(0, +l.discount || 0)) };
        }).sort(function (a, b) { return a.min - b.min; });
        c.pointsPerAmount = Math.max(1, +c.pointsPerAmount || DEFAULTS.pointsPerAmount);
        c.taxPercent = Math.max(0, +c.taxPercent || 0);
        c.servicePercent = Math.max(0, +c.servicePercent || 0);
        c.stageMinutes = Array.isArray(c.stageMinutes) && c.stageMinutes.length >= 2 ? c.stageMinutes.map(function (x) { return Math.max(0.1, +x || 1); }) : DEFAULTS.stageMinutes;
        return c;
    }
    function brandName() { return (window.cafeBrand && window.cafeBrand.name) || 'کافه'; }

    /* ---------- ذخیره‌سازی ---------- */
    var DB = load();
    function load() {
        try {
            var d = JSON.parse(localStorage.getItem(KEY) || 'null');
            if (d && typeof d === 'object') {
                d.orders = Array.isArray(d.orders) ? d.orders : [];
                d.cart = Array.isArray(d.cart) ? d.cart : [];
                d.seq = +d.seq || 0;
                if (typeof d.sound !== 'boolean') d.sound = true;
                return d;
            }
        } catch (e) { /* ignore */ }
        return { profile: null, orders: [], cart: [], seq: 0, sound: true };
    }
    function save() { try { localStorage.setItem(KEY, JSON.stringify(DB)); } catch (e) { /* ignore */ } }

    /* ---------- منو ---------- */
    function productIndex() {
        var m = {};
        (window.menuData || []).forEach(function (c) {
            (c.products || []).forEach(function (p) { m[c.category + '|' + p.name] = { p: p, cat: c.category }; });
        });
        return m;
    }
    function variantsOf(p) {
        var list = Array.isArray(p.prices) ? p.prices.filter(function (v) { return v && parsePrice(v.price) > 0; }) : [];
        if (list.length) return list.map(function (v) { return { label: String(v.label || '').trim(), price: parsePrice(v.price) }; });
        var one = parsePrice(p.price);
        return one > 0 ? [{ label: '', price: one }] : [];
    }

    /* ---------- سطح و امتیاز ---------- */
    function stats() {
        var c = cfg(), orders = DB.orders;
        var s = { total: 0, doneTotal: 0, count: orders.length, done: 0, canceled: 0, open: 0, items: 0, kinds: {}, cats: {}, months: {}, pts: 0 };
        orders.forEach(function (o) {
            if (o.status === 'canceled') { s.canceled++; return; }
            s.total += o.total;
            if (o.status === 'done') { s.done++; s.doneTotal += o.total; s.pts += Math.floor(o.total / c.pointsPerAmount); }
            else s.open++;
            o.items.forEach(function (it) {
                s.items += it.qty;
                var k = it.name; s.kinds[k] = (s.kinds[k] || 0) + it.qty;
                s.cats[it.cat || 'سایر'] = (s.cats[it.cat || 'سایر'] || 0) + it.qty;
            });
        });
        orders.slice().reverse().forEach(function (o) {
            if (o.status === 'canceled') return;
            var mk = monthKey(o.ts); s.months[mk] = (s.months[mk] || 0) + o.total;
        });
        var lv = c.levels, cur = lv[0], next = null;
        for (var i = 0; i < lv.length; i++) { if (s.pts >= lv[i].min) { cur = lv[i]; next = lv[i + 1] || null; } }
        s.level = cur; s.next = next;
        return s;
    }

    /* ---------- صدا و نوتیفیکیشن ---------- */
    var actx = null;
    function chime() {
        if (!DB.sound || !cfg().sound) return;
        try {
            var AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
            actx = actx || new AC(); if (actx.state === 'suspended') actx.resume();
            var t0 = actx.currentTime, notes = [659.25, 783.99, 1046.5];
            notes.forEach(function (f, i) {
                var o = actx.createOscillator(), g = actx.createGain();
                o.type = 'sine'; o.frequency.value = f;
                g.gain.setValueAtTime(0.0001, t0 + i * 0.16);
                g.gain.exponentialRampToValueAtTime(0.22, t0 + i * 0.16 + 0.03);
                g.gain.exponentialRampToValueAtTime(0.0001, t0 + i * 0.16 + 0.55);
                o.connect(g); g.connect(actx.destination);
                o.start(t0 + i * 0.16); o.stop(t0 + i * 0.16 + 0.6);
            });
            if (navigator.vibrate) navigator.vibrate([60, 40, 60]);
        } catch (e) { /* ignore */ }
    }
    function toastBox() {
        var b = $('#cl-toasts');
        if (!b) { b = document.createElement('div'); b.id = 'cl-toasts'; b.setAttribute('aria-live', 'polite'); document.body.appendChild(b); }
        return b;
    }
    function notify(o) {
        var el = document.createElement('div');
        el.className = 'cl-toast' + (o.kind ? ' ' + o.kind : '');
        el.setAttribute('role', 'status');
        el.innerHTML =
            '<span class="cl-toast-ic">' + (o.icon || '☕') + '</span>' +
            '<div class="cl-toast-body"><b>' + esc(o.title) + '</b>' + (o.text ? '<p>' + o.text + '</p>' : '') +
            (o.action ? '<button type="button" class="cl-toast-act">' + esc(o.action.label) + '</button>' : '') + '</div>' +
            '<button type="button" class="cl-toast-x" aria-label="بستن">✕</button>' +
            '<i class="cl-toast-bar" style="animation-duration:' + (o.ttl || 7000) + 'ms"></i>';
        var close = function () { if (!el.parentNode) return; el.classList.add('out'); setTimeout(function () { if (el.parentNode) el.remove(); }, 260); };
        $('.cl-toast-x', el).onclick = close;
        if (o.action) $('.cl-toast-act', el).onclick = function () { close(); o.action.fn(); };
        toastBox().appendChild(el);
        if (o.sound) chime();
        setTimeout(close, o.ttl || 7000);
        return el;
    }

    /* ---------- سبد ---------- */
    function cartCount() { return DB.cart.reduce(function (a, i) { return a + i.qty; }, 0); }
    function cartSub() { return DB.cart.reduce(function (a, i) { return a + i.qty * i.price; }, 0); }
    function addToCart(pk, label, price) {
        var ix = productIndex()[pk]; if (!ix) return;
        var found = DB.cart.filter(function (i) { return i.pk === pk && i.label === label; })[0];
        if (found) found.qty++; else DB.cart.push({ pk: pk, name: ix.p.name, cat: ix.cat, label: label, price: price, qty: 1 });
        save(); renderFab();
        notify({ icon: '🛒', title: ix.p.name + (label ? ' (' + label + ')' : '') + ' به سبد اضافه شد', ttl: 2600, action: { label: 'مشاهدهٔ سبد', fn: openCart } });
    }
    function onAddClick(pk) {
        var ix = productIndex()[pk]; if (!ix) return;
        var vs = variantsOf(ix.p);
        if (!vs.length) { notify({ icon: '⚠️', title: 'قیمت این محصول ثبت نشده است', ttl: 2500 }); return; }
        if (vs.length === 1) { addToCart(pk, vs[0].label, vs[0].price); return; }
        var m = modal('cl-variant', '<h3>' + esc(ix.p.name) + '</h3><p class="cl-muted">یکی را انتخاب کنید:</p>' +
            vs.map(function (v, i) { return '<button type="button" class="cl-var" data-i="' + i + '"><span>' + esc(v.label || 'عادی') + '</span><b>' + money(v.price) + '</b></button>'; }).join(''));
        $$('.cl-var', m).forEach(function (b) {
            b.onclick = function () { var v = vs[+b.dataset.i]; closeModal(m); addToCart(pk, v.label, v.price); };
        });
    }
    function addBtn(p, cat) {
        var c = cfg();
        if (!c.enabled || p.available === false) return '';
        return '<button type="button" class="cl-add" data-pk="' + esc((cat || p._cat || '') + '|' + p.name) + '" aria-label="افزودن ' + esc(p.name) + ' به سبد">＋</button>';
    }

    /* ---------- مودال‌ها ---------- */
    var modals = [];
    function lock() { document.documentElement.classList.toggle('cl-lock', modals.length > 0 || !!$('#cl-panel.open')); }
    function modal(cls, html) {
        var m = document.createElement('div');
        m.className = 'cl-modal ' + cls; m.setAttribute('role', 'dialog'); m.setAttribute('aria-modal', 'true');
        m.innerHTML = '<div class="cl-box"><button type="button" class="cl-x" aria-label="بستن">✕</button>' + html + '</div>';
        m.addEventListener('click', function (e) { if (e.target === m) closeModal(m); });
        $('.cl-x', m).onclick = function () { closeModal(m); };
        document.body.appendChild(m); modals.push(m); lock();
        requestAnimationFrame(function () { m.classList.add('open'); });
        return m;
    }
    function closeModal(m) { m.classList.remove('open'); modals = modals.filter(function (x) { return x !== m; }); setTimeout(function () { m.remove(); lock(); }, 200); lock(); }
    document.addEventListener('keydown', function (e) {
        if (e.key !== 'Escape') return;
        if (modals.length) closeModal(modals[modals.length - 1]);
        else if ($('#cl-panel.open')) closePanel();
    });

    /* ---------- اینفوگرافیک ---------- */
    var uid = 0;
    function cupSvg(status) {
        var pct = { pending: 0.2, preparing: 0.58, ready: 1, done: 1, canceled: 0 }[status] || 0;
        var id = 'clc' + (++uid);
        return '<svg class="cl-cup" viewBox="0 0 130 120" aria-hidden="true">' +
            '<defs><clipPath id="' + id + '"><path d="M28 44h62v34a28 28 0 0 1-28 28h-6a28 28 0 0 1-28-28z"/></clipPath></defs>' +
            '<ellipse cx="59" cy="108" rx="48" ry="8" class="cl-saucer"/>' +
            '<path d="M90 54h8a11 11 0 0 1 0 22h-10" class="cl-handle" fill="none"/>' +
            '<path d="M28 44h62v34a28 28 0 0 1-28 28h-6a28 28 0 0 1-28-28z" class="cl-cupbody"/>' +
            '<g clip-path="url(#' + id + ')"><rect x="20" y="44" width="80" height="64" class="cl-coffee" style="transform:translateY(' + Math.round((1 - pct) * 62) + 'px)"/></g>' +
            (status !== 'done' && status !== 'canceled' ? '<g class="cl-steam"><path d="M44 36c-6-8 6-12 0-20"/><path d="M60 36c-6-8 6-12 0-20"/><path d="M76 36c-6-8 6-12 0-20"/></g>' : '') +
            (status === 'done' ? '<text x="59" y="86" text-anchor="middle" class="cl-cup-ok">✓</text>' : '') +
            '</svg>';
    }
    function stepper(o, big) {
        if (o.status === 'canceled') return '<div class="cl-cancel">❌ این سفارش لغو شده است</div>';
        var idx = 0;
        STEPS.forEach(function (s, i) { if (s.k === o.status) idx = i; });
        return '<div class="cl-steps' + (big ? ' big' : '') + '" style="--p:' + (idx / (STEPS.length - 1) * 100) + '%">' +
            '<div class="cl-line"><i></i></div>' +
            STEPS.map(function (s, i) {
                return '<div class="cl-step ' + (i < idx ? 'done' : i === idx ? 'cur' : '') + '"><span class="cl-dot">' + (i < idx ? '✓' : s.i) + '</span><b>' + s.t + '</b></div>';
            }).join('') + '</div>';
    }
    function badge(st) { return '<span class="cl-badge ' + st + '">' + STATUS_LABEL[st] + '</span>'; }

    /* ---------- رابط اصلی ---------- */
    var tab = 'dash', view = null, filter = 'all', msg = '';
    function ensureUI() {
        if (!$('#club-btn')) {
            var box = $('.header-actions');
            if (!box) { box = document.createElement('div'); box.className = 'header-actions'; document.body.insertBefore(box, document.body.firstChild); }
            var b = document.createElement('button');
            b.type = 'button'; b.id = 'club-btn'; b.className = 'header-btn';
            b.onclick = function () { openPanel(); };
            box.appendChild(b);
        }
        if (!$('#club-fab')) {
            var f = document.createElement('button');
            f.type = 'button'; f.id = 'club-fab'; f.className = 'cl-fab'; f.hidden = true; f.onclick = openCart;
            document.body.appendChild(f);
        }
        if (!$('#cl-panel')) {
            var p = document.createElement('div');
            p.id = 'cl-panel'; p.setAttribute('role', 'dialog'); p.setAttribute('aria-modal', 'true'); p.setAttribute('aria-label', 'باشگاه مشتریان');
            p.innerHTML = '<div class="cl-sheet"><div class="cl-head"><div><span class="cl-logo">☕</span><b id="cl-title"></b></div><button type="button" class="cl-x" id="cl-close" aria-label="بستن">✕</button></div><nav class="cl-tabs" id="cl-tabs"></nav><div class="cl-body" id="cl-body"></div></div>';
            p.addEventListener('click', function (e) { if (e.target === p) closePanel(); });
            document.body.appendChild(p);
            $('#cl-close').onclick = closePanel;
        }
        renderBtn(); renderFab();
    }
    function renderBtn() {
        var b = $('#club-btn'); if (!b) return;
        var open = DB.orders.filter(function (o) { return OPEN.indexOf(o.status) >= 0; }).length;
        b.innerHTML = '🎖 ' + esc(cfg().name) + (open ? ' <span class="cl-pip">' + num(open) + '</span>' : '');
    }
    function renderFab() {
        var f = $('#club-fab'); if (!f) return;
        var n = cartCount();
        f.hidden = n === 0;
        f.innerHTML = '<span class="cl-fab-ic">🛒</span><span>سبد خرید</span><b>' + num(n) + ' آیتم</b><em>' + money(cartSub()) + '</em>';
    }
    function openPanel(t, v) {
        tab = t || 'dash'; view = v || null; msg = '';
        var p = $('#cl-panel'); p.classList.add('open'); lock(); renderPanel();
        var body = $('#cl-body'); if (body) body.scrollTop = 0;
    }
    function closePanel() { $('#cl-panel').classList.remove('open'); view = null; lock(); }
    function renderPanel() {
        var p = $('#cl-panel'); if (!p) return;
        $('#cl-title').textContent = cfg().name;
        var tabs = [['dash', '🏠', 'داشبورد'], ['orders', '🧾', 'سفارش‌ها'], ['profile', '👤', 'پروفایل']];
        $('#cl-tabs').innerHTML = tabs.map(function (t) {
            return '<button type="button" class="' + (tab === t[0] ? 'on' : '') + '" data-t="' + t[0] + '"><span>' + t[1] + '</span>' + t[2] + '</button>';
        }).join('');
        $$('#cl-tabs button').forEach(function (b) { b.onclick = function () { tab = b.dataset.t; view = null; msg = ''; renderPanel(); $('#cl-body').scrollTop = 0; }; });
        var body = $('#cl-body');
        if (view) body.innerHTML = invoiceView(view);
        else if (tab === 'dash') body.innerHTML = dashView();
        else if (tab === 'orders') body.innerHTML = ordersView();
        else body.innerHTML = profileView();
        bindBody(body);
    }

    /* ---------- داشبورد ---------- */
    var PAL = ['#6E4530', '#14424E', '#1E4736', '#C0813F', '#8C5A3C', '#4F7F8C', '#A8794F'];
    function dashView() {
        var c = cfg(), s = stats(), pr = DB.profile;
        var h = '';
        var pct = s.next ? Math.min(100, Math.round((s.pts - s.level.min) / (s.next.min - s.level.min) * 100)) : 100;
        h += '<section class="cl-hero"><div class="cl-avatar">' + esc(pr && pr.name ? pr.name.trim().charAt(0) : '☕') + '</div><div class="cl-hero-t">' +
            (pr ? '<h2>سلام ' + esc(pr.name.split(' ')[0]) + ' 👋</h2><p>' + esc(c.welcome) + '</p>' :
                '<h2>' + esc(c.welcome) + '</h2><p>برای ثبت سفارش و دریافت امتیاز، پروفایل خود را کامل کنید.</p><button type="button" class="cl-btn" data-go="profile">✏️ تکمیل پروفایل</button>') +
            '</div><div class="cl-level"><span>' + esc(s.level.icon) + '</span><b>' + esc(s.level.name) + '</b>' +
            (s.level.discount ? '<small>' + num(s.level.discount) + '٪ تخفیف دائمی</small>' : '') + '</div>' +
            '<div class="cl-prog"><div class="cl-prog-l"><span>⭐ ' + num(s.pts) + ' امتیاز</span><span>' + (s.next ? num(s.next.min - s.pts) + ' امتیاز تا ' + esc(s.next.icon) + ' ' + esc(s.next.name) : 'بالاترین سطح 🏆') + '</span></div>' +
            '<div class="cl-bar"><i style="width:' + pct + '%"></i></div></div></section>';

        var cur = DB.orders.filter(function (o) { return OPEN.indexOf(o.status) >= 0; })[0];
        if (cur) {
            h += '<section class="cl-card cl-current"><div class="cl-current-top"><div>' + cupSvg(cur.status) + '</div><div class="cl-current-t"><small>سفارش جاری</small><h3>' + badge(cur.status) + '</h3>' +
                '<p class="cl-inv">فاکتور <bdi>' + esc(cur.no) + '</bdi></p><p class="cl-muted">' + fmtDate(cur.ts) + ' • ' + money(cur.total) + '</p>' +
                '<button type="button" class="cl-btn ghost" data-inv="' + cur.id + '">مشاهدهٔ فاکتور</button></div></div>' + stepper(cur, true) + '</section>';
        }
        h += '<div class="cl-grid">' +
            statCard('💰', 'کل خرید', money(s.total), 'تحویل‌شده: ' + money(s.doneTotal), 'brown') +
            statCard('🧾', 'تعداد سفارش‌ها', num(s.count), 'در کل', 'petrol') +
            statCard('⏳', 'در انتظار', num(s.open), 'در جریان', 'amber') +
            statCard('✅', 'تمام‌شده', num(s.done), 'تحویل گرفته‌اید', 'forest') +
            statCard('❌', 'لغو شده', num(s.canceled), 'سفارش', 'red') +
            statCard('☕', 'انواع محصولات سفارشی', num(Object.keys(s.kinds).length), num(s.items) + ' عدد در مجموع', 'cream') +
            '</div>';

        if (s.items) {
            var kinds = Object.keys(s.kinds).map(function (k) { return [k, s.kinds[k]]; }).sort(function (a, b) { return b[1] - a[1]; }).slice(0, 5);
            var mx = kinds[0][1];
            h += '<section class="cl-card"><h3>🏆 محبوب‌ترین‌های شما</h3>' + kinds.map(function (k, i) {
                return '<div class="cl-rank"><span class="cl-rank-n">' + num(i + 1) + '</span><div class="cl-rank-b"><div><b>' + esc(k[0]) + '</b><em>' + num(k[1]) + ' عدد</em></div><div class="cl-bar"><i style="width:' + Math.round(k[1] / mx * 100) + '%"></i></div></div></div>';
            }).join('') + '</section>';

            var cats = Object.keys(s.cats).map(function (k) { return [k, s.cats[k]]; }).sort(function (a, b) { return b[1] - a[1]; });
            var tot = cats.reduce(function (a, c2) { return a + c2[1]; }, 0), acc = 0;
            var grad = cats.map(function (c2, i) { var a0 = acc / tot * 100; acc += c2[1]; return PAL[i % PAL.length] + ' ' + a0 + '% ' + (acc / tot * 100) + '%'; }).join(',');
            h += '<section class="cl-card"><h3>🍩 سهم هر دسته از سفارش‌ها</h3><div class="cl-donut-w"><div class="cl-donut" style="background:conic-gradient(' + grad + ')"><span>' + num(tot) + '<small>آیتم</small></span></div><ul class="cl-legend">' +
                cats.map(function (c2, i) { return '<li><i style="background:' + PAL[i % PAL.length] + '"></i>' + esc(c2[0]) + '<b>' + num(Math.round(c2[1] / tot * 100)) + '٪</b></li>'; }).join('') + '</ul></div></section>';

            var mk = Object.keys(s.months).slice(-6), mm = Math.max.apply(null, mk.map(function (k) { return s.months[k]; }));
            h += '<section class="cl-card"><h3>📈 خرید ماهانه</h3><div class="cl-months">' + mk.map(function (k) {
                return '<div class="cl-mcol"><em>' + toFa(fmt(s.months[k] / 1000)) + 'k</em><div class="cl-mbar"><i style="height:' + Math.max(6, Math.round(s.months[k] / mm * 100)) + '%"></i></div><small>' + esc(k.split('|')[1]) + '</small></div>';
            }).join('') + '</div></section>';
        }

        var last = DB.orders.slice(0, 3);
        h += '<section class="cl-card"><div class="cl-row"><h3>🧾 آخرین فاکتورها</h3>' + (DB.orders.length > 3 ? '<button type="button" class="cl-link" data-go="orders">همه ←</button>' : '') + '</div>' +
            (last.length ? last.map(orderRow).join('') : '<div class="cl-empty">هنوز سفارشی ثبت نکرده‌اید.<br><button type="button" class="cl-btn" data-close="1">☕ مشاهدهٔ منو و ثبت سفارش</button></div>') + '</section>';
        return h;
    }
    function statCard(ic, t, v, sub, tone) {
        return '<div class="cl-stat ' + tone + '"><span class="cl-stat-ic">' + ic + '</span><small>' + t + '</small><b>' + v + '</b><em>' + sub + '</em></div>';
    }
    function orderRow(o) {
        var names = o.items.slice(0, 3).map(function (i) { return esc(i.name) + (i.qty > 1 ? ' ×' + num(i.qty) : ''); }).join('، ') + (o.items.length > 3 ? '…' : '');
        return '<button type="button" class="cl-order" data-inv="' + o.id + '"><div class="cl-order-t"><b><bdi>' + esc(o.no) + '</bdi></b>' + badge(o.status) + '</div><p>' + names + '</p><div class="cl-order-b"><span>' + fmtDate(o.ts) + '</span><b>' + money(o.total) + '</b></div></button>';
    }

    /* ---------- لیست سفارش‌ها ---------- */
    function ordersView() {
        var fs = [['all', 'همه'], ['open', 'در انتظار'], ['done', 'تمام‌شده'], ['canceled', 'لغو شده']];
        var list = DB.orders.filter(function (o) {
            return filter === 'all' || (filter === 'open' ? OPEN.indexOf(o.status) >= 0 : o.status === filter);
        });
        return '<div class="cl-chips">' + fs.map(function (f) { return '<button type="button" class="' + (filter === f[0] ? 'on' : '') + '" data-f="' + f[0] + '">' + f[1] + '</button>'; }).join('') + '</div>' +
            (list.length ? list.map(function (o) { return orderRow(o) + '<div class="cl-mini">' + stepper(o) + '</div>'; }).join('') :
                '<div class="cl-empty">سفارشی برای نمایش نیست.<br><button type="button" class="cl-btn" data-close="1">☕ ثبت سفارش جدید</button></div>');
    }

    /* ---------- فاکتور ---------- */
    function invoiceHTML(o) {
        var pr = DB.profile || {};
        var logo = (window.cafeBrand && window.cafeBrand.logo) ? '<img src="' + esc(window.cafeBrand.logo) + '" alt="" onerror="this.remove()">' : '';
        return '<div class="cl-invoice"><div class="cl-inv-head">' + logo + '<div><h3>' + esc(brandName()) + '</h3><small>فاکتور فروش</small></div><div class="cl-inv-no"><small>شمارهٔ فاکتور</small><b><bdi>' + esc(o.no) + '</bdi></b></div></div>' +
            '<div class="cl-inv-meta"><div><small>مشتری</small><b>' + esc(pr.name || '—') + '</b></div><div><small>تلفن</small><b dir="ltr">' + esc(pr.phone || '—') + '</b></div><div><small>تاریخ</small><b>' + fmtDate(o.ts) + '</b></div><div><small>نوع سفارش</small><b>' + esc(o.table ? 'سر میز ' + toFa(o.table) : 'بیرون‌بر / بدون میز') + '</b></div></div>' +
            '<table class="cl-inv-tbl"><thead><tr><th>#</th><th>شرح</th><th>تعداد</th><th>فی</th><th>مبلغ</th></tr></thead><tbody>' +
            o.items.map(function (it, i) { return '<tr><td>' + num(i + 1) + '</td><td>' + esc(it.name) + (it.label ? ' <small>(' + esc(it.label) + ')</small>' : '') + '</td><td>' + num(it.qty) + '</td><td>' + toFa(fmt(it.price)) + '</td><td>' + toFa(fmt(it.price * it.qty)) + '</td></tr>'; }).join('') +
            '</tbody></table><div class="cl-sum"><div><span>جمع اقلام</span><b>' + money(o.subtotal) + '</b></div>' +
            (o.discount ? '<div class="neg"><span>تخفیف سطح (' + num(o.discountPct) + '٪)</span><b>- ' + money(o.discount) + '</b></div>' : '') +
            (o.tax ? '<div><span>مالیات (' + num(o.taxPct) + '٪)</span><b>' + money(o.tax) + '</b></div>' : '') +
            (o.service ? '<div><span>خدمات (' + num(o.servicePct) + '٪)</span><b>' + money(o.service) + '</b></div>' : '') +
            '<div class="tot"><span>مبلغ قابل پرداخت</span><b>' + money(o.total) + '</b></div></div>' +
            (o.note ? '<p class="cl-note">📝 ' + esc(o.note) + '</p>' : '') + '</div>';
    }
    function invoiceView(id) {
        var o = DB.orders.filter(function (x) { return x.id === id; })[0];
        if (!o) return '<div class="cl-empty">فاکتور پیدا نشد.</div>';
        var c = cfg();
        var acts = '';
        if (OPEN.indexOf(o.status) >= 0) {
            acts += '<button type="button" class="cl-btn" data-act="receive" data-id="' + o.id + '">✅ تحویل گرفتم</button>';
            if (o.status !== 'ready') acts += '<button type="button" class="cl-btn danger" data-act="cancel" data-id="' + o.id + '">لغو سفارش</button>';
        }
        acts += '<button type="button" class="cl-btn ghost" data-act="print" data-id="' + o.id + '">🖨 چاپ</button>';
        if (c.whatsapp) acts += '<button type="button" class="cl-btn ghost" data-act="wa" data-id="' + o.id + '">📲 ارسال به کافه</button>';
        acts += '<button type="button" class="cl-btn ghost" data-act="again" data-id="' + o.id + '">🔁 سفارش مجدد</button>';
        return '<button type="button" class="cl-link" data-back="1">→ بازگشت</button>' +
            '<section class="cl-card cl-current"><div class="cl-current-top"><div>' + cupSvg(o.status) + '</div><div class="cl-current-t"><small>وضعیت سفارش</small><h3>' + badge(o.status) + '</h3><p class="cl-muted">' + fmtDate(o.ts) + '</p></div></div>' + stepper(o, true) + '</section>' +
            invoiceHTML(o) + '<div class="cl-acts">' + acts + '</div>';
    }

    /* ---------- پروفایل ---------- */
    function profileView() {
        var p = DB.profile || {};
        return (msg ? '<div class="cl-msg">' + msg + '</div>' : '') +
            '<form id="cl-pform" class="cl-form" novalidate><h3>👤 اطلاعات مشتری</h3>' +
            (p.code ? '<p class="cl-muted">کد مشتری: <b dir="ltr">' + esc(p.code) + '</b></p>' : '') +
            fld('name', 'نام و نام‌خانوادگی *', p.name, 'text', 'مثلاً علی رضایی') +
            fld('phone', 'شمارهٔ موبایل *', p.phone, 'tel', '09xxxxxxxxx', 'ltr') +
            fld('birth', 'تاریخ تولد (برای هدیه)', p.birth, 'date') +
            fld('email', 'ایمیل', p.email, 'email', 'name@example.com', 'ltr') +
            '<label class="cl-f"><span>آدرس</span><textarea name="address" rows="2">' + esc(p.address || '') + '</textarea></label>' +
            '<label class="cl-f"><span>علاقه‌مندی‌ها / توضیحات</span><textarea name="note" rows="2" placeholder="مثلاً: قهوه بدون شکر">' + esc(p.note || '') + '</textarea></label>' +
            '<div class="cl-err" id="cl-perr"></div><button type="submit" class="cl-btn">💾 ذخیرهٔ اطلاعات</button></form>' +
            '<section class="cl-card"><h3>⚙️ تنظیمات و پشتیبان‌گیری</h3>' +
            '<label class="cl-sw"><input type="checkbox" id="cl-sound" ' + (DB.sound ? 'checked' : '') + '> صدای اعلان سفارش</label>' +
            '<p class="cl-muted">اطلاعات و سفارش‌های شما فقط روی همین دستگاه ذخیره می‌شود. برای انتقال به دستگاه دیگر از پشتیبان استفاده کنید.</p>' +
            '<div class="cl-acts"><button type="button" class="cl-btn ghost" data-act="export">⬇️ دریافت پشتیبان</button><button type="button" class="cl-btn ghost" data-act="import">⬆️ بازیابی پشتیبان</button><button type="button" class="cl-btn danger" data-act="wipe">🗑 پاک‌کردن همه</button></div>' +
            '<input type="file" id="cl-file" accept="application/json" hidden></section>';
    }
    function fld(n, label, v, type, ph, cls) {
        return '<label class="cl-f"><span>' + label + '</span><input name="' + n + '" type="' + type + '" value="' + esc(v || '') + '" ' + (ph ? 'placeholder="' + esc(ph) + '"' : '') + ' class="' + (cls || '') + '" autocomplete="off"></label>';
    }
    function genCode() {
        var a = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', s = '';
        for (var i = 0; i < 4; i++) s += a[Math.floor(Math.random() * a.length)];
        return s;
    }
    function saveProfile(form) {
        var d = {}; $$('input,textarea', form).forEach(function (el) { d[el.name] = el.value.trim(); });
        var err = $('#cl-perr');
        var ph = fa2en(d.phone).replace(/[\s-]/g, '');
        if (d.name.length < 2) { err.textContent = 'نام را وارد کنید.'; return false; }
        if (!/^(\+98|98|0)?9\d{9}$/.test(ph)) { err.textContent = 'شمارهٔ موبایل معتبر نیست (مثال: 09121234567).'; return false; }
        ph = '0' + ph.replace(/^(\+98|98|0)/, '');
        var old = DB.profile || {};
        DB.profile = { code: old.code || genCode(), name: d.name, phone: ph, birth: d.birth, email: d.email, address: d.address, note: d.note, created: old.created || Date.now() };
        save(); renderPanel();
        return true;
    }

    /* ---------- سبد و ثبت سفارش ---------- */
    function totals() {
        var c = cfg(), s = stats(), sub = cartSub();
        var disc = Math.round(sub * s.level.discount / 100), base = sub - disc;
        var tax = Math.round(base * c.taxPercent / 100), svc = Math.round(base * c.servicePercent / 100);
        return { sub: sub, disc: disc, discPct: s.level.discount, tax: tax, taxPct: c.taxPercent, svc: svc, svcPct: c.servicePercent, total: base + tax + svc };
    }
    var cartModal = null;
    function openCart() {
        if (cartModal) closeModal(cartModal);
        cartModal = modal('cl-cart', '<div id="cl-cart-body"></div>');
        renderCart();
    }
    function renderCart() {
        var m = cartModal; if (!m || !m.parentNode) return;
        var body = $('#cl-cart-body', m), c = cfg();
        if (!DB.cart.length) { body.innerHTML = '<h3>🛒 سبد خرید</h3><div class="cl-empty">سبد شما خالی است.</div>'; return; }
        var t = totals();
        body.innerHTML = '<h3>🛒 سبد خرید</h3>' +
            DB.cart.map(function (it, i) {
                return '<div class="cl-line-item"><div><b>' + esc(it.name) + '</b>' + (it.label ? '<small> (' + esc(it.label) + ')</small>' : '') + '<em>' + money(it.price) + '</em></div>' +
                    '<div class="cl-qty"><button type="button" data-q="-1" data-i="' + i + '" aria-label="کم">−</button><span>' + num(it.qty) + '</span><button type="button" data-q="1" data-i="' + i + '" aria-label="زیاد">＋</button></div></div>';
            }).join('') +
            (c.askTable ? '<div class="cl-seg"><label><input type="radio" name="otype" value="table" checked> 🪑 سر میز</label><label><input type="radio" name="otype" value="go"> 🥡 بیرون‌بر</label></div>' +
                '<label class="cl-f" id="cl-tbl"><span>شمارهٔ میز</span><input type="text" inputmode="numeric" name="table" placeholder="مثلاً ۵"></label>' : '') +
            '<label class="cl-f"><span>توضیحات سفارش (اختیاری)</span><textarea name="onote" rows="2" placeholder="مثلاً: بدون شکر"></textarea></label>' +
            '<div class="cl-sum"><div><span>جمع اقلام</span><b>' + money(t.sub) + '</b></div>' +
            (t.disc ? '<div class="neg"><span>تخفیف سطح (' + num(t.discPct) + '٪)</span><b>- ' + money(t.disc) + '</b></div>' : '') +
            (t.tax ? '<div><span>مالیات (' + num(t.taxPct) + '٪)</span><b>' + money(t.tax) + '</b></div>' : '') +
            (t.svc ? '<div><span>خدمات (' + num(t.svcPct) + '٪)</span><b>' + money(t.svc) + '</b></div>' : '') +
            '<div class="tot"><span>مبلغ قابل پرداخت</span><b>' + money(t.total) + '</b></div></div>' +
            '<div class="cl-err" id="cl-cerr"></div>' +
            '<div class="cl-acts"><button type="button" class="cl-btn" id="cl-place">✅ ثبت سفارش</button><button type="button" class="cl-btn ghost" id="cl-clear">خالی کردن سبد</button></div>';
        $$('[data-q]', body).forEach(function (b) {
            b.onclick = function () {
                var it = DB.cart[+b.dataset.i]; it.qty += +b.dataset.q;
                if (it.qty <= 0) DB.cart.splice(+b.dataset.i, 1);
                save(); renderFab(); renderCart();
            };
        });
        var tbl = $('#cl-tbl', body);
        $$('input[name=otype]', body).forEach(function (r) { r.onchange = function () { tbl.style.display = r.value === 'table' ? '' : 'none'; }; });
        $('#cl-clear', body).onclick = function () { DB.cart = []; save(); renderFab(); closeModal(m); };
        $('#cl-place', body).onclick = function () {
            var ty = $('input[name=otype]:checked', body);
            placeOrder({ table: ty && ty.value === 'table' ? (($('[name=table]', body) || {}).value || '').trim() : '', note: ($('[name=onote]', body).value || '').trim() }, body);
        };
    }
    function placeOrder(extra, body) {
        if (!DB.profile) {
            closeModal(cartModal);
            openPanel('profile');
            msg = '⚠️ برای ثبت سفارش ابتدا نام و شمارهٔ موبایل خود را ذخیره کنید.';
            renderPanel(); return;
        }
        if (!DB.cart.length) return;
        var c = cfg(), t = totals();
        DB.seq++;
        var o = {
            id: 'o' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
            no: c.invoicePrefix + '-' + DB.profile.code + '-' + String(DB.seq).padStart(4, '0'),
            ts: Date.now(), status: 'pending',
            items: clone(DB.cart), subtotal: t.sub, discount: t.disc, discountPct: t.discPct,
            tax: t.tax, taxPct: t.taxPct, service: t.svc, servicePct: t.svcPct, total: t.total,
            table: fa2en(extra.table || ''), note: extra.note
        };
        DB.orders.unshift(o); DB.cart = []; save();
        closeModal(cartModal); renderFab(); renderBtn();
        notify({
            icon: '🎉', kind: 'success', sound: true, ttl: 9000,
            title: 'سفارش شما ثبت شد!',
            text: 'فاکتور <bdi>' + esc(o.no) + '</bdi> به مبلغ ' + money(o.total),
            action: { label: 'مشاهدهٔ فاکتور', fn: function () { openPanel('orders', o.id); } }
        });
        if (c.whatsapp) {
            setTimeout(function () {
                notify({ icon: '📲', title: 'سفارش را به کافه اطلاع دهید', text: 'برای اینکه کافه سفارش را ببیند، آن را از طریق واتساپ ارسال کنید.', ttl: 9000, action: { label: 'ارسال به کافه', fn: function () { sendWA(o); } } });
            }, 700);
        }
    }
    function waText(o) {
        var l = ['*سفارش جدید - ' + brandName() + '*', 'فاکتور: ' + o.no, 'مشتری: ' + ((DB.profile || {}).name || ''), 'تلفن: ' + ((DB.profile || {}).phone || ''),
            o.table ? 'میز: ' + o.table : 'بیرون‌بر', ''];
        o.items.forEach(function (i) { l.push('• ' + i.name + (i.label ? ' (' + i.label + ')' : '') + ' × ' + i.qty); });
        l.push('', 'مبلغ کل: ' + fmt(o.total) + ' تومان'); if (o.note) l.push('توضیحات: ' + o.note);
        return l.join('\n');
    }
    function sendWA(o) {
        var n = fa2en(cfg().whatsapp).replace(/\D/g, ''); if (!n) return;
        if (n.charAt(0) === '0') n = '98' + n.slice(1);
        window.open('https://wa.me/' + n + '?text=' + encodeURIComponent(waText(o)), '_blank', 'noopener');
    }

    /* ---------- رویدادهای بدنهٔ پنل ---------- */
    function bindBody(body) {
        $$('[data-go]', body).forEach(function (b) { b.onclick = function () { tab = b.dataset.go; view = null; renderPanel(); body.scrollTop = 0; }; });
        $$('[data-close]', body).forEach(function (b) { b.onclick = closePanel; });
        $$('[data-inv]', body).forEach(function (b) { b.onclick = function () { view = b.dataset.inv; renderPanel(); body.scrollTop = 0; }; });
        $$('[data-back]', body).forEach(function (b) { b.onclick = function () { view = null; renderPanel(); }; });
        $$('[data-f]', body).forEach(function (b) { b.onclick = function () { filter = b.dataset.f; renderPanel(); }; });
        $$('[data-act]', body).forEach(function (b) { b.onclick = function () { act(b.dataset.act, b.dataset.id); }; });
        var f = $('#cl-pform', body);
        if (f) f.onsubmit = function (e) {
            e.preventDefault();
            if (saveProfile(f)) notify({ icon: '✅', title: 'اطلاعات شما ذخیره شد', ttl: 2500 });
        };
        var snd = $('#cl-sound', body); if (snd) snd.onchange = function () { DB.sound = snd.checked; save(); if (snd.checked) chime(); };
        var file = $('#cl-file', body);
        if (file) file.onchange = function () {
            var r = new FileReader();
            r.onload = function () {
                try {
                    var d = JSON.parse(r.result);
                    if (!d || !Array.isArray(d.orders)) throw 0;
                    if (!confirm('اطلاعات فعلی با پشتیبان جایگزین شود؟')) return;
                    DB = d; save(); DB = load(); renderBtn(); renderFab(); renderPanel();
                    notify({ icon: '✅', title: 'پشتیبان بازیابی شد', ttl: 2500 });
                } catch (e) { notify({ icon: '⚠️', title: 'فایل پشتیبان معتبر نیست', ttl: 3000 }); }
            };
            if (file.files[0]) r.readAsText(file.files[0]);
        };
    }
    function act(a, id) {
        var o = DB.orders.filter(function (x) { return x.id === id; })[0];
        if (a === 'receive' && o) { setStatus(o, 'done'); }
        else if (a === 'cancel' && o) { if (confirm('این سفارش لغو شود؟')) setStatus(o, 'canceled'); }
        else if (a === 'print' && o) printInvoice(o);
        else if (a === 'wa' && o) sendWA(o);
        else if (a === 'again' && o) {
            var idx = productIndex(), n = 0;
            o.items.forEach(function (it) {
                var ix = idx[it.pk]; if (!ix || ix.p.available === false) return;
                var vs = variantsOf(ix.p), v = vs.filter(function (x) { return x.label === it.label; })[0] || vs[0]; if (!v) return;
                var f = DB.cart.filter(function (c2) { return c2.pk === it.pk && c2.label === v.label; })[0];
                if (f) f.qty += it.qty; else DB.cart.push({ pk: it.pk, name: ix.p.name, cat: ix.cat, label: v.label, price: v.price, qty: it.qty });
                n++;
            });
            save(); renderFab();
            if (n) { closePanel(); openCart(); } else notify({ icon: '⚠️', title: 'اقلام این سفارش در منوی فعلی موجود نیست', ttl: 3000 });
        }
        else if (a === 'export') {
            var blob = new Blob([JSON.stringify(DB, null, 2)], { type: 'application/json' });
            var l = document.createElement('a'); l.href = URL.createObjectURL(blob); l.download = 'club-backup.json'; document.body.appendChild(l); l.click();
            setTimeout(function () { URL.revokeObjectURL(l.href); l.remove(); }, 800);
        }
        else if (a === 'import') { var fi = $('#cl-file'); if (fi) fi.click(); }
        else if (a === 'wipe') {
            if (confirm('همهٔ اطلاعات پروفایل و سفارش‌های این دستگاه پاک شود؟ این کار قابل بازگشت نیست.')) {
                DB = { profile: null, orders: [], cart: [], seq: 0, sound: true }; save(); renderBtn(); renderFab(); renderPanel();
            }
        }
    }
    function setStatus(o, st, silent) {
        o.status = st; o.statusTs = o.statusTs || {}; o.statusTs[st] = Date.now(); save(); renderBtn();
        if ($('#cl-panel.open')) renderPanel();
        if (silent) return;
        if (st === 'done') notify({ icon: '🎉', kind: 'success', title: 'نوش جان! سفارش تحویل شد', text: 'امتیاز سفارش به حساب شما اضافه شد.', ttl: 5000, sound: true });
    }
    function printInvoice(o) {
        var d = document.createElement('div'); d.id = 'cl-print'; d.innerHTML = invoiceHTML(o);
        document.body.appendChild(d); document.body.classList.add('cl-printing');
        var done = function () { document.body.classList.remove('cl-printing'); d.remove(); window.removeEventListener('afterprint', done); };
        window.addEventListener('afterprint', done);
        setTimeout(function () { window.print(); setTimeout(done, 1500); }, 60);
    }

    /* ---------- پیشرفت خودکار (نمایشی) ---------- */
    function tick() {
        var c = cfg(); if (!c.enabled || !c.autoProgress) return;
        var changed = false;
        DB.orders.forEach(function (o) {
            if (OPEN.indexOf(o.status) < 0 || o.status === 'ready') return;
            var mins = (Date.now() - o.ts) / 60000, want = o.status;
            if (mins >= c.stageMinutes[0] + c.stageMinutes[1]) want = 'ready';
            else if (mins >= c.stageMinutes[0]) want = 'preparing';
            if (want !== o.status && OPEN.indexOf(want) > OPEN.indexOf(o.status)) {
                setStatus(o, want, true); changed = true;
                notify({
                    icon: want === 'ready' ? '🛎️' : '☕', kind: 'success', sound: true, ttl: 7000,
                    title: want === 'ready' ? 'سفارش شما آماده تحویل است!' : 'سفارش شما در حال آماده‌سازی است',
                    text: 'فاکتور <bdi>' + esc(o.no) + '</bdi>',
                    action: { label: 'مشاهده', fn: function () { openPanel('orders', o.id); } }
                });
            }
        });
        if (changed) renderBtn();
    }

    /* ---------- راه‌اندازی ---------- */
    document.addEventListener('click', function (e) {
        var b = e.target.closest && e.target.closest('.cl-add');
        if (!b) return;
        e.preventDefault(); e.stopPropagation();
        onAddClick(b.dataset.pk);
    }, true);

    function init() {
        var c = cfg();
        if (!c.enabled) {
            ['#club-btn', '#club-fab', '#cl-panel'].forEach(function (s) { var el = $(s); if (el) el.remove(); });
            return;
        }
        ensureUI();
        if (typeof window.renderMenu === 'function') window.renderMenu();
        tick();
        if (!window.__clTick) window.__clTick = setInterval(tick, 15000);
    }

    window.Club = { addBtn: addBtn, enabled: function () { return cfg().enabled; }, init: init, open: openPanel };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
