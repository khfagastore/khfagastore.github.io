/* إعدادات الاتصال بقاعدة بيانات المحل (Supabase).
   المفتاح ده "publishable" ومعمول عشان يتحط في الموقع، ومش بيدّي أي صلاحية تعديل:
   التعديل متاح بس للأدمن بعد تسجيل الدخول. */
window.KH_CONFIG = {
  url: 'https://ciaiglfzsibhxkqgmsxc.supabase.co',
  key: 'sb_publishable_Q8xSMXwIuAW4BhiqWm6HZQ_OcTDxfCx',
  bucket: 'product-images'
};
window.khDb = window.supabase.createClient(window.KH_CONFIG.url, window.KH_CONFIG.key);
/* الصورة إما في مخزن Supabase، أو جوه الموقع نفسه في فولدر images/products */
window.khImg = (path, w) => {
  if (!path) return '';
  if (/^https:\/\//.test(path)) {
    /* صور المنتجات اللي من النت بتعدي على Photon (سيرفر صور مجاني من WordPress) عشان تبقى خفيفة وتفتح على أي موبايل */
    if (/^https:\/\/(i[0-3]\.wp\.com|wsrv\.nl|ciaiglfzsibhxkqgmsxc\.supabase\.co)\//.test(path)) return path;
    let rest = path.slice(8);
    try { rest = encodeURI(decodeURI(rest)); } catch (e) { rest = encodeURI(rest); }
    return `https://i0.wp.com/${rest}?ssl=1&w=${w || 800}`;
  }
  return path.startsWith('images/') ? path : `${window.KH_CONFIG.url}/storage/v1/object/public/${window.KH_CONFIG.bucket}/${encodeURI(path)}`;
};
