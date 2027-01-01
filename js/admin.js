/* ===== خفاجة ستور: لوحة التحكم ===== */
{
const db = window.khDb;
const BUCKET = window.KH_CONFIG.bucket;
const PAGE = 30;
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const norm = (s) => String(s).toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي');

let signupMode = false;
let CATS = [], PRODUCTS = [], shown = PAGE, editing = null, newPhoto = null, removePhoto = false;
let extras = []; /* {path} صورة موجودة أو {blob,url} صورة جديدة */
const MAX_EXTRA = 8;

/* ---------- helpers ---------- */
let toastTimer;
function toast(msg) {
  const el = $('#toast'); el.textContent = msg; el.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
}
function show(view) {
  ['loginView', 'pendingView', 'panelView'].forEach(v => { $('#' + v).hidden = v !== view; });
  $('#logoutBtn').hidden = view === 'loginView';
}
function arErr(e) {
  const m = (e && e.message) || '';
  if (/Invalid login/i.test(m)) return 'الإيميل أو الباسورد غلط.';
  if (/Email not confirmed/i.test(m)) return 'الحساب لسه مش متفعّل. قول لـ Claude في الشات.';
  if (/already registered/i.test(m)) return 'الإيميل ده عليه حساب قبل كده. ادخل بيه.';
  if (/Password should be/i.test(m)) return 'الباسورد ضعيف. خليه 8 حروف أو أرقام على الأقل.';
  if (/network|fetch/i.test(m)) return 'مفيش نت، أو الموقع مش واصل. جرّب تاني.';
  return 'حصلت مشكلة: ' + m;
}
function askConfirm(text) {
  return new Promise(res => {
    $('#confirmText').textContent = text; $('#confirmBox').hidden = false;
    const done = (v) => { $('#confirmBox').hidden = true; $('#confirmYes').onclick = $('#confirmNo').onclick = null; res(v); };
    $('#confirmYes').onclick = () => done(true); $('#confirmNo').onclick = () => done(false);
  });
}

/* ---------- auth ---------- */
async function checkSession() {
  const { data: { session } } = await db.auth.getSession();
  if (!session) return show('loginView');
  const { data, error } = await db.from('admins').select('user_id').eq('user_id', session.user.id).maybeSingle();
  if (error || !data) return show('pendingView');
  show('panelView');
  loadOrders();
  loadCustomers(true);
  loadPromos();
  startOrderTimer();
  loadStats();
  loadKeyStatus();
  loadRules();
  await loadAll();
  loadCosts();
  if (location.hash === '#key') openKeyCard();
  if (location.hash === '#rules') openKeyCard('rForm');
}
function openKeyCard(id = 'kForm') {
  const t = document.querySelector('.tab[data-tab="settings"]');
  if (t) t.click();
  setTimeout(() => { const f = document.getElementById(id); if (f) { f.scrollIntoView({ behavior: 'smooth', block: 'start' }); f.style.outline = '3px solid #e0b04f'; } }, 300);
}
function setMode(signup) {
  signupMode = signup;
  $('#loginTitle').textContent = signup ? 'اعمل حساب الأدمن' : 'تسجيل الدخول';
  $('#loginBtn').textContent = signup ? 'اعمل الحساب' : 'دخول';
  if ($('#toggleMode')) $('#toggleMode').textContent = signup ? 'عندي حساب، عايز أدخل' : 'أول مرة؟ اعمل حسابك';
  $('#password').autocomplete = signup ? 'new-password' : 'current-password';
  $('#pwHint').hidden = !signup;
  $('#loginMsg').textContent = '';
}
async function onLogin(e) {
  e.preventDefault();
  const email = $('#email').value.trim(), password = $('#password').value;
  $('#loginBtn').disabled = true; $('#loginMsg').textContent = 'استنى شوية...';
  try {
    if (signupMode) {
      const { error } = await db.auth.signUp({ email, password });
      if (error) throw error;
      $('#loginMsg').textContent = 'الحساب اتعمل. قول لـ Claude في الشات إنك عملته عشان يفعّله، وبعدها ادخل بنفس الإيميل والباسورد.';
      setTimeout(() => setMode(false), 100);
    } else {
      const { error } = await db.auth.signInWithPassword({ email, password });
      if (error) throw error;
      $('#password').value = '';
      await checkSession();
    }
  } catch (err) { $('#loginMsg').textContent = arErr(err); }
  finally { $('#loginBtn').disabled = false; }
}

/* ---------- data ---------- */
async function loadAll() {
  const [c, p] = await Promise.all([
    db.from('categories').select('*').order('sort'),
    db.from('products').select('*').order('sort').order('id'),
  ]);
  if (c.error || p.error) return toast(arErr(c.error || p.error));
  CATS = c.data; PRODUCTS = p.data;
  fillCatSelects(); renderProducts(); renderCats(); loadSettings();
}
const cairoToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
const onOffer = (p) => p.offer_price != null && p.price != null && Number(p.offer_price) < Number(p.price) && (!p.offer_until || p.offer_until >= cairoToday());
/* أقرب جمعة جاية (أو النهارده لو النهارده جمعة)، عشان عروض المحل خميس وجمعة */
function nextFriday() {
  const t = cairoToday(), d = new Date(t + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + ((5 - d.getUTCDay() + 7) % 7));
  return d.toISOString().slice(0, 10);
}
const catName = (id) => (CATS.find(c => c.id === id) || {}).name || 'من غير قسم';
function fillCatSelects() {
  const opts = CATS.map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('');
  $('#pCat').innerHTML = `<option value="all">كل الأقسام</option><option value="offers">🔥 اللي عليها عرض</option>${opts}<option value="none">من غير قسم</option>`;
  $('#pCategory').innerHTML = `<option value="">من غير قسم</option>${opts}`;
}

/* ---------- products ---------- */
function filteredProducts() {
  const q = norm($('#pSearch').value.trim()), cat = $('#pCat').value;
  return PRODUCTS.filter(p =>
    (cat === 'all' || (cat === 'offers' ? onOffer(p) : cat === 'none' ? !p.category_id : p.category_id === cat)) &&
    (!q || norm(p.name).includes(q)));
}
function renderProducts() {
  const list = filteredProducts();
  $('#pCount').textContent = `${list.length} منتج، منهم ${list.filter(p => p.image_path).length} بصورة`;
  $('#pList').innerHTML = list.slice(0, shown).map(p => `
    <button class="pitem${p.visible ? '' : ' off'}" data-id="${p.id}">
      ${p.image_path ? `<img src="${esc(window.khImg(p.image_path))}" alt="" loading="lazy">` : `<span class="noimg">📷</span>`}
      <span class="pinfo"><strong>${esc(p.name)}</strong>
        <small>${esc(catName(p.category_id))}${p.price != null ? ' · ' + Number(p.price).toLocaleString('ar-EG') + ' ج.م' : ''}${onOffer(p) ? ' · 🔥 عرض ' + Number(p.offer_price).toLocaleString('ar-EG') : ''}${p.visible ? '' : ' · مخفي'}</small></span>
    </button>`).join('') || '<p class="muted">مفيش منتجات بالبحث ده.</p>';
  $('#pMore').hidden = list.length <= shown;
}
function openEditor(p) {
  editing = p || null; newPhoto = null; removePhoto = false;
  $('#pFormTitle').textContent = p ? 'تعديل منتج' : 'منتج جديد';
  $('#pName').value = p ? p.name : '';
  $('#pCategory').value = p ? (p.category_id || '') : ($('#pCat').value !== 'all' && $('#pCat').value !== 'none' ? $('#pCat').value : '');
  $('#pPrice').value = p && p.price != null ? p.price : '';
  $('#pCost').value = p && COSTS[p.id] != null ? COSTS[p.id] : '';
  costHint();
  $('#pOffer').value = p && p.offer_price != null ? p.offer_price : '';
  $('#pOfferUntil').value = p && p.offer_until ? p.offer_until : '';
  $('#pDesc').value = p ? (p.description || '') : '';
  $('#pSpecs').value = p ? (p.specs || '') : '';
  extras = (p && p.images ? p.images : []).map(path => ({ path })); renderExtras(); $('#pExtraFile').value = '';
  $('#pVisible').checked = p ? p.visible : true;
  $('#pDelete').hidden = !p; $('#pMsg').textContent = ''; $('#pFile').value = '';
  setPhotoPreview(p && p.image_path ? window.khImg(p.image_path) : '');
  $('#editor').hidden = false;
}
function renderExtras() {
  $('#pExtraList').innerHTML = extras.map((x, i) =>
    `<div class="xitem"><img src="${esc(x.url || window.khImg(x.path))}" alt=""><button type="button" data-xdel="${i}" aria-label="شيل الصورة">✕</button></div>`).join('');
}
async function onPickExtras(e) {
  const files = [...e.target.files]; e.target.value = '';
  for (const f of files) {
    if (extras.length >= MAX_EXTRA) { toast(`أقصى عدد ${MAX_EXTRA} صور زيادة`); break; }
    try { const blob = await shrink(f); extras.push({ blob, url: URL.createObjectURL(blob) }); } catch (err) { toast(err.message); }
  }
  renderExtras();
}
function setPhotoPreview(src) {
  $('#pPhoto').hidden = !src; $('#pNoPhoto').hidden = !!src; $('#pRemovePhoto').hidden = !src;
  if (src) $('#pPhoto').src = src; else $('#pPhoto').removeAttribute('src');
}
/* بنصغّر الصورة على الموبايل قبل الرفع عشان الموقع يفضل سريع */
function shrink(file, max = 1000, quality = 0.82) {
  return new Promise((resolve, reject) => {
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
      c.toBlob(b => b ? resolve(b) : reject(new Error('image')), 'image/jpeg', quality);
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('الصورة دي مش بتفتح')); };
    img.src = url;
  });
}
async function onPickPhoto(e) {
  const f = e.target.files[0]; if (!f) return;
  try { newPhoto = await shrink(f); removePhoto = false; setPhotoPreview(URL.createObjectURL(newPhoto)); }
  catch (err) { toast(err.message); }
}
/* سعر الشراء: بيتحفظ في جدول لوحده محدش يقراه غير الأدمن */
let COSTS = {};
async function loadCosts() {
  const r = await db.from('product_costs').select('product_id,cost');
  if (r.error) return;
  COSTS = {}; r.data.forEach(x => { COSTS[x.product_id] = Number(x.cost); });
  const c = await db.rpc('cost_coverage');
  const el = $('#pCostInfo');
  if (el && c.data) el.textContent = c.data.missing ? `${Number(c.data.missing).toLocaleString('ar-EG')} منتج عليه سعر ومن غير سعر شراء، فمفيش عليه خصم موقع لحد ما تكتب سعر الشراء.` : 'كل المنتجات اللي عليها سعر ليها سعر شراء، فخصم الموقع بيتحسب عليها.';
}
function unitNow() {
  const price = Number($('#pPrice').value), offer = $('#pOffer').value.trim();
  return offer !== '' && Number(offer) < price ? Number(offer) : price;
}
function costHint() {
  const cost = $('#pCost').value.trim(), unit = unitNow();
  const el = $('#pCostHint');
  if (cost === '' || !$('#pPrice').value.trim()) { el.textContent = 'من غير سعر الشراء، مفيش خصم موقع على المنتج ده.'; return; }
  const d = Math.floor(0.4 * Math.max(unit - Number(cost), 0));
  el.textContent = `خصم الموقع (40% من المكسب): ${d.toLocaleString('ar-EG')} ج.م، والزبون يدفع ${(unit - d).toLocaleString('ar-EG')} ج.م.`;
}
async function saveCost(id) {
  const raw = $('#pCost').value.trim();
  if (raw === '') {
    if (COSTS[id] == null) return;
    const r = await db.from('product_costs').delete().eq('product_id', id); if (r.error) throw r.error;
    delete COSTS[id]; return;
  }
  const cost = Number(raw); if (!(cost >= 0)) return;
  if (COSTS[id] === cost) return;
  const r = await db.from('product_costs').upsert({ product_id: id, cost, source: 'لوحة التحكم', updated_at: new Date().toISOString() });
  if (r.error) throw r.error;
  COSTS[id] = cost;
}
async function onSaveProduct(e) {
  e.preventDefault();
  const name = $('#pName').value.trim(); if (!name) return;
  const priceRaw = $('#pPrice').value.trim();
  const offerRaw = $('#pOffer').value.trim();
  if (offerRaw !== '' && (priceRaw === '' || Number(offerRaw) >= Number(priceRaw))) {
    $('#pMsg').textContent = 'سعر العرض لازم يبقى أقل من السعر العادي.'; return;
  }
  const row = {
    name, category_id: $('#pCategory').value || null,
    price: priceRaw === '' ? null : Number(priceRaw),
    description: $('#pDesc').value.trim() || null,
    specs: $('#pSpecs').value.trim() || null,
    visible: $('#pVisible').checked,
    offer_price: offerRaw === '' ? null : Number(offerRaw),
    offer_until: offerRaw === '' ? null : ($('#pOfferUntil').value || null),
  };
  $('#pSave').disabled = true; $('#pMsg').textContent = 'بيتحفظ...';
  try {
    let saved;
    if (editing) {
      const r = await db.from('products').update(row).eq('id', editing.id).select().single();
      if (r.error) throw r.error; saved = r.data;
    } else {
      const maxSort = PRODUCTS.reduce((m, p) => Math.max(m, p.sort || 0), 0);
      const r = await db.from('products').insert({ ...row, sort: maxSort + 1 }).select().single();
      if (r.error) throw r.error; saved = r.data;
    }
    await saveCost(saved.id);
    const oldPath = saved.image_path;
    if (newPhoto) {
      const path = `p${saved.id}-${Date.now()}.jpg`;
      const up = await db.storage.from(BUCKET).upload(path, newPhoto, { contentType: 'image/jpeg', cacheControl: '31536000' });
      if (up.error) throw up.error;
      const r = await db.from('products').update({ image_path: path }).eq('id', saved.id).select().single();
      if (r.error) throw r.error; saved = r.data;
      if (oldPath) await db.storage.from(BUCKET).remove([oldPath]);
    } else if (removePhoto && oldPath) {
      const r = await db.from('products').update({ image_path: null }).eq('id', saved.id).select().single();
      if (r.error) throw r.error; saved = r.data;
      await db.storage.from(BUCKET).remove([oldPath]);
    }
    const before = saved.images || [];
    const paths = [];
    for (const [k, x] of extras.entries()) {
      if (x.path) { paths.push(x.path); continue; }
      const path = `p${saved.id}-x${Date.now()}-${k}.jpg`;
      const up = await db.storage.from(BUCKET).upload(path, x.blob, { contentType: 'image/jpeg', cacheControl: '31536000' });
      if (up.error) throw up.error;
      paths.push(path); extras[k] = { path };
    }
    if (paths.join('|') !== before.join('|')) {
      const r = await db.from('products').update({ images: paths }).eq('id', saved.id).select().single();
      if (r.error) throw r.error; saved = r.data;
      const gone = before.filter(x => !paths.includes(x) && !x.startsWith('images/') && !/^https:/.test(x));
      if (gone.length) await db.storage.from(BUCKET).remove(gone);
    }
    const i = PRODUCTS.findIndex(p => p.id === saved.id);
    if (i >= 0) PRODUCTS[i] = saved; else PRODUCTS.push(saved);
    $('#editor').hidden = true; renderProducts(); toast('اتحفظ ✔');
  } catch (err) { $('#pMsg').textContent = arErr(err); }
  finally { $('#pSave').disabled = false; }
}
async function onDeleteProduct() {
  if (!editing) return;
  if (!(await askConfirm(`تمسح "${editing.name}" من الموقع خالص؟ مش هينفع ترجّعه.`))) return;
  const r = await db.from('products').delete().eq('id', editing.id);
  if (r.error) return toast(arErr(r.error));
  const files = [editing.image_path, ...(editing.images || [])].filter(x => x && !x.startsWith('images/') && !/^https:/.test(x));
  if (files.length) await db.storage.from(BUCKET).remove(files);
  PRODUCTS = PRODUCTS.filter(p => p.id !== editing.id);
  $('#editor').hidden = true; renderProducts(); toast('اتمسح');
}

/* ---------- categories ---------- */
function renderCats() {
  $('#cList').innerHTML = CATS.map(c => `
    <div class="crow" data-id="${esc(c.id)}">
      <input class="cname" value="${esc(c.name)}" aria-label="اسم القسم">
      <input class="csort" type="number" value="${c.sort}" aria-label="الترتيب" dir="ltr">
      <button class="btn primary csave" type="button">حفظ</button>
      <button class="btn danger-ghost cdel" type="button">مسح</button>
    </div>`).join('');
}
async function onCatClick(e) {
  const row = e.target.closest('.crow'); if (!row) return;
  const id = row.dataset.id;
  if (e.target.closest('.csave')) {
    const name = $('.cname', row).value.trim(), sort = Number($('.csort', row).value) || 0;
    if (!name) return;
    const r = await db.from('categories').update({ name, sort }).eq('id', id);
    if (r.error) return toast(arErr(r.error));
    Object.assign(CATS.find(c => c.id === id), { name, sort });
    CATS.sort((a, b) => a.sort - b.sort); fillCatSelects(); renderCats(); renderProducts(); toast('اتحفظ ✔');
  }
  if (e.target.closest('.cdel')) {
    const c = CATS.find(x => x.id === id);
    if (!(await askConfirm(`تمسح قسم "${c.name}"؟ منتجاته هتفضل موجودة من غير قسم.`))) return;
    const r = await db.from('categories').delete().eq('id', id);
    if (r.error) return toast(arErr(r.error));
    CATS = CATS.filter(x => x.id !== id);
    PRODUCTS.forEach(p => { if (p.category_id === id) p.category_id = null; });
    fillCatSelects(); renderCats(); renderProducts(); toast('اتمسح');
  }
}
async function onCatAdd(e) {
  e.preventDefault();
  const name = $('#cNewName').value.trim(); if (!name) return;
  const id = 'c' + Date.now().toString(36);
  const sort = CATS.reduce((m, c) => Math.max(m, c.sort), 0) + 1;
  const r = await db.from('categories').insert({ id, name, sort });
  if (r.error) return toast(arErr(r.error));
  CATS.push({ id, name, sort }); $('#cNewName').value = '';
  fillCatSelects(); renderCats(); toast('القسم اتضاف ✔');
}

/* ---------- settings ---------- */
const FIELDS = [
  ['shop_name', 'اسم المحل'], ['tagline', 'العنوان الكبير في أول الموقع'], ['hero_sub', 'الجملة اللي تحته', 'area'],
  ['about', 'مين إحنا', 'area'], ['phone1', 'رقم تليفون 1'], ['phone2', 'رقم تليفون 2'], ['phone3', 'رقم تليفون 3'],
  ['whatsapp', 'رقم الواتساب بالكود الدولي (مثلاً 201007100312)'], ['address', 'العنوان'],
  ['hours', 'المواعيد', 'area'], ['delivery', 'التوصيل', 'area'],
  ['instagram', 'لينك إنستجرام'], ['facebook', 'لينك فيسبوك'], ['maps', 'لينك خرائط جوجل'],
  ['rating', 'تقييم جوجل (مثلاً 4.5)'], ['rating_count', 'عدد التقييمات'],
  ['show_prices', 'إظهار الأسعار في الموقع', 'yesno'],
];
async function loadSettings() {
  const r = await db.from('settings').select('key,value');
  if (r.error) return toast(arErr(r.error));
  const S = Object.fromEntries(r.data.map(x => [x.key, x.value]));
  $('#sFields').innerHTML = FIELDS.map(([k, label, type]) => {
    const v = esc(S[k] ?? '');
    if (type === 'area') return `<label>${label}<textarea name="${k}" rows="3">${v}</textarea></label>`;
    if (type === 'yesno') return `<label>${label}<select name="${k}"><option value="no"${S[k] !== 'yes' ? ' selected' : ''}>لا، خلي الزبون يسأل واتساب</option><option value="yes"${S[k] === 'yes' ? ' selected' : ''}>أيوه، اظهر السعر</option></select></label>`;
    return `<label>${label}<input name="${k}" value="${v}"${/phone|whatsapp|instagram|facebook|maps|rating/.test(k) ? ' dir="ltr"' : ''}></label>`;
  }).join('');
}
async function onSaveSettings(e) {
  e.preventDefault();
  const rows = FIELDS.map(([k]) => ({ key: k, value: (e.target.elements[k].value || '').trim() }));
  const bad = rows.find(r => /instagram|facebook|maps/.test(r.key) && r.value && !/^https:\/\//.test(r.value));
  if (bad) return toast('اللينكات لازم تبدأ بـ https://');
  const r = await db.from('settings').upsert(rows);
  toast(r.error ? arErr(r.error) : 'بيانات المحل اتحفظت ✔');
}

/* ---------- stats ---------- */
let STATS = null, statPeriod = 'today';
const num = (n) => Number(n || 0).toLocaleString('ar-EG');
const escS = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
async function loadStats() {
  const { data, error } = await db.rpc('shop_stats');
  if (error) return toast(arErr(error));
  STATS = data; renderStats();
}
function renderStats() {
  if (!STATS) return;
  const P = STATS.periods || {};
  const p = P[statPeriod] || {}, prev = P.prev7 || {};
  const set = (id, v) => { $('#' + id).textContent = v; };
  set('kOrders', num(p.orders)); set('kSales', money(p.sales));
  set('kVisitors', num(p.visitors)); set('kVisits', num(p.visits));
  set('kWa', num(p.whatsapp)); set('kSearch', num(p.searches)); set('kChat', num(p.chats));
  /* المقارنة: النهارده قصاد متوسط آخر 7 أيام */
  const cmp = (id, key, isMoney) => {
    const el = $('#' + id); if (!el) return;
    if (statPeriod !== 'today') { el.textContent = ''; return; }
    const avg = Number(prev[key] || 0) / 7;
    const shown = isMoney ? money(Math.round(avg)) : num(Math.round(avg * 10) / 10);
    const today = Number(p[key] || 0);
    el.className = today > avg ? 'up' : today < avg ? 'down' : '';
    el.textContent = `متوسط 7 أيام: ${shown}`;
  };
  cmp('cOrders', 'orders'); cmp('cSales', 'sales', true); cmp('cVisitors', 'visitors'); cmp('cVisits', 'visits');
  cmp('cWa', 'whatsapp'); cmp('cSearch', 'searches'); cmp('cChat', 'chats');
  const days = STATS.daily || [];
  const max = Math.max(1, ...days.map(d => Math.max(d.visitors, d.whatsapp || 0, d.orders || 0)));
  $('#stDaily').innerHTML = days.slice().reverse().map((d, i) => {
    const dt = new Date(d.day + 'T12:00:00');
    const lbl = i === 0 ? 'النهارده' : i === 1 ? 'امبارح' : dt.toLocaleDateString('ar-EG', { weekday: 'short', day: 'numeric', month: 'numeric' });
    const bar = (cls, v) => `<div class="dbar"><i class="${cls}" style="width:${v ? Math.max(3, Math.round(v / max * 100)) : 0}%"></i><b>${num(v)}</b></div>`;
    return `<div class="day"><small>${escS(lbl)}</small><div class="dbars">${bar('lg-v', d.visitors)}${bar('lg-w', d.whatsapp || 0)}${bar('lg-o', d.orders || 0)}</div></div>`;
  }).join('');
  const li = (arr, key) => arr.length ? arr.map(x => `<li><span>${escS(x[key])}</span><b>${num(x.n)}</b></li>`).join('') : '<li class="none">لسه مفيش</li>';
  const srcs = p.sources || [];
  $('#stSources').innerHTML = srcs.length ? srcs.map(x => `<li><span>${escS(x.src)}</span><b>${num(x.visits)} زيارة · ${num(x.whatsapp)} واتساب</b></li>`).join('') : '<li class="none">لسه مفيش</li>';
  $('#stProducts').innerHTML = li(STATS.top_products || [], 'name');
  $('#stOrdered').innerHTML = li(STATS.top_ordered || [], 'name');
  $('#stNoHits').innerHTML = li(STATS.no_result_searches || [], 'q');
  $('#stSearches').innerHTML = li(STATS.top_searches || [], 'q');
}

/* ---------- customer orders ---------- */
const money = (n) => `${Number(n || 0).toLocaleString('ar-EG')} ج.م`;
const ST = { new: 'جديد', preparing: 'بيتجهز', delivered: 'اتوصّل', cancelled: 'اتلغى' };
let ORDERS = [], oFilter = 'open', oShown = 20, lastMaxId = null, oTimer = null;
const cairoDay = (d) => new Date(d).toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
function whenLabel(ts) {
  const d = new Date(ts), today = cairoDay(Date.now()), y = cairoDay(Date.now() - 864e5);
  const t = d.toLocaleTimeString('ar-EG', { timeZone: 'Africa/Cairo', hour: 'numeric', minute: '2-digit' });
  const day = cairoDay(d);
  if (day === today) return `النهارده ${t}`;
  if (day === y) return `امبارح ${t}`;
  return `${d.toLocaleDateString('ar-EG', { timeZone: 'Africa/Cairo', weekday: 'long', day: 'numeric', month: 'numeric' })} ${t}`;
}
const waNum = (ph) => { let d = String(ph).replace(/\D/g, ''); if (d.startsWith('00')) d = d.slice(2); if (d.startsWith('0')) d = '2' + d; return d; };
const PAYS = { cash: 'كاش عند الاستلام', instapay: 'تحويل إنستا باي', vodafone: 'تحويل فودافون كاش' };
const hasOff = (o) => Number(o.discount) > 0 || Number(o.promo_discount) > 0;
/* العميل بيتعرف برقم موبايله: 01xxxxxxxxx */
const phoneKey = (ph) => { let d = String(ph || '').replace(/\D/g, ''); if (d.startsWith('00')) d = d.slice(2); if (d.startsWith('20') && d.length === 12) d = '0' + d.slice(2); return d; };
function repeatBadge(o) {
  const k = phoneKey(o.phone);
  const all = (CUST_ORDERS.length ? CUST_ORDERS : ORDERS).filter(x => phoneKey(x.phone) === k && x.status !== 'cancelled');
  const before = all.filter(x => x.id < o.id).length;
  return before ? `<p class="orepeat">🔁 عميل رجع: ده طلبه رقم ${num(before + 1)} من الموقع</p>` : '<p class="ofirst">🆕 أول طلب للعميل ده</p>';
}

/* ---------- customers (built from the orders) ---------- */
let CUST_ORDERS = [], CUSTS = [], cuSort = 'last', cuShown = 30;
async function loadCustomers(quiet) {
  const { data, error } = await db.from('orders')
    .select('id,created_at,status,customer_name,phone,address,governorate,delivery,total')
    .order('id', { ascending: false }).limit(5000);
  if (error) { if (!quiet) toast(arErr(error)); return; }
  CUST_ORDERS = data;
  const map = new Map();
  for (const o of data) {
    const k = phoneKey(o.phone); if (!k) continue;
    let c = map.get(k);
    if (!c) { c = { key: k, phone: o.phone, name: o.customer_name, addr: o.delivery === 'pickup' ? '' : o.address, gov: o.governorate || '', first: o.created_at, last: o.created_at, count: 0, spent: 0, cancelled: 0 }; map.set(k, c); }
    if (o.status === 'cancelled') { c.cancelled++; continue; }
    c.count++; c.spent += Number(o.total) || 0;
    if (o.created_at < c.first) c.first = o.created_at;
    if (!c.addr && o.delivery !== 'pickup') { c.addr = o.address; c.gov = o.governorate || c.gov; }
  }
  CUSTS = [...map.values()];
  renderCustomers();
  if (ORDERS.length) renderOrders();
}
function renderCustomers() {
  const d30 = Date.now() - 30 * 864e5;
  const real = CUSTS.filter(c => c.count > 0);
  $('#cuAll').textContent = num(real.length);
  $('#cuBack').textContent = num(real.filter(c => c.count > 1).length);
  $('#cuNew30').textContent = num(real.filter(c => new Date(c.first).getTime() >= d30).length);
  const q = norm($('#cuSearch').value.trim()), qd = q.replace(/\D/g, '');
  let list = CUSTS.filter(c => !q || norm(c.name).includes(q) || (qd.length >= 3 && c.key.includes(qd)));
  if (cuSort === 'back') list = list.filter(c => c.count > 1);
  const by = { last: (a, b) => b.last.localeCompare(a.last), count: (a, b) => b.count - a.count || b.last.localeCompare(a.last), spent: (a, b) => b.spent - a.spent, back: (a, b) => b.count - a.count };
  list.sort(by[cuSort]);
  $('#cuList').innerHTML = list.slice(0, cuShown).map(c => `<article class="order cust">
    <div class="ohead"><strong>${escS(c.name)}</strong>${c.count > 1 ? `<span class="obadge s-delivered">🔁 رجع ${num(c.count)} مرات</span>` : `<span class="obadge s-new">${c.count ? 'طلب مرة' : 'طلبه اتلغى'}</span>`}</div>
    <p dir="ltr" class="ophone">${escS(c.phone)}</p>
    ${c.addr ? `<p>📍 ${c.gov ? escS(c.gov) + '، ' : ''}${escS(c.addr)}</p>` : '<p>🏪 بيستلم من المحل</p>'}
    <div class="cstats">
      <p><span>الطلبات</span><b>${num(c.count)}</b></p>
      <p><span>اشترى بـ</span><b>${money(c.spent)}</b></p>
      <p><span>أول طلب</span><b>${whenLabel(c.first)}</b></p>
      <p><span>آخر طلب</span><b>${whenLabel(c.last)}</b></p>
    </div>
    <div class="row oact">
      <a class="btn ghost small" href="tel:${escS(String(c.phone).replace(/[^\d+]/g, ''))}">📞 اتصل</a>
      <a class="btn ghost small" href="https://wa.me/${waNum(c.phone)}" target="_blank" rel="noopener">💬 واتساب</a>
      <button class="btn ghost small" type="button" data-cu-orders="${escS(c.key)}">🧾 طلباته</button>
    </div>
  </article>`).join('') || `<p class="none-box">${q ? 'مفيش عميل بالبحث ده.' : 'لسه مفيش عملاء طلبوا من الموقع.'}</p>`;
  $('#cuMore').hidden = list.length <= cuShown;
}
function showCustomerOrders(key) {
  $$('.tab').forEach(x => x.classList.toggle('active', x.dataset.tab === 'orders'));
  $$('.tabpane').forEach(p => { p.hidden = p.id !== 'tab-orders'; });
  oFilter = 'all'; $$('#oFilter .per').forEach(x => x.classList.toggle('active', x.dataset.s === 'all'));
  $('#oSearch').value = key; oShown = 20; renderOrders();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

/* ---------- promo codes ---------- */
let PROMOS = [];
async function loadPromos() {
  const { data, error } = await db.from('promo_codes').select('*').order('created_at', { ascending: false });
  if (error) { $('#pcList').innerHTML = '<p class="none-box">مقدرناش نجيب الأكواد.</p>'; return; }
  PROMOS = data; renderPromos();
}
function promoState(c) {
  const today = cairoDay(Date.now());
  if (!c.active) return ['off', 'موقوف'];
  if (c.expires_on && c.expires_on < today) return ['off', 'خلص وقته'];
  if (c.max_uses && c.uses >= c.max_uses) return ['off', 'خلص عدده'];
  return ['on', 'شغال'];
}
function renderPromos() {
  $('#pcList').innerHTML = PROMOS.map(c => {
    const [st, label] = promoState(c);
    return `<div class="pcitem ${st}">
      <div class="pchead"><b dir="ltr">${escS(c.code)}</b><span class="obadge ${st === 'on' ? 's-delivered' : 's-cancelled'}">${label}</span></div>
      <p>${c.kind === 'percent' ? `خصم ${num(c.value)}% من الطلب` : `خصم ${money(c.value)}`}${c.expires_on ? ` · لحد ${escS(c.expires_on)}` : ''}</p>
      <p class="muted">اتستخدم ${num(c.uses)} مرة${c.max_uses ? ` من ${num(c.max_uses)}` : ''}${c.note ? ` · ${escS(c.note)}` : ''}</p>
      <div class="row oact">
        <button class="btn ghost small" type="button" data-pc-toggle="${escS(c.code)}">${c.active ? '⏸️ وقّفه' : '▶️ شغّله'}</button>
        <button class="btn ghost small" type="button" data-pc-del="${escS(c.code)}">🗑️ امسحه</button>
      </div>
    </div>`;
  }).join('') || '<p class="none-box">لسه مفيش أكواد خصم.</p>';
}
async function onPromoAdd(e) {
  e.preventDefault();
  const code = $('#pcCode').value.trim().toUpperCase().replace(/\s+/g, '');
  if (!/^[A-Z0-9_-]{3,20}$/.test(code)) return toast('الكود لازم يكون من 3 لـ 20 حرف إنجليزي أو رقم');
  const kind = $('#pcKind').value, value = Number($('#pcValue').value);
  if (!(value > 0)) return toast('اكتب قيمة الخصم');
  if (kind === 'percent' && value > 100) return toast('النسبة متزيدش عن 100%');
  const max = $('#pcMax').value ? Number($('#pcMax').value) : null;
  const row = { code, kind, value, expires_on: $('#pcUntil').value || null, max_uses: max, note: $('#pcNote').value.trim() || null };
  const { error } = await db.from('promo_codes').insert(row);
  if (error) return toast(/duplicate|unique/i.test(error.message || '') ? 'الكود ده موجود قبل كده' : arErr(error));
  e.target.reset(); toast(`الكود ${code} اتضاف ✔`); loadPromos();
}
async function onPromoClick(e) {
  const t = e.target.closest('[data-pc-toggle],[data-pc-del]'); if (!t) return;
  if (t.dataset.pcToggle) {
    const c = PROMOS.find(x => x.code === t.dataset.pcToggle); if (!c) return;
    const { error } = await db.from('promo_codes').update({ active: !c.active }).eq('code', c.code);
    if (error) return toast(arErr(error));
    toast(c.active ? 'الكود اتوقف' : 'الكود اشتغل'); return loadPromos();
  }
  const code = t.dataset.pcDel;
  if (!(await askConfirm(`تمسح الكود ${code}؟`))) return;
  const { error } = await db.from('promo_codes').delete().eq('code', code);
  if (error) return toast(arErr(error));
  toast('الكود اتمسح'); loadPromos();
}
async function loadOrders(quiet) {
  const { data, error } = await db.from('orders')
    .select('id,created_at,status,status_at,items,pieces,subtotal,discount,total,unpriced,customer_name,phone,address,note,governorate,delivery,payment,promo_code,promo_discount')
    .order('id', { ascending: false }).limit(500);
  if (error) { if (!quiet) toast(arErr(error)); return; }
  const maxId = data.length ? data[0].id : 0;
  if (lastMaxId !== null && maxId > lastMaxId) toast('🛒 وصل طلب جديد من الموقع');
  lastMaxId = maxId;
  ORDERS = data; renderOrders();
}
function renderOrders() {
  const today = cairoDay(Date.now());
  const nNew = ORDERS.filter(o => o.status === 'new').length;
  const todays = ORDERS.filter(o => o.status !== 'cancelled' && cairoDay(o.created_at) === today);
  $('#oNew').textContent = num(nNew);
  $('#oPrep').textContent = num(ORDERS.filter(o => o.status === 'preparing').length);
  $('#oToday').textContent = num(todays.length);
  $('#oTodaySales').textContent = money(todays.reduce((a, o) => a + Number(o.total), 0));
  const badge = $('#ordBadge'); badge.hidden = !nNew; badge.textContent = num(nNew);
  const q = norm($('#oSearch').value.trim()).replace(/^#/, '');
  const qd = q.replace(/\D/g, '');
  const list = ORDERS.filter(o => oFilter === 'all' ? true : oFilter === 'open' ? (o.status === 'new' || o.status === 'preparing') : o.status === oFilter)
    .filter(o => !q || String(o.id) === q || norm(o.customer_name).includes(q) || (qd.length >= 3 && (String(o.phone).replace(/\D/g, '').includes(qd) || phoneKey(o.phone) === qd)));
  const empty = { open: 'مفيش طلبات مفتوحة دلوقتي.', new: 'مفيش طلبات جديدة.', preparing: 'مفيش طلبات بتتجهز.', delivered: 'لسه مفيش طلبات اتوصّلت.', cancelled: 'مفيش طلبات ملغية.', all: 'لسه مفيش طلبات من الموقع.' };
  $('#oList').innerHTML = list.slice(0, oShown).map(orderHtml).join('') || `<p class="none-box">${q ? 'مفيش طلب بالبحث ده.' : empty[oFilter]}</p>`;
  $('#oMore').hidden = list.length <= oShown;
}
function orderHtml(o) {
  const items = (o.items || []).map(i => `<li><span>${escS(i.name)} × ${num(i.qty)}${i.offer ? ' <em class="ooffer">عرض</em>' : ''}</span><b>${i.unit != null ? money(i.unit * i.qty) : 'من غير سعر'}</b></li>`).join('');
  const btns = Object.entries(ST).map(([k, v]) => `<button type="button" class="ost-btn s-${k}${o.status === k ? ' on' : ''}" data-oid="${o.id}" data-st="${k}">${v}</button>`).join('');
  return `<article class="order s-${o.status}">
    <div class="ohead"><strong>طلب #${num(o.id)}</strong><span class="obadge s-${o.status}">${ST[o.status]}</span></div>
    <p class="owhen">${whenLabel(o.created_at)}</p>
    <div class="ocust">
      <p><b>${escS(o.customer_name)}</b></p>
      <p dir="ltr" class="ophone">${escS(o.phone)}</p>
      ${repeatBadge(o)}
      <p>${o.delivery === 'pickup' ? '🏪 استلام من المحل' : `🚚 توصيل${o.governorate ? ' · ' + escS(o.governorate) : ''}`}</p>
      ${o.delivery === 'pickup' ? '' : `<p>📍 ${escS(o.address)}</p>`}
      <p>💵 الدفع: <b>${PAYS[o.payment] || PAYS.cash}</b></p>
      ${o.note ? `<p class="onote">📝 ${escS(o.note)}</p>` : ''}
      <div class="row oact">
        <a class="btn ghost small" href="tel:${escS(String(o.phone).replace(/[^\d+]/g, ''))}">📞 اتصل</a>
        <a class="btn ghost small" href="https://wa.me/${waNum(o.phone)}" target="_blank" rel="noopener">💬 واتساب</a>
      </div>
    </div>
    <ul class="oitems">${items}</ul>
    <div class="osum">
      ${hasOff(o) ? `<p><span>المجموع</span><b>${money(o.subtotal)}</b></p>` : ''}
      ${Number(o.discount) > 0 ? `<p class="ooff"><span>خصم الموقع (40% من المكسب)</span><b>− ${money(o.discount)}</b></p>` : ''}
      ${Number(o.promo_discount) > 0 ? `<p class="ooff"><span>كود الخصم ${escS(o.promo_code)}</span><b>− ${money(o.promo_discount)}</b></p>` : ''}
      <p class="otot"><span>${hasOff(o) ? 'الإجمالي بعد الخصم' : 'الإجمالي'}</span><b>${Number(o.subtotal) ? money(o.total) : 'هيتحدد'}</b></p>
      ${Number(o.subtotal) && !(Number(o.discount) > 0) ? '<p class="ohint">مفيش خصم موقع على الطلب ده: المنتجات ملهاش سعر شراء متسجل، أو مفيهاش مكسب.</p>' : ''}
      ${o.unpriced ? `<p class="ohint">${o.unpriced === 1 ? 'منتج واحد' : num(o.unpriced) + ' منتجات'} من غير سعر، مش محسوب في الإجمالي.</p>` : ''}
      <p class="ohint">${num(o.pieces)} قطعة${o.delivery === 'pickup' ? '' : ' · التوصيل مش محسوب'}</p>
    </div>
    <div class="ostatus">${btns}</div>
  </article>`;
}
async function onOrderStatus(e) {
  const b = e.target.closest('.ost-btn'); if (!b || b.classList.contains('on')) return;
  const id = Number(b.dataset.oid), st = b.dataset.st;
  b.disabled = true;
  const { error } = await db.rpc('set_order_status', { p_id: id, p_status: st });
  b.disabled = false;
  if (error) return toast(arErr(error));
  const o = ORDERS.find(x => x.id === id); if (o) { o.status = st; o.status_at = new Date().toISOString(); }
  renderOrders();
  toast(`طلب #${num(id)}: ${ST[st]} ✔`);
}
function startOrderTimer() {
  clearInterval(oTimer);
  oTimer = setInterval(() => { if (!document.hidden && !$('#panelView').hidden) { loadOrders(true); loadCustomers(true); } }, 60000);
}

/* ---------- AI chat key ---------- */
async function loadKeyStatus() {
  const { data, error } = await db.rpc('chat_key_status');
  if (error) { $('#kStatus').textContent = 'مقدرناش نعرف حالة الشات.'; return; }
  $('#kStatus').textContent = data && data.set
    ? '✅ الشات شغال. لو عايز تغيّر المفتاح الصق الجديد واحفظ.'
    : '⚠️ الشات لسه مش شغال. الصق المفتاح من جوجل واحفظ.';
}
async function onSaveKey(e) {
  e.preventDefault();
  const k = $('#kInput').value.trim();
  if (!k) return toast('الصق المفتاح الأول');
  const { error } = await db.rpc('set_chat_key', { k });
  $('#kInput').value = '';
  if (error) return toast(/bad key/.test(error.message || '') ? 'المفتاح ده شكله مش صح. انسخه تاني من جوجل.' : arErr(error));
  toast('المفتاح اتحفظ ✔');
  loadKeyStatus();
}

/* ---------- AI chat owner rules ---------- */
async function loadRules() {
  const { data, error } = await db.rpc('get_chat_rules');
  if (error) { $('#rStatus').textContent = 'مقدرناش نجيب التعليمات.'; return; }
  $('#rInput').value = (data && data.text) || '';
  rCount();
  $('#rStatus').textContent = data && data.updated_at
    ? 'آخر تعديل: ' + new Date(data.updated_at).toLocaleString('ar-EG')
    : 'لسه مفيش تعليمات.';
}
function rCount() { $('#rCount').textContent = ($('#rInput').value || '').length.toLocaleString('ar-EG'); }
async function onSaveRules(e) {
  e.preventDefault();
  const t = $('#rInput').value;
  const { error } = await db.rpc('set_chat_rules', { t });
  if (error) return toast(/too long/.test(error.message || '') ? 'التعليمات طويلة أوي، قصّرها شوية.' : arErr(error));
  toast('التعليمات اتحفظت ✔');
  loadRules();
}

/* ---------- start ---------- */
document.addEventListener('DOMContentLoaded', () => {
  setMode(false);
  $('#loginForm').addEventListener('submit', onLogin);
  $('#toggleMode')?.addEventListener('click', () => setMode(!signupMode));
  $('#logoutBtn').addEventListener('click', async () => { await db.auth.signOut(); show('loginView'); });
  $$('.tab').forEach(t => t.addEventListener('click', () => {
    $$('.tab').forEach(x => x.classList.toggle('active', x === t));
    $$('.tabpane').forEach(p => { p.hidden = p.id !== 'tab-' + t.dataset.tab; });
    if (t.dataset.tab === 'stats') loadStats();
    if (t.dataset.tab === 'orders') loadOrders(true);
    if (t.dataset.tab === 'customers') loadCustomers(true);
    if (t.dataset.tab === 'promos') loadPromos();
  }));
  $('#oRefresh').addEventListener('click', () => loadOrders());
  $('#oFilter').addEventListener('click', (e) => {
    const b = e.target.closest('.per'); if (!b) return;
    oFilter = b.dataset.s; oShown = 20;
    $$('#oFilter .per').forEach(x => x.classList.toggle('active', x === b));
    renderOrders();
  });
  $('#oSearch').addEventListener('input', () => { oShown = 20; renderOrders(); });
  $('#oMore').addEventListener('click', () => { oShown += 20; renderOrders(); });
  $('#oList').addEventListener('click', onOrderStatus);
  $('#cuRefresh').addEventListener('click', () => loadCustomers());
  $('#cuSort').addEventListener('click', (e) => {
    const b = e.target.closest('.per'); if (!b) return;
    cuSort = b.dataset.s; cuShown = 30;
    $$('#cuSort .per').forEach(x => x.classList.toggle('active', x === b));
    renderCustomers();
  });
  $('#cuSearch').addEventListener('input', () => { cuShown = 30; renderCustomers(); });
  $('#cuMore').addEventListener('click', () => { cuShown += 30; renderCustomers(); });
  $('#cuList').addEventListener('click', (e) => { const b = e.target.closest('[data-cu-orders]'); if (b) showCustomerOrders(b.dataset.cuOrders); });
  $('#pcForm').addEventListener('submit', onPromoAdd);
  $('#pcList').addEventListener('click', onPromoClick);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && !$('#panelView').hidden) loadOrders(true); });
  $('#pSearch').addEventListener('input', () => { shown = PAGE; renderProducts(); });
  $('#pCat').addEventListener('change', () => { shown = PAGE; renderProducts(); });
  $('#pMore').addEventListener('click', () => { shown += PAGE; renderProducts(); });
  $('#pList').addEventListener('click', (e) => {
    const b = e.target.closest('.pitem'); if (!b) return;
    openEditor(PRODUCTS.find(p => p.id === Number(b.dataset.id)));
  });
  $('#addProduct').addEventListener('click', () => openEditor(null));
  $('#closeEditor').addEventListener('click', () => { $('#editor').hidden = true; });
  $('#pFile').addEventListener('change', onPickPhoto);
  $('#pExtraFile').addEventListener('change', onPickExtras);
  $('#pExtraList').addEventListener('click', (e) => { const b = e.target.closest('[data-xdel]'); if (!b) return; extras.splice(Number(b.dataset.xdel), 1); renderExtras(); });
  ['#pCost', '#pPrice', '#pOffer'].forEach(sel => $(sel).addEventListener('input', costHint));
  $('#pOffer').addEventListener('input', () => { if ($('#pOffer').value.trim() && !$('#pOfferUntil').value) $('#pOfferUntil').value = nextFriday(); });
  $('#pRemovePhoto').addEventListener('click', () => { newPhoto = null; removePhoto = true; setPhotoPreview(''); });
  $('#pForm').addEventListener('submit', onSaveProduct);
  $('#pDelete').addEventListener('click', onDeleteProduct);
  $('#cList').addEventListener('click', onCatClick);
  $('#cAdd').addEventListener('submit', onCatAdd);
  $('#sForm').addEventListener('submit', onSaveSettings);
  $('#kForm').addEventListener('submit', onSaveKey);
  $('#rForm').addEventListener('submit', onSaveRules);
  $('#rInput').addEventListener('input', rCount);
  $('#stRefresh').addEventListener('click', loadStats);
  $('#stPeriods').addEventListener('click', (e) => {
    const b = e.target.closest('.per'); if (!b) return;
    statPeriod = b.dataset.p;
    $$('#stPeriods .per').forEach(x => x.classList.toggle('active', x === b));
    renderStats();
  });
  db.auth.onAuthStateChange((ev) => { if (ev === 'SIGNED_OUT') show('loginView'); });
  checkSession();
});
}
