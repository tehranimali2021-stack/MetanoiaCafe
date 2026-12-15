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

    /*SHARED_BEGIN*/
    /* مشترک بین club.js و پنل مدیریت (توسط build.py درج می‌شود) */
    var MCS = (function () {
        var actx = null;
        var SOUND_LIST = [
            ['chime', 'آبشاری ملایم'], ['bell', 'زنگ سرویس'], ['ding', 'دینگ‌دانگ'],
            ['pop', 'قطره (کوتاه)'], ['door', 'زنگ در کافه'], ['fanfare', 'شاد و پرانرژی'],
            ['custom', 'فایل صوتی دلخواه'], ['none', 'بی‌صدا']
        ];
        function ac() {
            var AC = window.AudioContext || window.webkitAudioContext; if (!AC) return null;
            actx = actx || new AC(); if (actx.state === 'suspended') actx.resume();
            return actx;
        }
        function tone(a, f, t, d, type, g, partials) {
            (partials || [[1, 1]]).forEach(function (p) {
                var o = a.createOscillator(), n = a.createGain();
                o.type = type || 'sine'; o.frequency.value = f * p[0];
                n.gain.setValueAtTime(0.0001, t);
                n.gain.exponentialRampToValueAtTime(Math.max(0.0002, g * p[1]), t + 0.025);
                n.gain.exponentialRampToValueAtTime(0.0001, t + d);
                o.connect(n); n.connect(a.destination); o.start(t); o.stop(t + d + 0.05);
            });
        }
        function playSound(type, vol, file) {
            try {
                vol = Math.min(1, Math.max(0, vol == null ? 0.7 : +vol));
                if (type === 'none' || vol === 0) return;
                if (type === 'custom') {
                    if (!file) return;
                    var au = new Audio(file); au.volume = vol; var pr = au.play(); if (pr && pr.catch) pr.catch(function () {}); return;
                }
                var a = ac(); if (!a) return; var t = a.currentTime, g = 0.32 * vol;
                if (type === 'bell') tone(a, 1174.66, t, 1.5, 'sine', g, [[1, 1], [2.76, .45], [5.4, .22]]);
                else if (type === 'ding') { tone(a, 783.99, t, .55, 'sine', g, [[1, 1], [2, .3]]); tone(a, 659.25, t + .33, .9, 'sine', g, [[1, 1], [2, .3]]); }
                else if (type === 'pop') {
                    var o = a.createOscillator(), n = a.createGain(); o.type = 'sine';
                    o.frequency.setValueAtTime(900, t); o.frequency.exponentialRampToValueAtTime(320, t + .13);
                    n.gain.setValueAtTime(g * 1.2, t); n.gain.exponentialRampToValueAtTime(0.0001, t + .18);
                    o.connect(n); n.connect(a.destination); o.start(t); o.stop(t + .2);
                }
                else if (type === 'door') { tone(a, 1760, t, .45, 'triangle', g * .8, [[1, 1], [2.76, .35]]); tone(a, 1760, t + .24, .6, 'triangle', g * .8, [[1, 1], [2.76, .35]]); }
                else if (type === 'fanfare') { [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach(function (f, i) { tone(a, f, t + i * .09, i === 4 ? .7 : .28, 'triangle', g, [[1, 1], [2, .25]]); }); }
                else { [659.25, 783.99, 1046.5].forEach(function (f, i) { tone(a, f, t + i * .16, .55, 'sine', g * .75); }); }
            } catch (e) { /* ignore */ }
        }

        var THEMES = {
            coffee: { name: 'قهوه‌ای', a: '#4a2c1d', b: '#9a6a45', gold: '#F0C98A' },
            forest: { name: 'سبز تیره', a: '#10342a', b: '#2f7a5a', gold: '#F0D9A0' },
            petrol: { name: 'آبی نفتی', a: '#0c2c36', b: '#2a7a8c', gold: '#F2D49B' },
            noir: { name: 'مشکی و طلایی', a: '#151515', b: '#3b3b3b', gold: '#D8B56A' }
        };
        var logos = {};
        function loadLogo(src, cb) {
            if (!src) return cb(null);
            if (logos[src] !== undefined) return cb(logos[src]);
            var im = new Image(), done = false;
            var fin = function (v) { if (done) return; done = true; logos[src] = v; cb(v); };
            im.onload = function () { fin(im); }; im.onerror = function () { fin(null); };
            setTimeout(function () { fin(null); }, 2500);
            im.src = src;
        }
        function fa(n) { return String(n).replace(/\d/g, function (d) { return '۰۱۲۳۴۵۶۷۸۹'[d]; }); }
        function rr(c, x, y, w, h, r) {
            c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r);
            c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
        }
        /* o: {theme,title,brand,logo,name,no,slots,count,rewardText,full,used} */
        function drawCard(o, cb) {
            var go = function (logo) {
                var W = 1000, H = 630, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
                var c = cv.getContext('2d'), T = THEMES[o.theme] || THEMES.coffee;
                var F = 'Vazirmatn, Tahoma, "Segoe UI", sans-serif';
                var slots = Math.max(2, o.slots || 10), count = Math.min(slots, o.count || 0);
                c.save(); rr(c, 0, 0, W, H, 44); c.clip();
                var g = c.createLinearGradient(0, 0, W, H); g.addColorStop(0, T.a); g.addColorStop(1, T.b);
                c.fillStyle = g; c.fillRect(0, 0, W, H);
                c.globalAlpha = .06; c.fillStyle = '#fff';
                for (var i = 0; i < 6; i++) { c.beginPath(); c.arc(100 + i * 180, -10 + (i % 2) * 50, 110, 0, 7); c.fill(); }
                c.globalAlpha = 1;
                if (logo) { c.save(); c.globalAlpha = .09; c.shadowColor = '#000'; c.shadowBlur = 8; c.drawImage(logo, 470, 140, 460, 460); c.restore(); }
                c.textBaseline = 'alphabetic';
                /* سربرگ */
                if (logo) {
                    c.save(); c.beginPath(); c.arc(895, 85, 46, 0, 7); c.closePath(); c.fillStyle = 'rgba(255,255,255,.92)'; c.fill(); c.clip();
                    c.drawImage(logo, 855, 45, 80, 80); c.restore();
                    c.beginPath(); c.arc(895, 85, 46, 0, 7); c.lineWidth = 4; c.strokeStyle = T.gold; c.stroke();
                }
                c.direction = 'rtl'; c.textAlign = 'right';
                c.fillStyle = '#fff'; c.font = '700 46px ' + F; c.fillText(o.brand || '', logo ? 830 : 940, 82);
                c.fillStyle = T.gold; c.font = '400 28px ' + F; c.fillText(o.title || '', logo ? 830 : 940, 122);
                c.textAlign = 'left'; c.fillStyle = T.gold; c.font = '700 54px ' + F; c.fillText(fa(count) + ' از ' + fa(slots), 60, 100);
                /* خانه‌ها */
                var cols = Math.ceil(slots / 2), step = (W - 140) / cols, r = Math.min(62, step * .4);
                var rows = slots > cols ? [330, 330 + Math.min(150, r * 2 + 28)] : [380];
                for (var s = 0; s < slots; s++) {
                    var row = Math.floor(s / cols), col = s % cols;
                    var cx = (W - 70) - step * (col + .5), cy = rows[row];
                    if (s < count) {
                        c.save(); c.shadowColor = 'rgba(0,0,0,.45)'; c.shadowBlur = 14; c.shadowOffsetY = 5;
                        var rg = c.createRadialGradient(cx - r * .3, cy - r * .3, r * .1, cx, cy, r);
                        rg.addColorStop(0, '#fff6dc'); rg.addColorStop(1, T.gold);
                        c.beginPath(); c.arc(cx, cy, r, 0, 7); c.fillStyle = rg; c.fill(); c.restore();
                        c.beginPath(); c.arc(cx, cy, r, 0, 7); c.lineWidth = 5; c.strokeStyle = 'rgba(255,255,255,.7)'; c.stroke();
                        if (logo) {
                            c.save(); c.beginPath(); c.arc(cx, cy, r * .78, 0, 7); c.clip();
                            c.globalAlpha = .96; c.drawImage(logo, cx - r * .78, cy - r * .78, r * 1.56, r * 1.56); c.restore();
                            c.beginPath(); c.arc(cx, cy, r * .78, 0, 7); c.lineWidth = 3; c.strokeStyle = 'rgba(80,50,20,.35)'; c.stroke();
                        } else { c.textAlign = 'center'; c.font = (r * 1.1) + 'px ' + F; c.fillStyle = '#6E4530'; c.fillText('☕', cx, cy + r * .38); }
                    } else {
                        c.save(); c.setLineDash([9, 9]); c.beginPath(); c.arc(cx, cy, r, 0, 7);
                        c.lineWidth = 4; c.strokeStyle = s === slots - 1 ? T.gold : 'rgba(255,255,255,.4)'; c.stroke(); c.restore();
                        c.textAlign = 'center'; c.direction = 'rtl';
                        if (s === slots - 1) { c.font = (r * 1.0) + 'px ' + F; c.fillStyle = '#fff'; c.fillText('🎁', cx, cy + r * .34); }
                        else { c.font = '700 ' + (r * .8) + 'px ' + F; c.fillStyle = 'rgba(255,255,255,.35)'; c.fillText(fa(s + 1), cx, cy + r * .28); }
                    }
                }
                /* پایین کارت */
                c.direction = 'rtl'; c.textAlign = 'right'; c.fillStyle = '#fff'; c.font = '700 40px ' + F; c.fillText(o.name || '', 940, 585);
                c.direction = 'ltr'; c.textAlign = 'left'; c.fillStyle = T.gold; c.font = '600 28px Consolas, monospace'; c.fillText(o.no || '', 60, 585);
                /* روبان جایزه */
                if (o.full && !o.used) {
                    c.save(); c.shadowColor = 'rgba(0,0,0,.4)'; c.shadowBlur = 16;
                    rr(c, 110, 165, 780, 66, 33); c.fillStyle = T.gold; c.fill(); c.restore();
                    c.direction = 'rtl'; c.textAlign = 'center'; c.fillStyle = '#3a2314'; c.font = '700 33px ' + F;
                    c.fillText('🎁 یک ' + (o.rewardText || 'محصول') + ' رایگان دارید', 500, 209);
                }
                if (o.used) {
                    c.save(); c.translate(500, 300); c.rotate(-.2); c.globalAlpha = .92;
                    rr(c, -250, -60, 500, 120, 20); c.fillStyle = 'rgba(0,0,0,.35)'; c.fill();
                    c.lineWidth = 8; c.strokeStyle = '#ffd98a'; c.stroke();
                    c.direction = 'rtl'; c.textAlign = 'center'; c.fillStyle = '#ffd98a'; c.font = '700 64px ' + F; c.fillText('✓ استفاده شد', 0, 22);
                    c.restore();
                }
                c.restore();
                c.lineWidth = 6; c.strokeStyle = 'rgba(255,255,255,.18)'; rr(c, 3, 3, W - 6, H - 6, 42); c.stroke();
                cb(cv.toDataURL('image/png'));
            };
            var withFont = function () { loadLogo(o.logo, go); };
            try {
                if (document.fonts && document.fonts.load) {
                    var done = false, t = setTimeout(function () { if (!done) { done = true; withFont(); } }, 1200);
                    document.fonts.load('700 40px Vazirmatn').then(function () { if (!done) { done = true; clearTimeout(t); withFont(); } }, function () { if (!done) { done = true; clearTimeout(t); withFont(); } });
                } else withFont();
            } catch (e) { withFont(); }
        }
        return { SOUND_LIST: SOUND_LIST, THEMES: THEMES, playSound: playSound, drawCard: drawCard };
    })();
    /*SHARED_END*/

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
        manualTimes: false,
        sound: true,
        soundType: 'chime',
        soundVolume: 0.7,
        soundFile: '',
        card: {
            enabled: true, slots: 10, title: 'کارت باشگاه مشتریان', theme: 'coffee', stampMode: 'item',
            qualifyAll: true, cats: [], prods: [],
            reward: { type: 'any', cat: '', pk: '', maxPrice: 0 }
        }
    };
    var AUTO_MINUTES = [2, 5];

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
        var sm = Array.isArray(s.stageMinutes) && s.stageMinutes.length >= 2 ? s.stageMinutes.map(function (x) { return Math.max(0.1, +x || 1); }) : AUTO_MINUTES;
        c.stageMinutes = c.manualTimes ? sm : AUTO_MINUTES;
        c.soundVolume = Math.min(1, Math.max(0, isNaN(+c.soundVolume) ? 0.7 : +c.soundVolume));
        var k = Object.assign({}, DEFAULTS.card, s.card || {});
        k.reward = Object.assign({}, DEFAULTS.card.reward, (s.card || {}).reward || {});
        k.slots = Math.min(20, Math.max(4, parseInt(k.slots) || 10));
        k.cats = Array.isArray(k.cats) ? k.cats : []; k.prods = Array.isArray(k.prods) ? k.prods : [];
        k.enabled = k.enabled !== false; k.qualifyAll = k.qualifyAll !== false;
        k.reward.maxPrice = Math.max(0, +k.reward.maxPrice || 0);
        c.card = k;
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
                d.cards = Array.isArray(d.cards) ? d.cards : [];
                d.overflow = Array.isArray(d.overflow) ? d.overflow : [];
                d.card = d.card || null;
                return d;
            }
        } catch (e) { /* ignore */ }
        return { profile: null, orders: [], cart: [], seq: 0, sound: true, cards: [], card: null, overflow: [] };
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
    function chime() {
        var c = cfg();
        if (!DB.sound || !c.sound) return;
        MCS.playSound(c.soundType, c.soundVolume, c.soundFile);
        try { if (navigator.vibrate) navigator.vibrate([60, 40, 60]); } catch (e) { /* ignore */ }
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
        var found = DB.cart.filter(function (i) { return !i.free && i.pk === pk && i.label === label; })[0];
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

    /* ---------- کارت باشگاه (مهر با لوگوی کافه) ---------- */
    function pad2(n) { return (n < 10 ? '0' : '') + n; }
    function newCard(n) {
        var k = cfg().card;
        return {
            id: 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 4), n: n,
            no: cfg().invoicePrefix + '-' + DB.profile.code + '-C' + pad2(n),
            stamps: DB.overflow.splice(0, k.slots), redeeming: null, created: Date.now()
        };
    }
    function ensureCard() {
        if (!cfg().card.enabled || !DB.profile) return null;
        if (!DB.card) { DB.card = newCard(DB.cards.length + 1); save(); }
        return DB.card;
    }
    function qualifies(it) {
        var k = cfg().card;
        if (it.free) return false;
        return k.qualifyAll || k.cats.indexOf(it.cat) >= 0 || k.prods.indexOf(it.pk) >= 0;
    }
    function rewardText() {
        var r = cfg().card.reward;
        if (r.type === 'product' && r.pk) return r.pk.split('|').slice(1).join('|') || 'محصول';
        if (r.type === 'category' && r.cat) return 'محصول از دستهٔ ' + r.cat;
        return 'محصول';
    }
    function rewardItems() {
        var r = cfg().card.reward, out = [];
        (window.menuData || []).forEach(function (cat) {
            (cat.products || []).forEach(function (p) {
                if (p.available === false) return;
                var pk = cat.category + '|' + p.name;
                if (r.type === 'product' && pk !== r.pk) return;
                if (r.type === 'category' && cat.category !== r.cat) return;
                var vs = variantsOf(p).sort(function (a, b) { return a.price - b.price; });
                if (!vs.length) return;
                if (r.maxPrice && vs[0].price > r.maxPrice) return;
                out.push({ pk: pk, name: p.name, cat: cat.category, label: vs[0].label });
            });
        });
        return out;
    }
    function stampHint() {
        var k = cfg().card, what = k.qualifyAll ? 'هر محصول' : 'محصولات منتخب';
        return k.stampMode === 'order' ? 'با تحویل هر سفارشِ حاوی ' + what + ' یک مهر با لوگوی کافه روی کارت حک می‌شود.'
            : 'با تحویل هر عدد از ' + what + ' یک مهر با لوگوی کافه روی کارت حک می‌شود.';
    }
    function cardOpts(card, used) {
        var k = cfg().card, pr = DB.profile || {};
        var n = card.stamps ? card.stamps.length : (card.count || 0);
        return {
            theme: k.theme, title: k.title, brand: brandName(), logo: (window.cafeBrand || {}).logo || '',
            name: pr.name || '', no: card.no, slots: k.slots, count: n,
            rewardText: rewardText(), full: n >= k.slots, used: !!used
        };
    }
    function awardStamps(o) {
        var k = cfg().card; if (!k.enabled || o.stamped) return;
        var card = ensureCard(); if (!card) return;
        var units = [];
        if (k.stampMode === 'order') { if (o.items.some(qualifies)) units.push({ ts: Date.now(), no: o.no, name: o.items.filter(qualifies)[0].name }); }
        else o.items.forEach(function (it) { if (qualifies(it)) for (var i = 0; i < it.qty; i++) units.push({ ts: Date.now(), no: o.no, name: it.name }); });
        o.stamped = true;
        if (!units.length) return;
        var wasFull = card.stamps.length >= k.slots;
        units.forEach(function (u) { if (card.stamps.length < k.slots) card.stamps.push(u); else DB.overflow.push(u); });
        if (!wasFull && card.stamps.length >= k.slots) {
            notify({ icon: '🎴', kind: 'success', sound: true, ttl: 9000, title: 'کارت باشگاه شما کامل شد!', text: 'یک ' + esc(rewardText()) + ' رایگان دارید.', action: { label: 'استفاده از جایزه', fn: function () { openPanel('dash'); } } });
        } else if (!wasFull) {
            notify({ icon: '🎴', title: num(units.length) + ' مهر به کارت شما اضافه شد', text: num(k.slots - card.stamps.length) + ' مهر تا جایزه', ttl: 4500 });
        }
    }
    function addFree(it) {
        DB.cart = DB.cart.filter(function (x) { return !x.free; });
        DB.cart.push({ pk: it.pk, name: it.name, cat: it.cat, label: it.label, price: 0, qty: 1, free: true, cardId: DB.card.id });
        save(); renderFab();
        if ($('#cl-panel.open')) closePanel();
        notify({ icon: '🎁', title: it.name + ' رایگان به سبد اضافه شد', ttl: 3200, action: { label: 'مشاهدهٔ سبد', fn: openCart } });
    }
    function useReward() {
        var card = ensureCard(), k = cfg().card;
        if (!card || card.stamps.length < k.slots) return;
        if (card.redeeming) { notify({ icon: '⏳', title: 'جایزهٔ این کارت در یک سفارشِ در جریان است', ttl: 3500 }); return; }
        var items = rewardItems();
        if (!items.length) { notify({ icon: '⚠️', title: 'محصول رایگان در حال حاضر موجود نیست', ttl: 3500 }); return; }
        if (items.length === 1) { addFree(items[0]); return; }
        var html = '<h3>🎁 محصول رایگان خود را انتخاب کنید</h3>', last = null;
        items.forEach(function (it, i) {
            if (it.cat !== last) { html += '<p class="cl-muted" style="margin:10px 0 4px">' + esc(it.cat) + '</p>'; last = it.cat; }
            html += '<button type="button" class="cl-var" data-i="' + i + '"><span>' + esc(it.name) + (it.label ? ' <small>(' + esc(it.label) + ')</small>' : '') + '</span><b>🎁 رایگان</b></button>';
        });
        var m = modal('cl-variant', html);
        $$('.cl-var', m).forEach(function (b) { b.onclick = function () { var it = items[+b.dataset.i]; closeModal(m); addFree(it); }; });
    }
    function finalizeCard(o) {
        var card = DB.card; if (!card) return;
        var f = o.items.filter(function (i) { return i.free; })[0];
        var rec = { id: card.id, no: card.no, n: card.n, done: Date.now(), reward: f ? f.name : '', count: card.stamps.length, image: '' };
        DB.cards.unshift(rec);
        var opts = cardOpts(card, true);
        DB.card = newCard(card.n + 1); save();
        MCS.drawCard(opts, function (url) { rec.image = url; save(); if ($('#cl-panel.open')) renderPanel(); });
        notify({ icon: '🎴', kind: 'success', sound: true, ttl: 9000, title: 'کارت شما تکمیل و ذخیره شد', text: 'تصویر کارت در پروفایل نگه‌داری می‌شود و کارت جدید فعال شد.', action: { label: 'مشاهدهٔ کارت‌ها', fn: function () { openPanel('profile'); } } });
    }
    function cardSection() {
        var k = cfg().card; if (!k.enabled) return '';
        var card = ensureCard();
        if (!card) return '<section class="cl-card"><h3>🎴 ' + esc(k.title) + '</h3><p class="cl-muted">با تکمیل پروفایل، کارت اختصاصی شما به نام خودتان صادر می‌شود. ' + esc(stampHint()) + ' با ' + num(k.slots) + ' مهر، یک ' + esc(rewardText()) + ' رایگان می‌گیرید.</p><button type="button" class="cl-btn" data-go="profile">✏️ تکمیل پروفایل</button></section>';
        var full = card.stamps.length >= k.slots, left = k.slots - card.stamps.length;
        return '<section class="cl-card cl-cardsec"><div class="cl-row"><h3>🎴 ' + esc(k.title) + '</h3><small class="cl-muted">کارت شمارهٔ ' + num(card.n) + '</small></div>' +
            '<div class="cl-cardbox"><img data-paint="active" alt="کارت باشگاه ' + esc((DB.profile || {}).name || '') + '"></div>' +
            '<p class="cl-cardnote">' + (full ? (card.redeeming ? '⏳ جایزهٔ شما در یک سفارشِ در جریان است؛ پس از تحویل، کارت ذخیره و کارت جدید فعال می‌شود.' : '🎉 کارت شما کامل است! یک ' + esc(rewardText()) + ' رایگان دارید.') : num(left) + ' مهر دیگر تا یک ' + esc(rewardText()) + ' رایگان. ' + esc(stampHint())) + '</p>' +
            '<div class="cl-acts">' + (full && !card.redeeming ? '<button type="button" class="cl-btn" data-act="usereward">🎁 استفاده از محصول رایگان</button>' : '') +
            '<button type="button" class="cl-btn ghost" data-act="dlcard" data-id="active">⬇️ ذخیرهٔ تصویر کارت</button></div></section>';
    }
    function archiveSection() {
        if (!DB.cards.length) return '';
        return '<section class="cl-card"><h3>🗂 کارت‌های تکمیل‌شده</h3><div class="cl-archive">' + DB.cards.map(function (c) {
            return '<figure><img ' + (c.image ? 'src="' + c.image + '"' : 'data-paint="arch:' + c.id + '"') + ' alt="کارت ' + num(c.n) + '"><figcaption>کارت ' + num(c.n) + ' • ' + fmtDate(c.done) + (c.reward ? '<br>🎁 ' + esc(c.reward) + ' رایگان' : '') +
                '<button type="button" class="cl-link" data-act="dlcard" data-id="' + c.id + '">⬇️ ذخیره</button></figcaption></figure>';
        }).join('') + '</div></section>';
    }
    function paintCards(body) {
        $$('[data-paint]', body).forEach(function (img) {
            var v = img.getAttribute('data-paint');
            if (v === 'active') { if (DB.card) MCS.drawCard(cardOpts(DB.card, false), function (u) { img.src = u; }); }
            else { var rec = DB.cards.filter(function (c) { return 'arch:' + c.id === v; })[0]; if (rec) MCS.drawCard(cardOpts(rec, true), function (u) { img.src = u; }); }
        });
    }
    function downloadCard(id) {
        var done = function (url, name) { var l = document.createElement('a'); l.href = url; l.download = 'card-' + name + '.png'; document.body.appendChild(l); l.click(); setTimeout(function () { l.remove(); }, 500); };
        if (id === 'active') { if (DB.card) MCS.drawCard(cardOpts(DB.card, false), function (u) { done(u, DB.card.no); }); return; }
        var rec = DB.cards.filter(function (c) { return c.id === id; })[0]; if (!rec) return;
        if (rec.image) done(rec.image, rec.no); else MCS.drawCard(cardOpts(rec, true), function (u) { done(u, rec.no); });
    }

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
        paintCards(body);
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

        h += cardSection();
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
            o.items.map(function (it, i) { return '<tr><td>' + num(i + 1) + '</td><td>' + (it.free ? '🎁 ' : '') + esc(it.name) + (it.label ? ' <small>(' + esc(it.label) + ')</small>' : '') + '</td><td>' + num(it.qty) + '</td><td>' + (it.free ? 'رایگان' : toFa(fmt(it.price))) + '</td><td>' + (it.free ? 'رایگان' : toFa(fmt(it.price * it.qty))) + '</td></tr>'; }).join('') +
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
            archiveSection() +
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
                if (it.free) return '<div class="cl-line-item free"><div><b>🎁 ' + esc(it.name) + '</b>' + (it.label ? '<small> (' + esc(it.label) + ')</small>' : '') + '<em>رایگان — جایزهٔ کارت باشگاه</em></div><button type="button" class="cl-qty-x" data-del="' + i + '" aria-label="حذف">✕</button></div>';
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
        $$('[data-del]', body).forEach(function (b) { b.onclick = function () { DB.cart.splice(+b.dataset.del, 1); save(); renderFab(); renderCart(); }; });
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
        var freeIt = DB.cart.filter(function (i) { return i.free; })[0];
        if (freeIt) {
            var cd = ensureCard();
            if (!cd || cd.stamps.length < cfg().card.slots || cd.redeeming || cd.id !== freeIt.cardId) {
                DB.cart = DB.cart.filter(function (i) { return !i.free; }); save(); renderFab(); renderCart();
                notify({ icon: '⚠️', title: 'جایزهٔ کارت برای این سفارش معتبر نیست', text: 'محصول رایگان از سبد حذف شد.', ttl: 5000 });
                return;
            }
        }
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
        if (freeIt) { o.freeCard = DB.card.id; DB.card.redeeming = o.id; }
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
        o.items.forEach(function (i) { l.push('• ' + i.name + (i.label ? ' (' + i.label + ')' : '') + ' × ' + i.qty + (i.free ? ' (رایگان - جایزهٔ کارت)' : '')); });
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
                if (it.free) return;
                var ix = idx[it.pk]; if (!ix || ix.p.available === false) return;
                var vs = variantsOf(ix.p), v = vs.filter(function (x) { return x.label === it.label; })[0] || vs[0]; if (!v) return;
                var f = DB.cart.filter(function (c2) { return c2.pk === it.pk && c2.label === v.label; })[0];
                if (f) f.qty += it.qty; else DB.cart.push({ pk: it.pk, name: ix.p.name, cat: ix.cat, label: v.label, price: v.price, qty: it.qty });
                n++;
            });
            save(); renderFab();
            if (n) { closePanel(); openCart(); } else notify({ icon: '⚠️', title: 'اقلام این سفارش در منوی فعلی موجود نیست', ttl: 3000 });
        }
        else if (a === 'usereward') { useReward(); }
        else if (a === 'dlcard') { downloadCard(id); }
        else if (a === 'export') {
            var blob = new Blob([JSON.stringify(DB, null, 2)], { type: 'application/json' });
            var l = document.createElement('a'); l.href = URL.createObjectURL(blob); l.download = 'club-backup.json'; document.body.appendChild(l); l.click();
            setTimeout(function () { URL.revokeObjectURL(l.href); l.remove(); }, 800);
        }
        else if (a === 'import') { var fi = $('#cl-file'); if (fi) fi.click(); }
        else if (a === 'wipe') {
            if (confirm('همهٔ اطلاعات پروفایل و سفارش‌های این دستگاه پاک شود؟ این کار قابل بازگشت نیست.')) {
                DB = { profile: null, orders: [], cart: [], seq: 0, sound: true, cards: [], card: null, overflow: [] }; save(); renderBtn(); renderFab(); renderPanel();
            }
        }
    }
    function setStatus(o, st, silent) {
        o.status = st; o.statusTs = o.statusTs || {}; o.statusTs[st] = Date.now();
        if (st === 'canceled' && o.freeCard && DB.card && DB.card.redeeming === o.id) DB.card.redeeming = null;
        if (st === 'done') {
            awardStamps(o);
            if (o.freeCard && DB.card && DB.card.redeeming === o.id) finalizeCard(o);
        }
        save(); renderBtn();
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
