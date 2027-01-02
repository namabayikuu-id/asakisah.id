const API_ORIGIN = location.protocol === 'file:' || /^(localhost|127\.0\.0\.1)$/i.test(location.hostname) ? `${location.protocol === 'file:' ? 'http:' : location.protocol}//${location.hostname || 'localhost'}:4000` : location.origin;
const API_URL = `${API_ORIGIN}/api`;

const state = {
  token: localStorage.getItem('admin_dashboard_token'),
  profile: null,
  sellerWorkspace: null,
  affiliateProfile: null,
  affiliateData: null,
  masterAffiliatesData: null,
  dashboard: null,
  users: [],
  roles: [],
  permissions: [],
  sellers: [],
  templates: [],
  sellerCatalog: [],
  sellerStorefront: null,
  clientTemplates: [],
  clients: [],
  workspaceTasks: [],
  workspaceCompleted: [],
  activeGuestContext: null,
  invoices: [],
  invoiceDesign: null,
  workspaceUploads: [],
  clientPortal: null,
  portalTemplates: [],
  sellerTopups: [],
  storefrontOrders: [],
  checkoutTransactions: [],
  sellerLeads: [],
  sellerLeadsSummary: {},
  masterPlatformReviews: [],
  sellerClientReviews: [],
  clientReviewState: { sellers: [], reviews: [] }
};

let sellerAccessTimer = null;
let workspaceUploadType = null;
let sellerRevenuePeriod = 'day';
let sellerRevenueHistory = [];

const isMitraWo = () => state.sellerWorkspace?.partner_type === 'mitra_wo';
const partnerTypeLabel = (type) => (type === 'mitra_wo' ? 'Mitra Wedding Organizer' : type === 'affiliator' ? 'Affiliator' : 'Reseller');
const planLabel = (code) => ({
  wo_yearly: 'Mitra WO Tahunan',
  yearly: 'Reseller Tahunan',
  monthly: 'Reseller Bulanan'
}[code] || code || 'Langganan');

const $ = (selector) => document.querySelector(selector);
const can = (permission) => state.profile?.permissions?.includes(permission);
const escapeHtml = (value) => String(value ?? '').replace(/[&<>'"]/g, (char) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;'
})[char]);
const money = (value, currency = 'IDR') => new Intl.NumberFormat('id-ID', {
  style: 'currency', currency, maximumFractionDigits: 0
}).format(Number(value || 0));

const dateText = (value, withTime = false) => {
  try {
    if (!value) return 'Belum ada';
    const raw = String(value);
    const date = new Date(withTime || raw.includes('T') ? raw : `${raw}T00:00:00`);
    if (Number.isNaN(date.valueOf())) return 'Tanggal tidak valid';
    return new Intl.DateTimeFormat('id-ID', withTime ? { dateStyle: 'medium', timeStyle: 'short' } : { dateStyle: 'medium' }).format(date);
  } catch {
    return 'Tanggal tidak valid';
  }
};

const dateInputValue = (value) => {
  if (!value) return '';
  const match = String(value).match(/^\d{4}-\d{2}-\d{2}/);
  return match ? match[0] : '';
};

const localToday = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

const statusText = (value) => ({
  active: 'Aktif',
  suspended: 'Dinonaktifkan',
  expired: 'Kedaluwarsa',
  on_hold: 'Ditunda',
  completed: 'Selesai',
  draft: 'Draft',
  sent: 'Terkirim',
  paid: 'Lunas',
  overdue: 'Terlambat',
  hadir: 'Hadir',
  tidak_hadir: 'Tidak Hadir',
  ragu: 'Masih Ragu'
}[value] || value);

async function copyText(message, feedbackEl = null, successText = 'Berhasil disalin!') {
  try {
    await navigator.clipboard.writeText(message);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = message;
    document.body.append(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
  }
  if (feedbackEl) {
    feedbackEl.textContent = successText;
    setTimeout(() => { if (feedbackEl) feedbackEl.textContent = ''; }, 2400);
  } else {
    alert(successText);
  }
}

function buildPublicInvitationUrl(_templateSlug, publicSlug, guestName = '') {
  const base = new URL(`/u/${encodeURIComponent(publicSlug)}`, API_ORIGIN);
  if (guestName) base.searchParams.set('to', guestName);
  return base.toString();
}

function hydrateDashboardLazyImg(img) {
  if (!img || !img.dataset.lazySrc) return;
  const src = img.dataset.lazySrc;
  delete img.dataset.lazySrc;
  const finish = () => {
    img.classList.remove('is-lazy-pending');
    img.classList.add('is-loaded');
  };
  img.addEventListener('load', finish, { once: true });
  img.addEventListener('error', finish, { once: true });
  img.src = src;
  if (img.complete) finish();
}

const dashboardImgObserver = (typeof IntersectionObserver !== 'undefined')
  ? new IntersectionObserver((entries, obs) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      hydrateDashboardLazyImg(entry.target);
      obs.unobserve(entry.target);
    }
  }, { rootMargin: '220px 0px', threshold: 0.01 })
  : null;

function observeDashboardLazyImages(rootEl) {
  const imgs = (rootEl || document).querySelectorAll('img[data-lazy-src]');
  imgs.forEach((img) => {
    if (dashboardImgObserver) dashboardImgObserver.observe(img);
    else hydrateDashboardLazyImg(img);
  });
}

function templatePreviewHtml(t, titleText, subtitleHtml, extraStyle = '') {
  const hasThumb = Boolean(t.thumbnail_url);
  return `
    <div class="template-preview ${hasThumb ? 'has-thumb' : ''}" style="${extraStyle}--template-primary:${escapeHtml(t.primary_color)};--template-accent:${escapeHtml(t.accent_color)};">
      ${hasThumb ? `<img class="template-thumb-img is-lazy-pending" data-lazy-src="${escapeHtml(t.thumbnail_url)}" alt="${escapeHtml(titleText)}" loading="lazy" decoding="async" fetchpriority="low" /><span class="template-thumb-scrim" aria-hidden="true"></span>` : ''}
      <p>${escapeHtml(t.category)}</p>
      <h3>${escapeHtml(titleText)}</h3>
      <small>${subtitleHtml}</small>
    </div>
  `;
}

function parseBulkGuestsText(rawText) {
  const knownSalutations = new Set(['bapak', 'ibu', 'bpk', 'bpk.', 'bapak/ibu/saudara/i', 'saudara/i', 'saudara', 'kak', 'mas', 'mbak', 'dr.', 'prof.', 'keluarga', 'kel.']);
  const lines = String(rawText || '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const results = [];

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const delim = line.includes('\t') ? '\t' : (line.includes(';') ? ';' : ',');
    const cols = line.split(delim).map((c) => c.trim().replace(/^["']|["']$/g, '').trim());
    if (i === 0 && /^(sapaan|salutation|nama|name|guest)/i.test(cols[0])) continue;

    let salutation = 'Bapak/Ibu/Saudara/i';
    let guestName = '';
    let phone = '';
    let guestGroup = 'Umum';
    let maxPax = 2;
    let notes = '';

    if (cols.length >= 2 && knownSalutations.has(cols[0].toLowerCase())) {
      salutation = cols[0];
      guestName = cols[1] || '';
      phone = cols[2] || '';
      guestGroup = cols[3] || 'Umum';
      maxPax = Number(cols[4]) || 2;
      notes = cols[5] || '';
    } else {
      guestName = cols[0] || '';
      const rest = cols.slice(1);
      for (const part of rest) {
        if (!part) continue;
        if (!phone && /^(\+?62|0)\d[\d\s-]{6,}$/.test(part)) {
          phone = part;
        } else if (/^\d{1,2}$/.test(part) && Number(part) >= 1 && Number(part) <= 20) {
          maxPax = Number(part);
        } else if (guestGroup === 'Umum') {
          guestGroup = part;
        } else {
          notes = notes ? `${notes} ${part}` : part;
        }
      }
    }

    if (guestName) {
      results.push({
        salutation,
        guestName: guestName.slice(0, 160),
        phone,
        guestGroup: guestGroup.slice(0, 80) || 'Umum',
        maxPax: Math.max(1, Math.min(20, Math.round(maxPax) || 2)),
        notes: notes.slice(0, 200)
      });
    }
  }
  return results;
}

function downloadCsvFile(filename, headers, rows) {
  const escCsv = (val) => {
    const s = String(val ?? '');
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = [headers.map(escCsv).join(','), ...rows.map((r) => r.map(escCsv).join(','))].join('\r\n');
  const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const storefrontDomainCache = new Map();

function isLocalFrontendHost() {
  return location.protocol === 'file:' || /^(localhost|127\.0\.0\.1)$/i.test(location.hostname);
}

function getPlatformRootHost() {
  const host = location.hostname.toLowerCase().replace(/^www\./, '');
  if (!host || isLocalFrontendHost() || /^\d+\.\d+\.\d+\.\d+$/.test(host)) return host || 'localhost';
  if (host === 'asakisah.id' || host.endsWith('.asakisah.id')) return 'asakisah.id';
  return 'asakisah.id';
}

function getCanonicalSellerHost(identifier) {
  const clean = String(identifier || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .split('/')[0]
    .split(':')[0]
    .replace(/^www\./, '');
  if (!clean) return '';
  if (clean.includes('.')) return clean;
  return `${clean}.${getPlatformRootHost()}`;
}

function buildQueryStorefrontUrl(identifier) {
  if (isLocalFrontendHost()) {
    const base = new URL('storefront.html', location.href);
    base.searchParams.set('seller', identifier);
    return base.toString();
  }
  const rootHost = getPlatformRootHost();
  return `https://${rootHost}/storefront.html?seller=${encodeURIComponent(identifier)}`;
}

function buildStorefrontUrl(identifier) {
  if (!identifier) return '#';
  if (isLocalFrontendHost()) return buildQueryStorefrontUrl(identifier);
  const key = String(identifier).trim().toLowerCase();
  const cached = storefrontDomainCache.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.info.recommended_url;
  }
  const currentHost = location.hostname.toLowerCase().replace(/^www\./, '');
  const targetHost = getCanonicalSellerHost(identifier);
  if (targetHost && currentHost === targetHost) {
    return `${location.protocol}//${location.hostname}`;
  }
  return buildQueryStorefrontUrl(identifier);
}

async function resolveStorefrontLink(identifier, { forceRefresh = false } = {}) {
  const cleanId = String(identifier || '').trim();
  const key = cleanId.toLowerCase();
  const queryUrl = buildQueryStorefrontUrl(cleanId);
  const targetHost = getCanonicalSellerHost(cleanId);
  const subdomainUrl = targetHost ? `https://${targetHost}` : '';

  if (!cleanId || isLocalFrontendHost()) {
    return {
      subdomain_ready: false,
      dns_resolved: false,
      reason: 'local_dev',
      target_host: targetHost,
      subdomain_url: subdomainUrl,
      query_url: queryUrl,
      recommended_url: queryUrl
    };
  }

  const currentHost = location.hostname.toLowerCase().replace(/^www\./, '');
  if (targetHost && currentHost === targetHost) {
    const info = {
      subdomain_ready: true,
      dns_resolved: true,
      reason: 'current_host',
      target_host: targetHost,
      subdomain_url: `${location.protocol}//${location.hostname}`,
      query_url: queryUrl,
      recommended_url: `${location.protocol}//${location.hostname}`
    };
    storefrontDomainCache.set(key, { info, expiresAt: Date.now() + 60_000 });
    return info;
  }

  const cached = storefrontDomainCache.get(key);
  if (!forceRefresh && cached && cached.expiresAt > Date.now()) {
    return cached.info;
  }

  let info = {
    subdomain_ready: false,
    dns_resolved: false,
    reason: 'check_failed',
    target_host: targetHost,
    subdomain_url: subdomainUrl,
    query_url: queryUrl,
    recommended_url: queryUrl
  };

  try {
    const qs = new URLSearchParams({ seller: cleanId });
    if (forceRefresh) qs.set('refresh', '1');
    const res = await fetch(`${API_URL}/public/storefront/domain-status?${qs.toString()}`);
    if (res.ok) {
      const data = await res.json();
      info = { ...info, ...data };
      // Fallback browser-side check if DNS exists but server container cannot hairpin to its own public IP
      if (!info.subdomain_ready && info.dns_resolved && info.reason === 'https_unreachable' && info.subdomain_url && info.target_host) {
        try {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 3000);
          const probe = await fetch(
            `${info.subdomain_url}/api/public/storefront/resolve?host=${encodeURIComponent(info.target_host)}`,
            { signal: controller.signal }
          );
          clearTimeout(timer);
          if (probe.ok) {
            const probeData = await probe.json().catch(() => null);
            if (probeData?.seller?.seller_id && (!info.seller_id || probeData.seller.seller_id === info.seller_id)) {
              info.subdomain_ready = true;
              info.reason = 'ok_browser';
              info.recommended_url = info.subdomain_url;
            }
          }
        } catch { /* keep query fallback */ }
      }
    }
  } catch { /* keep query fallback */ }

  const ttlMs = info.subdomain_ready ? 60_000 : 15_000;
  storefrontDomainCache.set(key, { info, expiresAt: Date.now() + ttlMs });
  return info;
}

async function api(path, options = {}) {
  const response = await fetch(`${API_URL}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(state.token ? { Authorization: `Bearer ${state.token}` } : {}),
      ...(options.headers || {})
    }
  });
  const data = response.status === 204 ? null : await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data?.message || 'Terjadi kesalahan.');
    error.status = response.status;
    error.seller = data?.seller;
    throw error;
  }
  return data;
}

// =============================================================================
// NAVIGATION & ACCESS CONTROL
// =============================================================================
function sellerLocked() { return Boolean(state.sellerWorkspace?.is_locked); }

function showSellerLock() {
  ensureSellerLockUI();
  const seller = state.sellerWorkspace || {};
  const woMode = seller.partner_type === 'mitra_wo';
  $('#seller-nav').classList.add('hidden');
  $('#system-status').classList.add('locked-status');
  $('#system-status').innerHTML = '<i></i> Akses dinonaktifkan';
  $('#seller-lock-expiry').textContent = seller.expiry_date
    ? `Masa aktif berakhir ${dateText(seller.expiry_date)}.`
    : 'Masa aktif partner tidak tersedia.';
  $('#seller-lock-message').textContent = seller.effective_status === 'suspended'
    ? 'Akun sedang dinonaktifkan oleh administrator. Hubungi administrator untuk mengaktifkan kembali akses.'
    : 'Selesaikan pembayaran perpanjangan layanan via QRIS. Setelah terverifikasi lunas, seluruh fitur otomatis aktif kembali.';
  const actionsWrap = $('#seller-lock-actions');
  if (actionsWrap) {
    actionsWrap.innerHTML = woMode
      ? '<button type="button" class="accent-button" data-pay-seller-sub="wo_yearly">Perpanjang Mitra WO Tahunan (Rp1.000.000 · QRIS) →</button>'
      : '<button type="button" class="accent-button" data-pay-seller-sub="monthly">Perpanjang Bulanan (Rp150.000 · QRIS) →</button><button type="button" class="secondary-button" data-pay-seller-sub="yearly">Perpanjang Tahunan (Rp1.200.000 · QRIS) →</button>';
  }
  showView('seller-locked');
  if (!sellerAccessTimer) {
    sellerAccessTimer = setInterval(async () => {
      try {
        const session = await api('/auth/me');
        state.sellerWorkspace = session.sellerWorkspace;
        if (!sellerLocked()) {
          clearInterval(sellerAccessTimer);
          sellerAccessTimer = null;
          await setDashboard('seller');
        }
      } catch { /* normal auth handles expiry */ }
    }, 15000);
  }
}

function showError(error) {
  console.error(error);
  if (error.status === 423 && error.seller) {
    state.sellerWorkspace = error.seller;
    showSellerLock();
    return;
  }
  alert(error.message);
}

function dashboardAccess(name) {
  if (name === 'master') return can('users.view') || can('roles.view');
  if (name === 'seller') return can('clients.view');
  if (name === 'affiliate') return can('affiliate.portal.view');
  return can('client.portal.view');
}

const EVENT_TYPE_OPTIONS = [
  { value: 'pernikahan', label: 'Undangan Pernikahan', shortLabel: 'Pernikahan' },
  { value: 'aqiqah', label: 'Undangan Aqiqah', shortLabel: 'Aqiqah' },
  { value: 'ulang_tahun', label: 'Undangan Ulang Tahun', shortLabel: 'Ulang Tahun' }
];
const STYLE_CATEGORY_OPTIONS = ['Adat', 'Classic', 'Luxury', 'Game 2D', 'Game 3D', 'Religion'];

function eventTypeLabel(value) {
  return EVENT_TYPE_OPTIONS.find((item) => item.value === value)?.label || 'Undangan Pernikahan';
}

function syncPartnerTierVisibility() {
  const wo = isMitraWo();
  const lpNav = $('#seller-nav a[data-view="landingpages"]');
  if (lpNav) {
    lpNav.classList.toggle('hidden', !can('clients.view'));
    lpNav.textContent = wo ? 'Katalog & Kategori' : 'Katalog & Etalase';
  }
  $('#seller-storefront-profile-panel')?.classList.toggle('hidden', wo);
  $('#seller-storefront-actions')?.classList.toggle('hidden', wo);
  $('#seller-client-reviews-panel')?.classList.toggle('hidden', wo);
  $('#seller-checkout-tx-panel')?.classList.toggle('hidden', wo);
  $('#seller-storefront-orders-panel')?.classList.toggle('hidden', wo);
  if ($('#seller-catalog-heading-eyebrow')) {
    $('#seller-catalog-heading-eyebrow').textContent = wo
      ? 'Seller dashboard · Mitra WO'
      : 'Seller dashboard · Reseller Storefront';
  }
  if ($('#seller-catalog-heading-title')) {
    $('#seller-catalog-heading-title').textContent = wo
      ? 'Katalog & Pengaturan Kategori Undangan'
      : 'Katalog, Kategori & Etalase Seller';
  }
}

function showView(view) {
  document.querySelectorAll('.view-section').forEach((section) => section.classList.add('hidden'));
  const target = $(`#${view}-view`);
  if (!target) return;
  target.classList.remove('hidden');
  document.querySelectorAll('nav:not(.hidden) [data-view]').forEach((link) => {
    link.classList.toggle('active', link.dataset.view === view);
  });
  if (view === 'users' || view === 'roles' || view === 'sellers' || view === 'templates' || view === 'master-leads' || view === 'master-assets' || view === 'master-affiliates') loadMasterData().catch(showError);
  if (view === 'clients' || view === 'seller-overview') loadSellerData().catch(showError);
  if (view === 'landingpages') loadSellerCatalog().catch(showError);
  if (view === 'seller-subscription') loadSellerSubscription().catch(showError);
  if (view === 'invoice-design') loadInvoiceDesign().catch(showError);
  if (view === 'workspace') loadClientWorkspace().catch(showError);
  if (view === 'client-overview' || view === 'client-orders') loadClientPortal().catch(showError);
  if (view === 'client-templates') loadClientPortalTemplates().catch(showError);
  if (view === 'affiliate-overview' || view === 'affiliate-commissions' || view === 'affiliate-payouts') loadAffiliatePortal().catch(showError);
}

async function setDashboard(name) {
  if (!dashboardAccess(name)) return;
  state.dashboard = name;
  $('#master-nav').classList.toggle('hidden', name !== 'master');
  $('#seller-nav').classList.toggle('hidden', name !== 'seller');
  $('#client-nav').classList.toggle('hidden', name !== 'client');
  $('#affiliate-nav')?.classList.toggle('hidden', name !== 'affiliate');

  const wo = isMitraWo();
  $('#dashboard-label').textContent = name === 'master'
    ? 'Asakisah Master'
    : name === 'affiliate'
      ? 'Asakisah Affiliator'
      : name === 'seller'
        ? (wo ? 'Asakisah Mitra WO' : 'Asakisah Reseller')
        : 'Asakisah Client';
  $('#dashboard-eyebrow').textContent = name === 'master'
    ? 'Master dashboard'
    : name === 'affiliate'
      ? 'Affiliate dashboard · Komisi 30%'
      : name === 'seller'
        ? (wo ? 'Mitra Wedding Organizer · Tanpa Landing Page' : 'Reseller dashboard · + Landing Page')
        : 'Client dashboard';

  if (name === 'master') {
    if (sellerAccessTimer) { clearInterval(sellerAccessTimer); sellerAccessTimer = null; }
    $('#system-status').classList.remove('locked-status');
    $('#system-status').innerHTML = '<i></i> Sistem aktif';
    await loadMasterData();
    showView('master-overview');
  } else if (name === 'affiliate') {
    if (sellerAccessTimer) { clearInterval(sellerAccessTimer); sellerAccessTimer = null; }
    $('#system-status').classList.remove('locked-status');
    $('#system-status').innerHTML = '<i></i> Affiliator aktif';
    await loadAffiliatePortal();
    showView('affiliate-overview');
  } else if (name === 'client') {
    if (sellerAccessTimer) { clearInterval(sellerAccessTimer); sellerAccessTimer = null; }
    $('#system-status').classList.remove('locked-status');
    $('#system-status').innerHTML = '<i></i> Portal aktif';
    await loadClientPortal();
    showView('client-overview');
  } else if (sellerLocked()) {
    showSellerLock();
  } else {
    $('#system-status').classList.remove('locked-status');
    $('#system-status').innerHTML = wo ? '<i></i> Mitra WO aktif' : '<i></i> Reseller aktif';
    syncPartnerTierVisibility();
    await loadSellerData();
    showView('seller-overview');
  }
}

// =============================================================================
// MASTER DASHBOARD: FINANCE, USERS, ROLES, SELLERS, TEMPLATES
// =============================================================================
function ensureFinanceUI() {
  const overview = $('#master-overview-view');
  if (overview.dataset.ready) return;
  overview.dataset.ready = 'true';
  overview.innerHTML = `
    <div class="stats finance-stats">
      <article><p>Proyeksi pendapatan tahunan</p><strong id="finance-annual">—</strong><span>Akumulasi tagihan aktif seller</span></article>
      <article><p>Jatuh tempo 30 hari</p><strong id="finance-due">—</strong><span id="finance-due-caption">Menunggu data seller</span></article>
      <article><p>Seller &amp; Undangan</p><strong id="finance-sellers">—</strong><span id="finance-platform-caption">Template &amp; undangan terpublikasi</span></article>
    </div>
    <div class="panels finance-panels">
      <article class="panel finance-chart-panel">
        <div class="panel-title"><div><h2>Proyeksi pendapatan 6 bulan</h2><span>Tagihan bulanan dan tahunan berdasarkan expiry seller</span></div><span>Dalam IDR</span></div>
        <div id="finance-chart" class="finance-chart-bars"></div>
        <div class="finance-legend"><span><i class="monthly-key"></i>Bulanan</span><span><i class="yearly-key"></i>Tahunan</span></div>
      </article>
      <article class="panel">
        <div class="panel-title"><div><h2>Tagihan mendatang</h2><span>Seller dengan expiry terdekat</span></div><span>30 hari</span></div>
        <ul id="finance-upcoming" class="activity-list"></ul>
      </article>
    </div>
    <article id="master-admin-portal-security" class="panel hidden" style="min-height:0;margin-top:1.25rem">
      <div class="panel-title">
        <div>
          <h2>Keamanan Akses Login Administrator</h2>
          <span>Rute publik <code>/admin</code> nonaktif (404) &amp; UI login admin tersembunyi dari halaman login umum.</span>
        </div>
        <span id="admin-sec-badge" class="pill-badge">Tersembunyi</span>
      </div>
      <div id="admin-sec-body" style="display:grid;gap:.85rem;margin-top:.85rem"></div>
      <p id="admin-sec-status" class="muted" style="margin:.65rem 0 0;font-size:.82rem"></p>
    </article>
    <article id="master-r2-storage-panel" class="panel hidden" style="min-height:0;margin-top:1.25rem">
      <div class="panel-title">
        <div>
          <h2>Cloudflare R2 Storage (Egress Gratis) &amp; Katalog Musik MP3</h2>
          <span>Simpan musik MP3 global &amp; upload klien di Cloudflare R2 (0 Rupiah bandwidth keluar) tanpa membebani VPS. Klien juga bisa memakai link YouTube/SoundCloud (0 KB).</span>
        </div>
        <span id="master-r2-badge" class="pill-badge">Belum Aktif</span>
      </div>
      <div id="master-r2-body" style="display:grid;gap:1rem;margin-top:.85rem"></div>
    </article>
  `;
}

let masterPortalSecurityState = null;

function buildAdminPortalBookmarkUrl(portalKey) {
  const base = `${location.origin}${location.pathname.replace(/[^/]*$/, '')}index.html`;
  return portalKey ? `${base}#portal=${encodeURIComponent(portalKey)}` : `${base}#portal`;
}

function renderMasterPortalSecurity(sec) {
  ensureFinanceUI();
  masterPortalSecurityState = sec;
  const panel = $('#master-admin-portal-security');
  const body = $('#admin-sec-body');
  const badge = $('#admin-sec-badge');
  if (!panel || !body) return;
  panel.classList.remove('hidden');

  const keySource = sec?.key_source || 'none';
  const hasCustomKey = Boolean(sec?.has_custom_key);
  const portalUrl = keySource === 'env'
    ? '(Dikonfigurasi lewat variabel environment server ADMIN_PORTAL_KEY)'
    : buildAdminPortalBookmarkUrl(sec?.portal_key || '');

  if (badge) {
    badge.textContent = hasCustomKey ? 'Kunci Rahasia Aktif' : 'Mode Tersembunyi (#portal)';
    badge.style.background = hasCustomKey ? '#ecfdf3' : '#fef6e4';
    badge.style.color = hasCustomKey ? '#14734c' : '#8c5a12';
  }

  const emailsText = Array.isArray(sec?.allowed_google_emails) && sec.allowed_google_emails.length
    ? sec.allowed_google_emails.join(', ')
    : 'samuelandi1403@gmail.com';

  body.innerHTML = `
    <div style="display:grid;gap:.45rem;padding:.85rem 1rem;border:1px solid var(--line);border-radius:12px;background:#faf7f1">
      <div style="font-size:.78rem;font-weight:700;color:var(--slate);text-transform:uppercase;letter-spacing:.05em">Link Rahasia Login Administrator (Simpan di Bookmark Pribadi)</div>
      <div style="display:flex;flex-wrap:wrap;gap:.5rem;align-items:center">
        <code id="admin-sec-url-code" style="flex:1;min-width:220px;padding:.55rem .75rem;border-radius:8px;background:#fff;border:1px solid #e3dacb;font-size:.8rem;word-break:break-all">${escapeHtml(portalUrl)}</code>
        ${keySource !== 'env' ? '<button type="button" id="btn-copy-admin-portal-url" class="table-action primary-action">Salin Link Rahasia</button>' : ''}
      </div>
      <small class="muted" style="margin:0;line-height:1.45">
        ${hasCustomKey
          ? 'Hanya link dengan kunci rahasia ini yang bisa membuka login Administrator. Tanpa kunci ini, <code>/admin</code> dan endpoint Google Login mengembalikan 404.'
          : 'Saat ini akses admin tersembunyi via <code>#portal</code>. Klik <strong>Aktifkan Kunci Rahasia</strong> di bawah agar link memakai kunci acak 32 karakter (tanpa perlu kontak orang VPS).'}
      </small>
      <div style="display:flex;flex-wrap:wrap;gap:.5rem;margin-top:.25rem">
        ${keySource !== 'env' ? `<button type="button" id="btn-rotate-admin-portal-key" class="table-action accent-action">${hasCustomKey ? 'Ganti / Putar Kunci Rahasia Baru' : 'Aktifkan Kunci Rahasia Portal Admin'}</button>` : ''}
        ${keySource === 'database' ? '<button type="button" id="btn-clear-admin-portal-key" class="table-action danger-action">Hapus Kunci Kustom</button>' : ''}
      </div>
    </div>
    <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:.75rem;padding:.85rem 1rem;border:1px solid var(--line);border-radius:12px;background:#fff">
      <div style="min-width:220px;flex:1">
        <strong style="display:block;font-size:.9rem">Wajibkan Login Google Saja untuk Master Admin</strong>
        <small class="muted" style="margin:.2rem 0 0;display:block">Email Google resmi: <code>${escapeHtml(emailsText)}</code>. Jika aktif, login password untuk Master Admin dinonaktifkan sepenuhnya.</small>
      </div>
      <label class="switch-label" style="margin:0;white-space:nowrap">
        <input type="checkbox" id="toggle-admin-google-only" ${sec?.google_only ? 'checked' : ''} ${sec?.google_only_env_forced || !sec?.google_login_configured ? 'disabled' : ''} />
        <span>${sec?.google_only ? 'Aktif (Google Saja)' : 'Nonaktif'}</span>
      </label>
    </div>
  `;

  $('#btn-copy-admin-portal-url')?.addEventListener('click', () => {
    copyText(portalUrl, null, 'Link rahasia login Administrator disalin! Simpan di bookmark pribadi Anda.');
  });

  $('#btn-rotate-admin-portal-key')?.addEventListener('click', async () => {
    const promptMsg = hasCustomKey
      ? 'Buat kunci rahasia baru? Link login admin yang lama akan langsung tidak berlaku (404).'
      : 'Aktifkan kunci rahasia 32 karakter? Setelah aktif, hanya link rahasia baru yang bisa membuka login Administrator.';
    if (!confirm(promptMsg)) return;
    const statusEl = $('#admin-sec-status');
    try {
      const updated = await api('/master/security/admin-portal/rotate-key', { method: 'POST' });
      if (updated?.portal_key) {
        try {
          sessionStorage.setItem(PORTAL_INTENT_STORAGE, '1');
          sessionStorage.setItem(PORTAL_KEY_STORAGE, updated.portal_key);
        } catch { /* ignore */ }
      }
      renderMasterPortalSecurity(updated);
      if (statusEl) {
        statusEl.style.color = '#14734c';
        statusEl.textContent = `✓ ${updated.message || 'Kunci rahasia portal aktif! Segera salin & bookmark link di atas.'}`;
      }
    } catch (error) {
      if (statusEl) {
        statusEl.style.color = '#b42318';
        statusEl.textContent = error.message;
      }
    }
  });

  $('#btn-clear-admin-portal-key')?.addEventListener('click', async () => {
    if (!confirm('Hapus kunci rahasia kustom dan kembali ke mode #portal standar?')) return;
    const statusEl = $('#admin-sec-status');
    try {
      const updated = await api('/master/security/admin-portal/key', { method: 'DELETE' });
      try { sessionStorage.removeItem(PORTAL_KEY_STORAGE); } catch { /* ignore */ }
      renderMasterPortalSecurity(updated);
      if (statusEl) {
        statusEl.style.color = '#14734c';
        statusEl.textContent = `✓ ${updated.message || 'Kunci kustom dihapus.'}`;
      }
    } catch (error) {
      if (statusEl) {
        statusEl.style.color = '#b42318';
        statusEl.textContent = error.message;
      }
    }
  });

  $('#toggle-admin-google-only')?.addEventListener('change', async (e) => {
    const nextVal = Boolean(e.target.checked);
    const statusEl = $('#admin-sec-status');
    try {
      const updated = await api('/master/security/admin-portal', {
        method: 'PATCH',
        body: JSON.stringify({ googleOnly: nextVal })
      });
      renderMasterPortalSecurity(updated);
      if (statusEl) {
        statusEl.style.color = '#14734c';
        statusEl.textContent = `✓ ${updated.message || 'Pengaturan diperbarui.'}`;
      }
    } catch (error) {
      e.target.checked = !nextVal;
      if (statusEl) {
        statusEl.style.color = '#b42318';
        statusEl.textContent = error.message;
      }
    }
  });
}

let masterR2StorageState = null;

function renderMasterR2Storage(payload) {
  ensureFinanceUI();
  masterR2StorageState = payload;
  const panel = $('#master-r2-storage-panel');
  const body = $('#master-r2-body');
  const badge = $('#master-r2-badge');
  if (!panel || !body) return;
  panel.classList.remove('hidden');

  const r2 = payload?.r2 || {};
  const tracks = Array.isArray(payload?.tracks) ? payload.tracks : [];
  const stats = payload?.music_stats || {
    total: tracks.length,
    on_r2: tracks.filter((t) => t.storage === 'r2').length,
    custom: tracks.filter((t) => !t.builtin).length
  };

  if (badge) {
    if (r2.active) {
      badge.textContent = `R2 Aktif · ${stats.on_r2}/${stats.total} Musik di CDN`;
      badge.style.background = '#ecfdf3';
      badge.style.color = '#14734c';
    } else if (r2.configured) {
      badge.textContent = 'Terkonfigurasi (Nonaktif)';
      badge.style.background = '#fef6e4';
      badge.style.color = '#8c5a12';
    } else {
      badge.textContent = 'Penyimpanan Lokal';
      badge.style.background = '#f1f5f9';
      badge.style.color = '#475569';
    }
  }

  const secretPlaceholder = r2.has_secret_key
    ? 'Tersimpan terenkripsi (kosongkan jika tidak diubah)'
    : 'Masukkan Secret Access Key dari Cloudflare R2';

  body.innerHTML = `
    <div style="display:grid;gap:.85rem;padding:1rem;border:1px solid var(--line);border-radius:14px;background:#faf7f1">
      <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:.5rem">
        <div>
          <strong style="font-size:.95rem;display:block">1. Kredensial Cloudflare R2 (Zero-Egress CDN)</strong>
          <small class="muted" style="display:block;margin-top:.15rem">Buat bucket di Cloudflare Dashboard → R2 → aktifkan Public Access / Custom Domain, lalu buat R2 API Token (Object Read &amp; Write). Secret key dienkripsi AES-256-GCM di database.</small>
        </div>
        ${r2.source === 'env' ? '<span class="pill-badge" style="background:#dbeafe;color:#1d4ed8">Dari ENV Server</span>' : ''}
      </div>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:.65rem">
        <label style="display:grid;gap:.25rem;font-size:.82rem;font-weight:600">
          Cloudflare Account ID
          <input id="r2-account-id" type="text" placeholder="32 karakter Account ID" value="${escapeHtml(r2.account_id || '')}" style="width:100%;min-width:0" />
        </label>
        <label style="display:grid;gap:.25rem;font-size:.82rem;font-weight:600">
          Nama Bucket R2
          <input id="r2-bucket-name" type="text" placeholder="contoh: asakisah-assets" value="${escapeHtml(r2.bucket_name || '')}" style="width:100%;min-width:0" />
        </label>
        <label style="display:grid;gap:.25rem;font-size:.82rem;font-weight:600">
          Access Key ID
          <input id="r2-access-key-id" type="text" placeholder="R2 Access Key ID" value="${escapeHtml(r2.access_key_id || '')}" style="width:100%;min-width:0" />
        </label>
        <label style="display:grid;gap:.25rem;font-size:.82rem;font-weight:600">
          Secret Access Key
          <input id="r2-secret-access-key" type="password" autocomplete="new-password" placeholder="${escapeHtml(secretPlaceholder)}" value="" style="width:100%;min-width:0" />
        </label>
        <label style="display:grid;gap:.25rem;font-size:.82rem;font-weight:600;grid-column:1 / -1">
          Public CDN Base URL (Custom Domain atau pub-xxxx.r2.dev)
          <input id="r2-public-base-url" type="url" placeholder="https://assets.asakisah.id atau https://pub-xxxxxxxx.r2.dev" value="${escapeHtml(r2.public_base_url || '')}" style="width:100%;min-width:0" />
        </label>
      </div>
      <label class="switch-label" style="margin:0">
        <input type="checkbox" id="r2-enabled" ${r2.enabled ? 'checked' : ''} />
        <span>Aktifkan Cloudflare R2 untuk Katalog Musik Global &amp; Upload Media Workspace Klien</span>
      </label>
      <div style="display:flex;flex-wrap:wrap;gap:.5rem">
        <button type="button" id="btn-r2-save" class="table-action primary-action">Simpan Pengaturan R2</button>
        <button type="button" id="btn-r2-test" class="table-action accent-action">Uji Koneksi R2</button>
        <button type="button" id="btn-r2-migrate-music" class="table-action" ${r2.active ? '' : 'disabled title="Aktifkan dan simpan R2 terlebih dahulu"'}>🚀 Migrasi Semua Musik Lokal ke R2</button>
      </div>
      <p id="r2-config-status" class="muted" style="margin:0;font-size:.82rem"></p>
    </div>

    <div style="display:grid;gap:.85rem;padding:1rem;border:1px solid var(--line);border-radius:14px;background:#fff">
      <div>
        <strong style="font-size:.95rem;display:block">2. Katalog Musik MP3 Global (${tracks.length} Lagu · ${stats.on_r2} di R2 CDN)</strong>
        <small class="muted" style="display:block;margin-top:.15rem">Unggah koleksi lagu MP3/WAV/OGG/M4A (maks 10 MB) agar bisa dipilih 1 klik oleh seluruh seller &amp; klien di Design Studio. Otomatis diunggah ke Cloudflare R2 bila aktif.</small>
      </div>
      <form id="form-master-music-upload" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:.6rem;align-items:end;padding:.85rem;border:1px dashed #d4cbb8;border-radius:12px;background:#fcfaf5">
        <label style="display:grid;gap:.25rem;font-size:.8rem;font-weight:600">
          Judul Lagu
          <input id="mm-title" type="text" required maxlength="120" placeholder="contoh: Gending Kasmaran" style="width:100%;min-width:0" />
        </label>
        <label style="display:grid;gap:.25rem;font-size:.8rem;font-weight:600">
          Tema / Adat
          <input id="mm-theme" type="text" maxlength="80" placeholder="contoh: Adat Jawa / Islami" value="Custom Koleksi" style="width:100%;min-width:0" />
        </label>
        <label style="display:grid;gap:.25rem;font-size:.8rem;font-weight:600">
          Mood
          <input id="mm-mood" type="text" maxlength="80" placeholder="contoh: Khidmat & Syahdu" value="Elegan & Romantis" style="width:100%;min-width:0" />
        </label>
        <label style="display:grid;gap:.25rem;font-size:.8rem;font-weight:600">
          File Audio (MP3/WAV/OGG)
          <input id="mm-file" type="file" accept=".mp3,.wav,.ogg,.m4a,audio/*" required style="width:100%;min-width:0;font-size:.78rem" />
        </label>
        <button type="submit" id="btn-mm-upload" class="table-action primary-action" style="height:38px">⬆ Unggah Lagu</button>
      </form>
      <p id="mm-upload-status" class="muted" style="margin:0;font-size:.82rem"></p>
      <div style="display:grid;gap:.5rem;max-height:360px;overflow:auto;padding-right:2px">
        ${tracks.length ? tracks.map((t) => {
          const playSrc = t.url || t.file || '';
          return `
            <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:.65rem;padding:.65rem .8rem;border:1px solid var(--line);border-radius:10px;background:#fff">
              <div style="min-width:180px;flex:1">
                <div style="display:flex;flex-wrap:wrap;align-items:center;gap:.4rem">
                  <strong style="font-size:.86rem">${escapeHtml(t.title)}</strong>
                  <span style="font-size:.68rem;font-weight:700;padding:2px 7px;border-radius:999px;background:${t.storage === 'r2' ? '#dbeafe' : '#fef3c7'};color:${t.storage === 'r2' ? '#1d4ed8' : '#92400e'}">${t.storage === 'r2' ? 'R2 CDN' : 'Lokal'}</span>
                  ${t.builtin ? '<span style="font-size:.68rem;font-weight:600;padding:2px 6px;border-radius:999px;background:#f1f5f9;color:#475569">Bawaan</span>' : '<span style="font-size:.68rem;font-weight:600;padding:2px 6px;border-radius:999px;background:#ecfdf3;color:#14734c">Kustom</span>'}
                </div>
                <small class="muted" style="display:block;margin-top:.15rem">${escapeHtml(t.theme || '')} · ${escapeHtml(t.mood || '')}${t.byte_size ? ` · ${Math.ceil(t.byte_size / 1024)} KB` : ''}</small>
              </div>
              <div style="display:flex;flex-wrap:wrap;align-items:center;gap:.45rem">
                ${playSrc ? `<audio controls preload="none" src="${escapeHtml(playSrc)}" style="height:32px;max-width:210px"></audio>` : ''}
                ${!t.builtin ? `<button type="button" class="table-action danger-action" data-mm-delete="${escapeHtml(t.id)}">Hapus</button>` : ''}
              </div>
            </div>
          `;
        }).join('') : '<p class="muted" style="margin:0;font-size:.84rem">Belum ada lagu di katalog musik.</p>'}
      </div>
    </div>
  `;

  const collectR2Payload = () => ({
    accountId: $('#r2-account-id')?.value?.trim() || '',
    bucketName: $('#r2-bucket-name')?.value?.trim() || '',
    accessKeyId: $('#r2-access-key-id')?.value?.trim() || '',
    secretAccessKey: $('#r2-secret-access-key')?.value?.trim() || '',
    publicBaseUrl: $('#r2-public-base-url')?.value?.trim() || '',
    enabled: Boolean($('#r2-enabled')?.checked)
  });

  const setR2Status = (msg, ok = true) => {
    const el = $('#r2-config-status');
    if (!el) return;
    el.style.color = ok ? '#14734c' : '#b42318';
    el.textContent = msg;
  };

  $('#btn-r2-save')?.addEventListener('click', async () => {
    const btn = $('#btn-r2-save');
    btn.disabled = true;
    setR2Status('Menyimpan pengaturan Cloudflare R2…', true);
    try {
      const res = await api('/master/storage/r2', {
        method: 'PUT',
        body: JSON.stringify(collectR2Payload())
      });
      const refreshed = await api('/master/storage/r2');
      renderMasterR2Storage(refreshed);
      setR2Status(`✓ ${res.message || 'Pengaturan R2 tersimpan.'}`, true);
    } catch (error) {
      btn.disabled = false;
      setR2Status(error.message, false);
    }
  });

  $('#btn-r2-test')?.addEventListener('click', async () => {
    const btn = $('#btn-r2-test');
    btn.disabled = true;
    setR2Status('Menguji upload & akses publik ke Cloudflare R2…', true);
    try {
      const res = await api('/master/storage/r2/test', {
        method: 'POST',
        body: JSON.stringify(collectR2Payload())
      });
      setR2Status(`✓ ${res.message}`, Boolean(res.publicReachable));
    } catch (error) {
      setR2Status(error.message, false);
    } finally {
      btn.disabled = false;
    }
  });

  $('#btn-r2-migrate-music')?.addEventListener('click', async () => {
    if (!confirm('Unggah & migrasikan semua musik lokal ke bucket Cloudflare R2 CDN sekarang?')) return;
    const btn = $('#btn-r2-migrate-music');
    btn.disabled = true;
    setR2Status('Sedang memigrasi seluruh file musik ke Cloudflare R2 CDN…', true);
    try {
      const res = await api('/master/storage/r2/migrate-music', { method: 'POST' });
      const refreshed = await api('/master/storage/r2');
      renderMasterR2Storage(refreshed);
      setR2Status(`✓ ${res.message || 'Migrasi musik selesai!'}`, true);
    } catch (error) {
      btn.disabled = false;
      setR2Status(error.message, false);
    }
  });

  $('#form-master-music-upload')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const statusEl = $('#mm-upload-status');
    const btn = $('#btn-mm-upload');
    const file = $('#mm-file')?.files?.[0];
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      if (statusEl) { statusEl.style.color = '#b42318'; statusEl.textContent = 'Ukuran file musik maksimal 10 MB.'; }
      return;
    }
    btn.disabled = true;
    if (statusEl) { statusEl.style.color = '#475569'; statusEl.textContent = `Mengunggah "${file.name}"…`; }
    try {
      const contentBase64 = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || '').split(',')[1] || '');
        reader.onerror = () => reject(new Error('Gagal membaca file audio.'));
        reader.readAsDataURL(file);
      });
      const res = await api('/master/music-library', {
        method: 'POST',
        body: JSON.stringify({
          title: $('#mm-title')?.value?.trim() || file.name.replace(/\.[^.]+$/, ''),
          theme: $('#mm-theme')?.value?.trim() || 'Custom Koleksi',
          mood: $('#mm-mood')?.value?.trim() || 'Elegan & Romantis',
          originalName: file.name,
          mimeType: file.type || 'audio/mpeg',
          contentBase64
        })
      });
      const refreshed = await api('/master/storage/r2');
      renderMasterR2Storage(refreshed);
      const nextStatus = $('#mm-upload-status');
      if (nextStatus) {
        nextStatus.style.color = '#14734c';
        nextStatus.textContent = `✓ ${res.message || 'Lagu berhasil diunggah.'}`;
      }
    } catch (error) {
      btn.disabled = false;
      if (statusEl) { statusEl.style.color = '#b42318'; statusEl.textContent = error.message; }
    }
  });

  body.querySelectorAll('[data-mm-delete]').forEach((delBtn) => {
    delBtn.addEventListener('click', async () => {
      const trackId = delBtn.dataset.mmDelete;
      if (!confirm('Hapus lagu kustom ini dari katalog global?')) return;
      delBtn.disabled = true;
      try {
        const res = await api(`/master/music-library/${encodeURIComponent(trackId)}`, { method: 'DELETE' });
        const refreshed = await api('/master/storage/r2');
        renderMasterR2Storage(refreshed);
        const nextStatus = $('#mm-upload-status');
        if (nextStatus) {
          nextStatus.style.color = '#14734c';
          nextStatus.textContent = `✓ ${res.message || 'Lagu dihapus.'}`;
        }
      } catch (error) {
        delBtn.disabled = false;
        const statusEl = $('#mm-upload-status');
        if (statusEl) { statusEl.style.color = '#b42318'; statusEl.textContent = error.message; }
      }
    });
  });
}

function renderFinance(data) {
  ensureFinanceUI();
  const summary = data.summary || {};
  const projection = data.projection || [];
  const upcoming = data.upcoming || [];
  $('#finance-annual').textContent = money(summary.annual_projection);
  $('#finance-due').textContent = money(summary.due_30_days);
  $('#finance-sellers').textContent = `${summary.active_sellers || 0} seller`;
  $('#finance-due-caption').textContent = `${summary.due_sellers || 0} seller jatuh tempo dalam 30 hari`;
  $('#finance-platform-caption').textContent = `${summary.published_templates || 0} template · ${summary.published_invitations || 0} undangan publik`;

  const highest = Math.max(1, ...projection.map((row) => Number(row.monthly_total || 0) + Number(row.yearly_total || 0)));
  $('#finance-chart').innerHTML = projection.length ? projection.map((row) => {
    const monthly = Number(row.monthly_total || 0);
    const yearly = Number(row.yearly_total || 0);
    const total = monthly + yearly;
    const monthlyHeight = total ? Math.max(4, (monthly / highest) * 170) : 0;
    const yearlyHeight = total ? Math.max(4, (yearly / highest) * 170) : 0;
    return `<div class="finance-bar-group"><div class="finance-bar-stack" title="${escapeHtml(row.month_label)}: ${money(total)}"><i class="finance-bar-monthly" style="height:${monthlyHeight}px"></i><i class="finance-bar-yearly" style="height:${yearlyHeight}px"></i></div><strong>${escapeHtml(row.month_label)}</strong><small>${total ? money(total) : '—'}</small></div>`;
  }).join('') : '<p class="muted">Belum ada proyeksi tagihan.</p>';

  $('#finance-upcoming').innerHTML = upcoming.length
    ? upcoming.map((seller) => `<li><div><strong>${escapeHtml(seller.seller_name)}</strong><small>${escapeHtml(seller.seller_domain)} · Expiry ${dateText(seller.expiry_date)}</small></div><div class="finance-upcoming-value"><strong>${money(seller.billing_amount, seller.billing_currency)}</strong><small>${seller.days_remaining >= 0 ? `${seller.days_remaining} hari lagi` : `${Math.abs(seller.days_remaining)} hari terlambat`}</small></div></li>`).join('')
    : '<li class="muted">Tidak ada tagihan seller yang jatuh tempo dalam 30 hari.</li>';
}

function ensureRoleUI() {
  if ($('#role-editor-panel')) return;
  $('#role-cards').insertAdjacentHTML('afterend', '<article id="role-editor-panel" class="panel invoice-panel hidden"><div class="panel-title"><div><h2 id="role-editor-title">Role permissions</h2><span>Master Administrator selalu memiliki semua permission.</span></div><button id="close-role-editor" class="icon-button">×</button></div><form id="role-permission-form" class="permission-editor"><input id="editing-role-id" type="hidden" /><div id="permission-checkboxes" class="permission-checkboxes"></div><button type="submit">Simpan permission <span>→</span></button></form><div class="custom-permission"><h3>Custom permission</h3><form id="custom-permission-form" class="user-form"><label>Key<input id="custom-permission-key" placeholder="reports.export" /></label><label>Label<input id="custom-permission-label" placeholder="Export reports" /></label><label>Area<input id="custom-permission-area" placeholder="Reports" /></label><div class="form-actions"><button type="submit">Tambah permission <span>→</span></button></div></form><ul id="custom-permission-list" class="activity-list"></ul></div></article>');
}

function renderRoles() {
  $('#role-cards').innerHTML = state.roles.map((role) => `<article class="role-card"><h3>${escapeHtml(role.name)}</h3><p>${escapeHtml(role.description)}</p><div class="permission-list">${role.permissions.map((p) => `<span>${escapeHtml(p)}</span>`).join('')}</div>${can('roles.manage') ? `<button class="table-action" style="margin-top:.85rem" data-manage-role="${role.id}">Kelola permission</button>` : ''}</article>`).join('');
}

function renderCustomPermissions() {
  if (!$('#custom-permission-list')) return;
  const customs = state.permissions.filter((p) => !p.is_system);
  $('#custom-permission-list').innerHTML = customs.length
    ? customs.map((p) => `<li><div><strong>${escapeHtml(p.permission_key)}</strong><small>${escapeHtml(p.label)} · ${escapeHtml(p.area)}</small></div><div><button class="table-action" data-edit-permission="${p.id}">Edit</button> <button class="table-action danger-action" data-delete-permission="${p.id}">Hapus</button></div></li>`).join('')
    : '<li class="muted">Belum ada custom permission.</li>';
}

function openRoleEditor(role) {
  ensureRoleUI();
  $('#editing-role-id').value = role.id;
  $('#role-editor-title').textContent = `Permission · ${role.name}`;
  $('#permission-checkboxes').innerHTML = state.permissions.map((p) => `<label class="permission-check"><input type="checkbox" value="${escapeHtml(p.permission_key)}" ${role.permissions.includes(p.permission_key) ? 'checked' : ''} ${role.role_key === 'master_admin' ? 'disabled' : ''} /> <span><strong>${escapeHtml(p.label)}</strong><small>${escapeHtml(p.permission_key)} · ${escapeHtml(p.area)}</small></span></label>`).join('');
  renderCustomPermissions();
  $('#role-editor-panel').classList.remove('hidden');
}

function roleOptions(selected = '') {
  $('#user-role').innerHTML = state.roles.map((role) => `<option value="${role.id}" ${role.role_key === selected ? 'selected' : ''}>${escapeHtml(role.name)}</option>`).join('');
}

function renderUsers() {
  $('#user-total').textContent = `${state.users.length} user`;
  $('#users-table').innerHTML = state.users.map((user) => {
    const active = user.effective_is_active ?? user.is_active;
    const note = user.status_reason === 'seller_expired' ? 'Seller expired' : user.status_reason === 'seller_suspended' ? 'Seller suspended' : '';
    return `<tr><td><strong>${escapeHtml(user.display_name)}</strong><small>${escapeHtml(user.email)}</small></td><td>${escapeHtml(user.roles.join(', ') || 'No role')}</td><td><span class="status-pill ${active ? 'active' : 'disabled'}">${active ? 'Aktif' : 'Nonaktif'}</span>${note ? `<small>${note}</small>` : ''}</td><td>${dateText(user.last_login_at, true)}</td><td>${can('users.manage') ? `<button class="table-action" data-edit-user="${user.id}">Edit</button>` : ''}</td></tr>`;
  }).join('');
}

function openUserForm(user = null) {
  $('#user-form').reset();
  $('#editing-user-id').value = user?.id || '';
  $('#user-form-title').textContent = user ? `Edit ${user.display_name}` : 'Tambah user';
  $('#user-display-name').value = user?.display_name || '';
  $('#user-email').value = user?.email || '';
  $('#user-email').disabled = Boolean(user);
  $('#user-password').required = !user;
  $('#password-help').textContent = user ? 'Kosongkan jika password tidak diubah.' : 'Wajib untuk user baru.';
  $('#user-active').checked = user?.is_active ?? true;
  $('#user-active').disabled = user?.id === state.profile.id;
  roleOptions(user?.role_keys?.[0]);
  $('#user-role').disabled = user?.id === state.profile.id;
  $('#user-form-error').textContent = '';
  $('#user-form-panel').classList.remove('hidden');
}

function ensureTemplateUI() {
  if ($('#templates-view')) return;
  $('#sellers-view').insertAdjacentHTML('afterend', `
    <section id="templates-view" class="view-section hidden">
      <div class="section-heading">
        <div>
          <p class="eyebrow">Master dashboard</p>
          <h2>Template management</h2>
          <p class="muted">Kelola katalog master template undangan digital. Semua template yang tersedia dapat diedit langsung melalui Design Studio.</p>
        </div>
        <button id="add-template-button" class="accent-button">Tambah template <span>+</span></button>
      </div>
      <div class="template-toolbar">
        <input id="template-search" placeholder="Cari nama atau slug template" />
        <select id="template-event-filter">
          <option value="">Semua jenis undangan</option>
          <option value="pernikahan">Undangan Pernikahan</option>
          <option value="aqiqah">Undangan Aqiqah</option>
          <option value="ulang_tahun">Undangan Ulang Tahun</option>
        </select>
        <select id="template-category-filter">
          <option value="">Semua kategori</option>
          <option>Adat</option><option>Classic</option><option>Luxury</option><option>Game 2D</option><option>Game 3D</option><option>Religion</option>
        </select>
        <select id="template-status-filter">
          <option value="">Semua status</option>
          <option value="published">Published</option><option value="draft">Draft</option><option value="archived">Archived</option>
        </select>
        <span id="template-total" class="muted"></span>
      </div>
      <article id="template-form-panel" class="panel user-form-panel hidden">
        <div class="panel-title"><h2 id="template-form-title">Tambah template</h2><button id="close-template-form" class="icon-button">×</button></div>
        <form id="template-form" class="user-form">
          <input id="editing-template-id" type="hidden" />
          <label>Template key<input id="template-key" required placeholder="ETERNAL-BLOOM" /></label>
          <label>Nama template<input id="template-name" required placeholder="Eternal Bloom" /></label>
          <label>Slug URL<input id="template-slug" required placeholder="eternal-bloom" /></label>
          <label>Jenis Undangan<select id="template-event-type"><option value="pernikahan">Undangan Pernikahan</option><option value="aqiqah">Undangan Aqiqah</option><option value="ulang_tahun">Undangan Ulang Tahun</option></select></label>
          <label>Kategori Gaya<select id="template-category"><option>Adat</option><option>Classic</option><option>Luxury</option><option>Game 2D</option><option>Game 3D</option><option>Religion</option></select></label>
          <label>Harga rekomendasi dasar (IDR)<input id="template-base-price" type="number" min="0" value="150000" required /></label>
          <label>Pasangan font<input id="template-font-pair" required placeholder="Cormorant Garamond + Manrope" /></label>
          <label>Primary color<input id="template-primary" type="color" value="#40263b" /></label>
          <label>Accent color<input id="template-accent" type="color" value="#f5c8dc" /></label>
          <label>Status<select id="template-status"><option value="draft">Draft</option><option value="published">Published</option><option value="archived">Archived</option></select></label>
          <label class="switch-label"><input id="template-featured" type="checkbox" /> Tampilkan sebagai unggulan</label>
          <label style="grid-column:1/-1">Deskripsi<textarea id="template-description" rows="3" placeholder="Karakter dan penggunaan template"></textarea></label>
          <p id="template-form-error" class="form-error"></p>
          <div class="form-actions">
            <button id="cancel-template-form" type="button" class="secondary-button">Batal</button>
            <button type="submit">Simpan template <span>→</span></button>
          </div>
        </form>
      </article>
      <div id="template-grid" class="template-grid"></div>
    </section>
  `);
}

function templateStatus(value) { return ({ published: 'Published', draft: 'Draft', archived: 'Archived' }[value] || value); }

function renderInvitationTemplates() {
  if (!$('#template-grid')) return;
  const search = ($('#template-search')?.value || '').trim().toLowerCase();
  const eventType = $('#template-event-filter')?.value || '';
  const category = $('#template-category-filter')?.value || '';
  const status = $('#template-status-filter')?.value || '';
  const templates = state.templates.filter((t) =>
    (!search || `${t.name} ${t.slug} ${t.template_key} ${t.category || ''} ${eventTypeLabel(t.event_type)}`.toLowerCase().includes(search))
    && (!eventType || (t.event_type || 'pernikahan') === eventType)
    && (!category || t.category === category)
    && (!status || t.status === status)
  );
  $('#template-total').textContent = `${templates.length} dari ${state.templates.length} template`;
  $('#template-grid').innerHTML = templates.length ? templates.map((t) => {
    const url = `templates/${encodeURIComponent(t.slug)}/index.html`;
    return `
      <article class="template-card">
        ${templatePreviewHtml(t, t.name, `${money(t.base_price || 0)} · ${t.usage_count || 0} klien`)}
        <div class="template-card-body">
          <div>
            <div style="display:flex;gap:.35rem;flex-wrap:wrap;margin-bottom:.35rem">
              <span class="status-pill active" style="font-size:.66rem">${escapeHtml(eventTypeLabel(t.event_type))}</span>
              <span class="status-pill" style="background:#f3efe6;color:#5b4d3c;font-size:.66rem">${escapeHtml(t.category || 'Classic')}</span>
            </div>
            <h3>${escapeHtml(t.name)} ${t.is_featured ? '<span class="template-featured">Unggulan</span>' : ''}</h3>
            <p>${escapeHtml(t.description || 'Belum ada deskripsi.')}</p>
          </div>
          <div class="template-meta">
            <span>${escapeHtml(t.slug)}</span>
            <div style="display:flex;gap:.35rem;align-items:center;flex-wrap:wrap">
              ${Number(t.asset_pending_count || 0) > 0 ? `<span class="template-placeholder-badge">Perlu Ganti Foto (${t.asset_pending_count})</span>` : ''}
              <span class="status-pill ${t.status === 'published' ? 'active' : 'disabled'}">${templateStatus(t.status)}</span>
            </div>
          </div>
          <div class="template-actions" style="flex-wrap:wrap">
            ${t.has_files ? `<a class="table-action template-preview-link" href="${url}" target="_blank" rel="noopener">Preview</a>` : ''}
            ${t.has_files && can('templates.manage') ? `<a class="table-action primary-action template-preview-link" href="${url}?edit=1">Design Studio</a>` : ''}
            ${Number(t.asset_pending_count || 0) > 0 && can('templates.manage') ? `<button class="table-action" data-jump-asset-audit="${escapeHtml(t.slug)}">Perbaiki Foto AI</button>` : ''}
            ${can('templates.manage') ? `<button class="table-action" data-edit-template-meta="${t.id}">Info</button><button class="table-action danger-action" data-delete-template="${t.id}">Hapus</button>` : ''}
          </div>
        </div>
      </article>
    `;
  }).join('') : '<p class="muted">Template tidak ditemukan.</p>';
  observeDashboardLazyImages($('#template-grid'));
}

function openTemplateForm(template = null) {
  $('#template-form').reset();
  $('#editing-template-id').value = template?.id || '';
  $('#template-form-title').textContent = template ? `Edit info · ${template.name}` : 'Tambah template';
  $('#template-key').value = template?.template_key || '';
  $('#template-name').value = template?.name || '';
  $('#template-slug').value = template?.slug || '';
  $('#template-event-type').value = template?.event_type || 'pernikahan';
  $('#template-category').value = template?.category || 'Adat';
  $('#template-base-price').value = template?.base_price ?? 150000;
  $('#template-primary').value = template?.primary_color || '#40263b';
  $('#template-accent').value = template?.accent_color || '#f5c8dc';
  $('#template-font-pair').value = template?.font_pair || '';
  $('#template-status').value = template?.status || 'published';
  $('#template-featured').checked = template?.is_featured || false;
  $('#template-description').value = template?.description || '';
  $('#template-form-error').textContent = '';
  $('#template-form-panel').classList.remove('hidden');
}

function ensureMasterAssetsAuditUI() {
  if ($('#master-assets-view')) return;
  const anchor = $('#templates-view') || $('#sellers-view');
  anchor.insertAdjacentHTML('afterend', `
    <section id="master-assets-view" class="view-section hidden">
      <div class="section-heading">
        <div>
          <p class="eyebrow">Master dashboard · Nano Banana Asset Manager</p>
          <h2>Audit &amp; Perbaikan Foto Nano Banana</h2>
          <p class="muted">Pantau template yang masih memakai foto sementara (placeholder) saat limit Nano Banana, salin referensi prompt, lalu upload foto pengganti — ukuran otomatis di-crop &amp; resize presisi sesuai standar.</p>
        </div>
        <button id="refresh-assets-audit-btn" type="button" class="secondary-button">Refresh Audit ↻</button>
      </div>
      <div class="stats stats-4">
        <article><p>Total Template</p><strong id="asset-stat-total">0</strong><span id="asset-stat-modern-caption">0 template modern</span></article>
        <article><p>Perlu Ganti Foto</p><strong id="asset-stat-needs-fix" style="color:#d97706">0</strong><span>Template dengan placeholder / hilang</span></article>
        <article><p>Slot Menunggu Upload</p><strong id="asset-stat-pending-slots">0</strong><span>Total foto belum diganti</span></article>
        <article><p>Template Siap</p><strong id="asset-stat-ready" style="color:#15803d">0</strong><span>Semua foto sudah lengkap</span></article>
      </div>
      <div class="asset-spec-banner">
        <div>
          <strong style="display:block;font-size:.86rem;color:#0f172a">Standar Ukuran Foto Konsisten (Auto Crop &amp; Resize Saat Upload)</strong>
          <small style="color:#64748b">Upload gambar JPG/PNG/WebP ukuran berapa pun — sistem otomatis crop center &amp; resize presisi ke ukuran di kanan (JPEG 90%).</small>
        </div>
        <div class="asset-spec-chips">
          <span class="asset-spec-chip"><strong>Cover Hero:</strong> 1080×1920 (9:16)</span>
          <span class="asset-spec-chip"><strong>Mempelai:</strong> 900×1200 (3:4)</span>
          <span class="asset-spec-chip"><strong>Galeri:</strong> 1200×900 (4:3)</span>
          <span class="asset-spec-chip" style="background:#eef2ff;color:#3730a3"><strong>Dekorasi 1–2:</strong> Auto Remove BG → WebP &le;640px</span>
        </div>
      </div>
      <div class="template-toolbar">
        <input id="asset-audit-search" type="search" placeholder="Cari nama atau slug template..." />
        <select id="asset-audit-filter">
          <option value="modern">Semua Template Modern</option>
          <option value="needs_fix">Perlu Ganti Foto (Placeholder / Hilang)</option>
          <option value="needs_deco">Belum Lengkap Dekorasi Melayang (&lt; 2)</option>
          <option value="has_deco">Sudah Punya Dekorasi Melayang</option>
          <option value="has_pack">Memakai Asset Pack (Bisa Upgrade)</option>
          <option value="complete">Semua Foto Siap</option>
          <option value="all">Semua (Termasuk Legacy)</option>
        </select>
        <button type="button" id="sync-stale-placeholders-btn" class="secondary-button" style="white-space:nowrap">🔄 Sinkronkan Placeholder Terbaru</button>
      </div>
      <p id="asset-audit-feedback" class="asset-upload-feedback hidden"></p>
      <div id="master-assets-list" class="asset-audit-list"></div>
      <input id="master-asset-file-input" type="file" accept="image/jpeg,image/png,image/webp" class="hidden" />
      <div id="deco-bg-modal-backdrop" class="deco-bg-modal-backdrop hidden" role="dialog" aria-modal="true" aria-label="Auto Remove Background & Kompresi Dekorasi">
        <div class="deco-bg-modal">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:.5rem">
            <div>
              <h3 id="deco-bg-modal-title" style="margin:0;font-size:1.05rem">Auto Remove Background &amp; Kompresi WebP</h3>
              <small id="deco-bg-modal-sub" class="muted">Latar putih, celah dalam, &amp; pinggiran halus dibersihkan otomatis sebelum upload ke Halaman 2.</small>
            </div>
            <button type="button" id="deco-bg-close-btn" class="secondary-button" style="padding:.35rem .7rem">✕</button>
          </div>
          <div id="deco-bg-preview-stage" class="deco-bg-preview-stage asset-slot-preview is-checkerboard-dark">
            <div class="deco-bg-stage-toggle" role="group" aria-label="Warna latar pratinjau">
              <button type="button" class="is-active" data-deco-stage-bg="dark">Latar Gelap</button>
              <button type="button" data-deco-stage-bg="light">Latar Terang</button>
            </div>
            <img id="deco-bg-preview-img" alt="Pratinjau Dekorasi Transparan" />
          </div>
          <div class="deco-bg-controls">
            <label style="display:flex;align-items:center;gap:.55rem;cursor:pointer;margin:0">
              <input id="deco-bg-enable" type="checkbox" checked style="width:16px;height:16px;accent-color:#4f46e5" />
              <strong>Aktifkan Auto Remove Background (deteksi warna latar &amp; bayangan lembut)</strong>
            </label>
            <label style="display:flex;align-items:center;gap:.55rem;cursor:pointer;margin:0">
              <input id="deco-bg-interior" type="checkbox" checked style="width:16px;height:16px;accent-color:#4f46e5" />
              <span>Hapus celah putih di dalam objek (lubang di antara daun, bunga, atau bingkai)</span>
            </label>
            <label style="display:grid;gap:.3rem;margin:0">
              <span>Toleransi Penghapusan Latar: <strong id="deco-bg-tol-val">44</strong> (naikkan jika masih ada sisa putih/abu-abu lembut)</span>
              <input id="deco-bg-tolerance" type="range" min="5" max="120" value="44" />
            </label>
            <label style="display:grid;gap:.3rem;margin:0">
              <span>Bersihkan Pinggiran Putih (Anti-Halo): <strong id="deco-bg-edge-val">1 px (Halus)</strong></span>
              <input id="deco-bg-edge" type="range" min="0" max="3" step="1" value="1" />
            </label>
            <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:.4rem;color:#334155">
              <span id="deco-bg-size-info">Memproses...</span>
              <span style="font-size:.74rem;color:#0f766e;font-weight:700">✓ Format WebP Transparan · Tampil di Halaman 2</span>
            </div>
          </div>
          <div style="display:flex;gap:.6rem;justify-content:flex-end;flex-wrap:wrap">
            <button type="button" id="deco-bg-cancel-btn" class="secondary-button">Batal</button>
            <button type="button" id="deco-bg-confirm-btn" class="primary-action">Upload Dekorasi Terkompresi →</button>
          </div>
        </div>
      </div>
    </section>
  `);
}

function normalizeImageToExactDimensions(file, targetWidth, targetHeight) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('File bukan gambar yang valid.'));
      img.onload = () => {
        const w = Math.max(100, Number(targetWidth) || 1080);
        const h = Math.max(100, Number(targetHeight) || 1920);
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';

        // Center-crop (object-fit: cover) to preserve exact aspect ratio without stretching
        const srcRatio = img.width / img.height;
        const dstRatio = w / h;
        let sx = 0;
        let sy = 0;
        let sw = img.width;
        let sh = img.height;
        if (srcRatio > dstRatio) {
          sw = img.height * dstRatio;
          sx = (img.width - sw) / 2;
        } else if (srcRatio < dstRatio) {
          sh = img.width / dstRatio;
          sy = (img.height - sh) / 2;
        }
        ctx.drawImage(img, sx, sy, sw, sh, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', 0.90));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

function loadImageElement(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Gagal memuat gambar'));
    img.src = src;
  });
}

async function processDecorationImageAutoBgRemove(
  sourceImg,
  { removeBg = true, tolerance = 44, removeInterior = true, edgeCleanup = 1, maxDim = 640 } = {}
) {
  const workMax = 960;
  const workScale = Math.min(1, workMax / Math.max(sourceImg.width || 1, sourceImg.height || 1));
  const w = Math.max(1, Math.round(sourceImg.width * workScale));
  const h = Math.max(1, Math.round(sourceImg.height * workScale));

  const work = document.createElement('canvas');
  work.width = w;
  work.height = h;
  const wctx = work.getContext('2d', { willReadFrequently: true });
  wctx.drawImage(sourceImg, 0, 0, w, h);

  const imgData = wctx.getImageData(0, 0, w, h);
  const data = imgData.data;
  const total = w * h;

  // Check if corners are already transparent (user uploaded pre-cut PNG/WebP)
  const cornerIdx = [0, (w - 1) * 4, ((h - 1) * w) * 4, ((h - 1) * w + (w - 1)) * 4];
  const transparentCorners = cornerIdx.filter((idx) => data[idx + 3] < 24).length;

  if (removeBg && transparentCorners < 3) {
    // 1. Robust median sampling of border & corner pixels (resistant to subject touching one edge)
    const rs = [];
    const gs = [];
    const bs = [];
    const sampleBorder = (x, y) => {
      const i = (y * w + x) * 4;
      if (data[i + 3] < 24) return;
      rs.push(data[i]);
      gs.push(data[i + 1]);
      bs.push(data[i + 2]);
    };
    const stepX = Math.max(1, Math.floor(w / 32));
    const stepY = Math.max(1, Math.floor(h / 32));
    for (let x = 0; x < w; x += stepX) { sampleBorder(x, 0); sampleBorder(x, h - 1); }
    for (let y = 0; y < h; y += stepY) { sampleBorder(0, y); sampleBorder(w - 1, y); }
    // Extra corner weight
    const padCorner = Math.min(6, Math.floor(Math.min(w, h) / 10));
    for (let dy = 0; dy <= padCorner; dy += 2) {
      for (let dx = 0; dx <= padCorner; dx += 2) {
        sampleBorder(dx, dy);
        sampleBorder(w - 1 - dx, dy);
        sampleBorder(dx, h - 1 - dy);
        sampleBorder(w - 1 - dx, h - 1 - dy);
      }
    }
    const median = (arr, fallback) => {
      if (!arr.length) return fallback;
      arr.sort((a, b) => a - b);
      return arr[Math.floor(arr.length / 2)];
    };
    const bgR = median(rs, 255);
    const bgG = median(gs, 255);
    const bgB = median(bs, 255);
    const bgMax = Math.max(bgR, bgG, bgB);
    const bgMin = Math.min(bgR, bgG, bgB);
    const bgChroma = bgMax - bgMin;
    const bgLum = 0.299 * bgR + 0.587 * bgG + 0.114 * bgB;
    const isLightNeutralBg = bgLum >= 200 && bgChroma <= 34;

    const tol = Math.max(5, Math.min(120, Number(tolerance) || 44));
    const cleanupPx = Math.max(0, Math.min(3, Math.round(Number(edgeCleanup) || 0)));

    // Per-channel RMS color distance (1 unit = 1 RGB level per channel, much stronger than raw 3D Euclidean)
    const pixelBgMetrics = (pos) => {
      const i = pos * 4;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const dr = r - bgR;
      const dg = g - bgG;
      const db = b - bgB;
      const rmsBg = Math.sqrt((dr * dr + dg * dg + db * db) / 3);
      const maxC = r > g ? (r > b ? r : b) : (g > b ? g : b);
      const minC = r < g ? (r < b ? r : b) : (g < b ? g : b);
      const chroma = maxC - minC;
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      if (!isLightNeutralBg) {
        return { d: rmsBg, chroma, lum };
      }
      const wr = 255 - r;
      const wg = 255 - g;
      const wb = 255 - b;
      const rmsWhite = Math.sqrt((wr * wr + wg * wg + wb * wb) / 3);
      return { d: Math.min(rmsBg, rmsWhite), chroma, lum };
    };

    const matchesBg = (pos, isInteriorPass) => {
      const a = data[pos * 4 + 3];
      if (a < 24) return true;
      const { d, chroma, lum } = pixelBgMetrics(pos);
      if (isLightNeutralBg) {
        const maxChroma = isInteriorPass ? (16 + tol * 0.22) : (20 + tol * 0.30);
        if (d <= tol && chroma <= maxChroma) return true;
        // Neutral soft white/light-gray shadows cast onto white background
        const shadowChroma = Math.max(14, maxChroma * 0.72);
        const minShadowLum = isInteriorPass
          ? Math.max(135, 255 - tol * 1.25)
          : Math.max(105, 255 - tol * 1.58);
        if (chroma <= shadowChroma && lum >= minShadowLum) return true;
        return false;
      }
      return d <= (isInteriorPass ? tol * 0.85 : tol);
    };

    // 2. Outer border flood-fill (4-connected BFS)
    const visited = new Uint8Array(total);
    const isBg = new Uint8Array(total);
    const queue = new Int32Array(total);
    let head = 0;
    let tail = 0;

    const seed = (x, y) => {
      const pos = y * w + x;
      if (visited[pos]) return;
      if (matchesBg(pos, false)) {
        visited[pos] = 1;
        isBg[pos] = 1;
        queue[tail++] = pos;
      }
    };

    for (let x = 0; x < w; x += 1) { seed(x, 0); seed(x, h - 1); }
    for (let y = 0; y < h; y += 1) { seed(0, y); seed(w - 1, y); }

    while (head < tail) {
      const pos = queue[head++];
      const x = pos % w;
      const y = (pos - x) / w;
      if (x > 0) {
        const np = pos - 1;
        if (!visited[np]) {
          visited[np] = 1;
          if (matchesBg(np, false)) { isBg[np] = 1; queue[tail++] = np; }
        }
      }
      if (x + 1 < w) {
        const np = pos + 1;
        if (!visited[np]) {
          visited[np] = 1;
          if (matchesBg(np, false)) { isBg[np] = 1; queue[tail++] = np; }
        }
      }
      if (y > 0) {
        const np = pos - w;
        if (!visited[np]) {
          visited[np] = 1;
          if (matchesBg(np, false)) { isBg[np] = 1; queue[tail++] = np; }
        }
      }
      if (y + 1 < h) {
        const np = pos + w;
        if (!visited[np]) {
          visited[np] = 1;
          if (matchesBg(np, false)) { isBg[np] = 1; queue[tail++] = np; }
        }
      }
    }

    // 3. Enclosed interior white/background pocket removal (between petals, leaves, arches)
    if (removeInterior) {
      for (let pos = 0; pos < total; pos += 1) {
        if (!isBg[pos] && matchesBg(pos, true)) {
          isBg[pos] = 1;
        }
      }
    }

    // 4. Multi-source distance transform from background (up to cleanupPx + 3 px)
    const maxTrackDist = cleanupPx + 3;
    const distToBg = new Uint8Array(total);
    distToBg.fill(255);
    let dHead = 0;
    let dTail = 0;
    for (let pos = 0; pos < total; pos += 1) {
      if (isBg[pos]) {
        distToBg[pos] = 0;
        queue[dTail++] = pos;
      }
    }
    while (dHead < dTail) {
      const pos = queue[dHead++];
      const curD = distToBg[pos];
      if (curD >= maxTrackDist) continue;
      const nextD = curD + 1;
      const x = pos % w;
      const y = (pos - x) / w;
      if (x > 0 && distToBg[pos - 1] > nextD) { distToBg[pos - 1] = nextD; queue[dTail++] = pos - 1; }
      if (x + 1 < w && distToBg[pos + 1] > nextD) { distToBg[pos + 1] = nextD; queue[dTail++] = pos + 1; }
      if (y > 0 && distToBg[pos - w] > nextD) { distToBg[pos - w] = nextD; queue[dTail++] = pos - w; }
      if (y + 1 < h && distToBg[pos + w] > nextD) { distToBg[pos + w] = nextD; queue[dTail++] = pos + w; }
    }

    // 5. Anti-halo edge shrink (erodes outer white JPEG/anti-alias fringe cleanly)
    if (cleanupPx > 0) {
      const hardTrimDepth = Math.max(0, cleanupPx - 1);
      for (let pos = 0; pos < total; pos += 1) {
        const dBg = distToBg[pos];
        if (dBg === 0 || dBg > cleanupPx) continue;
        if (dBg <= hardTrimDepth) {
          isBg[pos] = 1;
          continue;
        }
        // Outer fringe ring at dBg === cleanupPx: remove light/low-chroma/near-bg halo pixels
        const { d, chroma, lum } = pixelBgMetrics(pos);
        if (d <= tol + 36 || (isLightNeutralBg && chroma <= 44 && lum >= 160)) {
          isBg[pos] = 1;
        }
      }
    }

    // 6. Apply transparency + smooth feathering + RGB color decontamination (un-premultiply white halo)
    const origRgb = new Uint8ClampedArray(data);
    const softMax = tol + 44;
    for (let pos = 0; pos < total; pos += 1) {
      const i = pos * 4;
      if (isBg[pos]) {
        data[i + 3] = 0;
        continue;
      }
      const x = pos % w;
      const y = (pos - x) / w;
      const touchesBg = (x > 0 && isBg[pos - 1])
        || (x + 1 < w && isBg[pos + 1])
        || (y > 0 && isBg[pos - w])
        || (y + 1 < h && isBg[pos + w]);

      const nearBg2 = !touchesBg && (
        (x > 1 && isBg[pos - 2])
        || (x + 2 < w && isBg[pos + 2])
        || (y > 1 && isBg[pos - w * 2])
        || (y + 2 < h && isBg[pos + w * 2])
        || (x > 0 && y > 0 && isBg[pos - w - 1])
        || (x + 1 < w && y > 0 && isBg[pos - w + 1])
        || (x > 0 && y + 1 < h && isBg[pos + w - 1])
        || (x + 1 < w && y + 1 < h && isBg[pos + w + 1])
      );

      if (touchesBg || nearBg2) {
        const { d, chroma, lum } = pixelBgMetrics(pos);
        let alphaRatio = 1;
        if (touchesBg && d < softMax) {
          const lower = tol * 0.55;
          alphaRatio = Math.max(0, Math.min(1, (d - lower) / Math.max(12, softMax - lower)));
          data[i + 3] = Math.round(data[i + 3] * alphaRatio);
        } else if (nearBg2 && isLightNeutralBg && chroma <= 34 && lum >= 195 && d < softMax) {
          alphaRatio = Math.max(0.25, Math.min(1, d / Math.max(12, softMax)));
          data[i + 3] = Math.round(data[i + 3] * alphaRatio);
        }

        // Decontaminate white background spill from boundary RGB so zero white halo shows on dark templates
        if (data[i + 3] > 0 && (alphaRatio < 0.98 || (isLightNeutralBg && lum >= 170 && chroma <= 58))) {
          let nr = 0; let ng = 0; let nb = 0; let nCnt = 0;
          for (let oy = -2; oy <= 2; oy += 1) {
            const ny = y + oy;
            if (ny < 0 || ny >= h) continue;
            for (let ox = -2; ox <= 2; ox += 1) {
              const nx = x + ox;
              if (nx < 0 || nx >= w || (ox === 0 && oy === 0)) continue;
              const nPos = ny * w + nx;
              if (!isBg[nPos] && distToBg[nPos] >= cleanupPx + 2) {
                const ni = nPos * 4;
                if (origRgb[ni + 3] >= 200) {
                  nr += origRgb[ni];
                  ng += origRgb[ni + 1];
                  nb += origRgb[ni + 2];
                  nCnt += 1;
                }
              }
            }
          }
          if (nCnt > 0) {
            const blend = touchesBg ? 0.72 : 0.42;
            const tr = nr / nCnt;
            const tg = ng / nCnt;
            const tb = nb / nCnt;
            data[i] = Math.round(origRgb[i] * (1 - blend) + tr * blend);
            data[i + 1] = Math.round(origRgb[i + 1] * (1 - blend) + tg * blend);
            data[i + 2] = Math.round(origRgb[i + 2] * (1 - blend) + tb * blend);
          } else if (alphaRatio < 0.98) {
            const effA = Math.max(0.32, alphaRatio);
            data[i] = Math.max(0, Math.min(255, Math.round((origRgb[i] - (1 - effA) * bgR) / effA)));
            data[i + 1] = Math.max(0, Math.min(255, Math.round((origRgb[i + 1] - (1 - effA) * bgG) / effA)));
            data[i + 2] = Math.max(0, Math.min(255, Math.round((origRgb[i + 2] - (1 - effA) * bgB) / effA)));
          }
        }
      }
    }
    wctx.putImageData(imgData, 0, 0);
  }

  // Auto-trim transparent bounds with small breathing margin
  let minX = w; let minY = h; let maxX = 0; let maxY = 0;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      if (data[(y * w + x) * 4 + 3] > 18) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX <= minX || maxY <= minY) {
    minX = 0; minY = 0; maxX = w - 1; maxY = h - 1;
  }
  const pad = 6;
  const cx = Math.max(0, minX - pad);
  const cy = Math.max(0, minY - pad);
  const cw = Math.min(w - cx, (maxX - minX + 1) + pad * 2);
  const ch = Math.min(h - cy, (maxY - minY + 1) + pad * 2);

  const outScale = Math.min(1, maxDim / Math.max(cw, ch));
  const outW = Math.max(32, Math.round(cw * outScale));
  const outH = Math.max(32, Math.round(ch * outScale));

  const out = document.createElement('canvas');
  out.width = outW;
  out.height = outH;
  const octx = out.getContext('2d');
  octx.imageSmoothingEnabled = true;
  octx.imageSmoothingQuality = 'high';
  octx.drawImage(work, cx, cy, cw, ch, 0, 0, outW, outH);

  // Compress to lightweight transparent WebP (fallback PNG if browser lacks WebP encode)
  let dataUrl = out.toDataURL('image/webp', 0.82);
  if (!dataUrl.startsWith('data:image/webp')) {
    dataUrl = out.toDataURL('image/png');
  }
  const approxKb = Math.max(1, Math.round(((dataUrl.length - dataUrl.indexOf(',') - 1) * 3) / 4 / 1024));
  return { dataUrl, width: outW, height: outH, sizeKb: approxKb };
}

function drawRoundedRectPath(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function drawCoverImg(ctx, img, x, y, w, h) {
  const sr = img.width / img.height;
  const dr = w / h;
  let sx = 0; let sy = 0; let sw = img.width; let sh = img.height;
  if (sr > dr) { sw = img.height * dr; sx = (img.width - sw) / 2; }
  else if (sr < dr) { sh = img.width / dr; sy = (img.height - sh) / 2; }
  ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
}

async function composeAndUploadShowcaseThumb(slug, meta = {}) {
  const bust = Date.now();
  const base = `templates/${encodeURIComponent(slug)}/assets`;
  const tryLoad = (file) => loadImageElement(`${base}/${file}?v=${bust}`).catch(() => null);
  const [heroImg, groomImg, brideImg, gal1Img, deco1Img, deco2Img] = await Promise.all([
    tryLoad('hero-bg.jpg'),
    tryLoad('groom.jpg'),
    tryLoad('bride.jpg'),
    tryLoad('gallery-1.jpg'),
    tryLoad('deco-1.webp'),
    tryLoad('deco-2.webp')
  ]);
  if (!heroImg && !groomImg && !gal1Img) return null;

  const W = 1200;
  const H = 900;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const primary = meta.primary_color || '#1f2937';
  const accent = meta.accent_color || '#d4af37';

  // Soft editorial gradient backdrop matching template palette
  const grad = ctx.createLinearGradient(0, 0, W, H);
  grad.addColorStop(0, '#f8f5ef');
  grad.addColorStop(0.5, '#f2ede3');
  grad.addColorStop(1, '#eae3d6');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  // Subtle accent radial glow
  const glow = ctx.createRadialGradient(W * 0.5, H * 0.48, 40, W * 0.5, H * 0.48, 520);
  glow.addColorStop(0, `${accent}33`);
  glow.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  const drawPhone = (px, py, pw, ph, tiltDeg, renderScreen) => {
    ctx.save();
    ctx.translate(px + pw / 2, py + ph / 2);
    ctx.rotate((tiltDeg * Math.PI) / 180);
    ctx.shadowColor = 'rgba(15, 23, 42, 0.24)';
    ctx.shadowBlur = 34;
    ctx.shadowOffsetY = 18;
    drawRoundedRectPath(ctx, -pw / 2, -ph / 2, pw, ph, 34);
    ctx.fillStyle = '#0f172a';
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.stroke();

    const inset = 10;
    const sx = -pw / 2 + inset;
    const sy = -ph / 2 + inset;
    const sw = pw - inset * 2;
    const sh = ph - inset * 2;
    drawRoundedRectPath(ctx, sx, sy, sw, sh, 26);
    ctx.save();
    ctx.clip();
    renderScreen(sx, sy, sw, sh);
    ctx.restore();
    ctx.restore();
  };

  // Left Phone: Inner Page / Couple Showcase (displays Page 2 top decoration)
  drawPhone(102, 130, 320, 650, -5, (sx, sy, sw, sh) => {
    ctx.fillStyle = primary;
    ctx.fillRect(sx, sy, sw, sh);
    if (groomImg) {
      drawCoverImg(ctx, groomImg, sx + 18, sy + 56, sw - 36, 250);
    }
    if (brideImg) {
      drawCoverImg(ctx, brideImg, sx + 18, sy + 324, sw - 36, 250);
    }
    if (deco1Img) {
      ctx.drawImage(deco1Img, sx + 6, sy + 8, 86, 86);
      ctx.save();
      ctx.translate(sx + sw - 6, sy + 8);
      ctx.scale(-1, 1);
      ctx.drawImage(deco1Img, 0, 0, 86, 86);
      ctx.restore();
    }
    ctx.fillStyle = accent;
    ctx.font = '700 18px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.fillText((meta.category || 'Undangan Digital').toUpperCase(), sx + sw / 2, sy + 36);
  });

  // Right Phone: Gallery & Event Detail Showcase
  drawPhone(778, 130, 320, 650, 5, (sx, sy, sw, sh) => {
    ctx.fillStyle = primary;
    ctx.fillRect(sx, sy, sw, sh);
    if (gal1Img) {
      drawCoverImg(ctx, gal1Img, sx + 18, sy + 64, sw - 36, 240);
    }
    // Event card preview block
    drawRoundedRectPath(ctx, sx + 22, sy + 332, sw - 44, 240, 18);
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fill();
    ctx.strokeStyle = accent;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 20px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.fillText('Rangkaian Acara', sx + sw / 2, sy + 392);
    ctx.fillStyle = accent;
    ctx.font = '600 14px sans-serif';
    ctx.fillText('RSVP · Lokasi · Galeri · Amplop', sx + sw / 2, sy + 432);
    if (deco2Img) {
      ctx.drawImage(deco2Img, sx + 10, sy + sh - 110, 88, 88);
      ctx.save();
      ctx.translate(sx + sw - 10, sy + sh - 110);
      ctx.scale(-1, 1);
      ctx.drawImage(deco2Img, 0, 0, 88, 88);
      ctx.restore();
    }
  });

  // Center Hero Phone (Page 1: clean Nano Banana hero-bg.jpg without floating decoration overlap)
  drawPhone(410, 74, 380, 756, 0, (sx, sy, sw, sh) => {
    ctx.fillStyle = primary;
    ctx.fillRect(sx, sy, sw, sh);
    if (heroImg) {
      drawCoverImg(ctx, heroImg, sx, sy, sw, sh);
      const ov = ctx.createLinearGradient(sx, sy, sx, sy + sh);
      ov.addColorStop(0, 'rgba(12,16,24,0.34)');
      ov.addColorStop(0.55, 'rgba(12,16,24,0.22)');
      ov.addColorStop(1, 'rgba(12,16,24,0.74)');
      ctx.fillStyle = ov;
      ctx.fillRect(sx, sy, sw, sh);
    }
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.font = '700 14px sans-serif';
    ctx.fillText((meta.category || 'ASAKISAH.ID').toUpperCase(), sx + sw / 2, sy + sh - 186);
    ctx.font = '700 32px Georgia, serif';
    const title = String(meta.name || slug).slice(0, 24);
    ctx.fillText(title, sx + sw / 2, sy + sh - 142);

    // CTA pill button
    drawRoundedRectPath(ctx, sx + sw / 2 - 92, sy + sh - 96, 184, 44, 22);
    ctx.fillStyle = accent;
    ctx.fill();
    ctx.fillStyle = '#111827';
    ctx.font = '700 15px sans-serif';
    ctx.fillText('Buka Undangan →', sx + sw / 2, sy + sh - 69);
  });

  const imageDataUrl = canvas.toDataURL('image/jpeg', 0.85);
  return api(`/master/template-assets/${encodeURIComponent(slug)}/upload`, {
    method: 'POST',
    body: JSON.stringify({ slotFile: 'showcase-thumb.jpg', imageDataUrl })
  });
}

function showAssetAuditFeedback(message, isError = false) {
  const el = $('#asset-audit-feedback');
  if (!el) return;
  el.textContent = message;
  el.style.color = isError ? '#b91c1c' : '#15803d';
  el.classList.remove('hidden');
  clearTimeout(showAssetAuditFeedback._timer);
  showAssetAuditFeedback._timer = setTimeout(() => el.classList.add('hidden'), 6000);
}

async function loadMasterAssetsAudit() {
  const data = await api('/master/template-assets-audit');
  state.templateAssetsAudit = data;
  renderMasterAssetsAudit();
}

function renderMasterAssetsAudit() {
  const report = state.templateAssetsAudit;
  const summary = report?.summary || { total_templates: 0, modern_templates: 0, needs_fix_count: 0, ready_count: 0, pending_slots_count: 0 };
  const badge = $('#nav-asset-badge');
  if (badge) {
    const count = Number(summary.needs_fix_count || 0);
    badge.textContent = String(count);
    badge.classList.toggle('hidden', count === 0);
    badge.classList.toggle('is-zero', count === 0);
  }
  if (!$('#master-assets-list')) return;

  $('#asset-stat-total').textContent = summary.total_templates || 0;
  $('#asset-stat-modern-caption').textContent = `${summary.modern_templates || 0} modern · ${summary.decorations_ready_templates || 0} ada dekorasi`;
  $('#asset-stat-needs-fix').textContent = summary.needs_fix_count || 0;
  $('#asset-stat-pending-slots').textContent = summary.pending_slots_count || 0;
  $('#asset-stat-ready').textContent = summary.ready_count || 0;

  const search = ($('#asset-audit-search')?.value || '').trim().toLowerCase();
  const filter = $('#asset-audit-filter')?.value || 'modern';
  const allTemplates = report?.templates || [];
  const filtered = allTemplates.filter((item) => {
    if (search && !`${item.name} ${item.slug} ${item.category}`.toLowerCase().includes(search)) return false;
    if (filter === 'modern') return item.architecture === 'modern';
    if (filter === 'needs_fix') return item.overall_status === 'needs_fix';
    if (filter === 'needs_deco') return Number(item.decorations_ready_count || 0) < 2;
    if (filter === 'has_deco') return Number(item.decorations_ready_count || 0) > 0;
    if (filter === 'has_pack') return item.architecture === 'modern' && item.pack_reused_count > 0;
    if (filter === 'complete') return item.architecture === 'modern' && item.overall_status === 'complete';
    return true;
  });

  if (!filtered.length) {
    $('#master-assets-list').innerHTML = `<article class="panel"><p class="muted" style="margin:0">${filter === 'needs_fix' ? 'Semua template sudah memiliki foto siap pakai — belum ada placeholder yang menunggu perbaikan.' : 'Tidak ada template yang cocok dengan filter ini.'}</p></article>`;
    return;
  }

  const slotStatusMeta = {
    placeholder: { label: 'Placeholder · Perlu Ganti', cls: 'is-placeholder' },
    missing: { label: 'File Hilang', cls: 'is-missing' },
    optional_empty: { label: 'Dekorasi · Belum Upload', cls: 'is-optional' },
    pack_reused: { label: 'Asset Pack', cls: 'is-pack' },
    custom_ready: { label: 'Unik · Siap', cls: 'is-ready' }
  };

  $('#master-assets-list').innerHTML = filtered.map((item) => {
    const isNeedsFix = item.overall_status === 'needs_fix';
    const previewHref = `templates/${encodeURIComponent(item.slug)}/index.html`;
    const decoCount = Number(item.decorations_ready_count || 0);
    const renderSlotCards = (slots) => slots.map((slot) => {
      const st = slotStatusMeta[slot.status] || slotStatusMeta.custom_ready;
      const isPlaceholderOrMissing = slot.status === 'placeholder' || slot.status === 'missing';
      const isDeco = Boolean(slot.is_decoration);
      return `
        <div class="asset-slot-card ${st.cls} ${isDeco ? 'is-decoration' : ''}">
          <div class="asset-slot-preview ${isDeco ? 'is-checkerboard' : ''}">
            ${slot.current_url
              ? `<img src="${escapeHtml(slot.current_url)}" alt="${escapeHtml(item.name)} - ${escapeHtml(slot.label)}" loading="lazy" />`
              : `<div class="asset-slot-missing-box" style="${isDeco ? 'color:#4338ca' : ''}">${isDeco ? 'Belum ada dekorasi melayang' : 'File foto belum ada'}</div>`}
            <span class="asset-status-tag ${st.cls}">${st.label}</span>
            <span class="asset-size-tag">${isDeco ? 'Auto Remove BG · WebP' : `${slot.target_width}×${slot.target_height} · ${slot.aspect_ratio}`}</span>
          </div>
          <div class="asset-slot-meta">
            <strong>${escapeHtml(slot.label)}</strong>
            <code>${escapeHtml(slot.file)}${slot.file_size_kb ? ` · ${slot.file_size_kb} KB` : ''}</code>
          </div>
          ${slot.status === 'placeholder' && slot.source_fallback
            ? `<p class="asset-fallback-note">Sementara memakai: ${escapeHtml(slot.source_fallback)}${slot.reason ? ` (${escapeHtml(slot.reason)})` : ''}</p>`
            : ''}
          <label style="display:grid;gap:.25rem;margin:0">
            <small style="font-size:.7rem;font-weight:700;color:${isDeco ? '#4338ca' : '#475569'}">${isDeco ? 'Prompt Gemini Nano Banana 3 (Dekorasi Melayang):' : `Referensi Prompt Nano Banana (${slot.aspect_ratio}):`}</small>
            <textarea class="asset-prompt-box" readonly>${escapeHtml(slot.prompt)}</textarea>
          </label>
          <div class="asset-slot-actions">
            <button type="button" class="secondary-button" data-copy-asset-prompt data-slug="${escapeHtml(item.slug)}" data-slot="${escapeHtml(slot.file)}">Salin Prompt</button>
            ${can('templates.manage') ? `
              <button type="button" class="primary-action" data-upload-asset-slot data-slug="${escapeHtml(item.slug)}" data-slot="${escapeHtml(slot.file)}" data-w="${slot.target_width}" data-h="${slot.target_height}" data-is-deco="${isDeco ? '1' : '0'}">${isDeco ? 'Upload + Auto Remove BG' : 'Upload & Ganti'}</button>
              ${isDeco && (slot.current_url || slot.status === 'custom_ready') ? `<button type="button" class="table-action danger-action" data-delete-asset-slot data-slug="${escapeHtml(item.slug)}" data-slot="${escapeHtml(slot.file)}" data-label="${escapeHtml(slot.label)}">🗑 Hapus Dekorasi</button>` : ''}
              ${!isDeco ? `<button type="button" class="table-action" data-toggle-asset-status data-slug="${escapeHtml(item.slug)}" data-slot="${escapeHtml(slot.file)}" data-next-status="${isPlaceholderOrMissing ? 'custom_ready' : 'placeholder'}">${isPlaceholderOrMissing ? 'Tandai Oke' : 'Tandai Perlu Ganti'}</button>` : ''}
            ` : ''}
          </div>
        </div>
      `;
    }).join('');

    return `
      <article class="asset-audit-card ${isNeedsFix ? 'needs-fix' : ''}" data-audit-template="${escapeHtml(item.slug)}">
        <div class="asset-audit-head">
          <div class="asset-audit-title">
            <span class="asset-color-dot" style="background:linear-gradient(135deg,${escapeHtml(item.primary_color)},${escapeHtml(item.accent_color)})"></span>
            <div>
              <h3>${item.queue_index ? `#${item.queue_index} · ` : ''}${escapeHtml(item.name)}</h3>
              <small>${escapeHtml(item.slug)} · ${escapeHtml(item.category)}${item.architecture === 'legacy' ? ' · Legacy' : ` · Unik: ${item.custom_ready_count}/5 · Asset Pack: ${item.pack_reused_count}`} · Dekorasi: ${decoCount}/2</small>
            </div>
          </div>
          <div style="display:flex;gap:.5rem;align-items:center;flex-wrap:wrap">
            ${isNeedsFix
              ? `<span class="template-placeholder-badge">Perlu Ganti ${item.pending_count} Foto</span>`
              : `<span class="status-pill active">${item.architecture === 'legacy' ? 'Legacy Aktif' : 'Semua Foto Siap'}</span>`}
            ${can('templates.manage') && item.architecture === 'modern'
              ? `<button type="button" class="secondary-button" data-refresh-placeholder-thumb="${escapeHtml(item.slug)}" style="font-size:.76rem;padding:.38rem .68rem">🔄 Perbarui Placeholder</button>`
              : ''}
            <a class="table-action template-preview-link" href="${previewHref}" target="_blank" rel="noopener">Preview Template ↗</a>
          </div>
        </div>
        <div class="asset-slots-grid">
          ${renderSlotCards(item.slots || [])}
        </div>
      </article>
    `;
  }).join('');
}

let pendingAssetUploadTarget = null;
let decoModalState = null;
let decoRenderSeq = 0;

const DECO_EDGE_LABELS = ['0 px (Mati)', '1 px (Halus)', '2 px (Kuat)', '3 px (Maksimal)'];

async function rerenderDecorationModalPreview() {
  if (!decoModalState?.sourceImg) return;
  const seq = ++decoRenderSeq;
  const removeBg = Boolean($('#deco-bg-enable')?.checked);
  const removeInterior = Boolean($('#deco-bg-interior')?.checked);
  const tolerance = Number($('#deco-bg-tolerance')?.value || 44);
  const edgeCleanup = Number($('#deco-bg-edge')?.value || 1);
  if ($('#deco-bg-tol-val')) $('#deco-bg-tol-val').textContent = String(tolerance);
  if ($('#deco-bg-edge-val')) $('#deco-bg-edge-val').textContent = DECO_EDGE_LABELS[edgeCleanup] || `${edgeCleanup} px`;
  if ($('#deco-bg-size-info')) $('#deco-bg-size-info').textContent = 'Menghapus latar & mengompresi WebP...';
  const result = await processDecorationImageAutoBgRemove(decoModalState.sourceImg, {
    removeBg,
    tolerance,
    removeInterior,
    edgeCleanup,
    maxDim: 640
  });
  if (seq !== decoRenderSeq || !decoModalState) return;
  decoModalState.processed = result;
  if ($('#deco-bg-preview-img')) $('#deco-bg-preview-img').src = result.dataUrl;
  if ($('#deco-bg-size-info')) {
    $('#deco-bg-size-info').textContent = `Hasil: ${result.width}×${result.height} px · ${result.sizeKb} KB (ringan & transparan)`;
  }
}

async function openDecorationBgRemoverModal(file, target) {
  const reader = new FileReader();
  const dataUrl = await new Promise((resolve, reject) => {
    reader.onerror = () => reject(new Error('Gagal membaca file dekorasi.'));
    reader.onload = () => resolve(reader.result);
    reader.readAsDataURL(file);
  });
  const sourceImg = await loadImageElement(dataUrl);
  decoModalState = { ...target, sourceImg, processed: null };
  if ($('#deco-bg-modal-title')) $('#deco-bg-modal-title').textContent = `Dekorasi Melayang Halaman 2 · ${target.slug}/${target.slotFile}`;
  if ($('#deco-bg-enable')) $('#deco-bg-enable').checked = true;
  if ($('#deco-bg-interior')) $('#deco-bg-interior').checked = true;
  if ($('#deco-bg-tolerance')) $('#deco-bg-tolerance').value = '44';
  if ($('#deco-bg-edge')) $('#deco-bg-edge').value = '1';
  $('#deco-bg-modal-backdrop')?.classList.remove('hidden');
  await rerenderDecorationModalPreview();
}

function closeDecorationBgRemoverModal() {
  decoModalState = null;
  $('#deco-bg-modal-backdrop')?.classList.add('hidden');
}

document.addEventListener('input', (event) => {
  if (event.target.id === 'asset-audit-search') renderMasterAssetsAudit();
  if (event.target.id === 'deco-bg-tolerance' || event.target.id === 'deco-bg-edge') {
    rerenderDecorationModalPreview().catch(() => {});
  }
});

document.addEventListener('change', async (event) => {
  if (event.target.id === 'asset-audit-filter') {
    renderMasterAssetsAudit();
    return;
  }
  if (event.target.id === 'deco-bg-enable' || event.target.id === 'deco-bg-interior') {
    rerenderDecorationModalPreview().catch(() => {});
    return;
  }
  if (event.target.id === 'master-asset-file-input') {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !pendingAssetUploadTarget) return;
    const target = pendingAssetUploadTarget;
    pendingAssetUploadTarget = null;
    if (target.isDecoration) {
      try {
        await openDecorationBgRemoverModal(file, target);
      } catch (error) {
        showAssetAuditFeedback(error.message || 'Gagal membuka editor Auto Remove BG.', true);
      }
      return;
    }
    const { slug, slotFile, targetWidth, targetHeight } = target;
    try {
      showAssetAuditFeedback(`Memproses & menyesuaikan ukuran ${slotFile} ke ${targetWidth}×${targetHeight} px...`);
      const imageDataUrl = await normalizeImageToExactDimensions(file, targetWidth, targetHeight);
      const res = await api(`/master/template-assets/${encodeURIComponent(slug)}/upload`, {
        method: 'POST',
        body: JSON.stringify({ slotFile, imageDataUrl })
      });
      // Auto-regenerate showcase-thumb.jpg so catalog & storefront placeholders stay fresh automatically!
      const tplMeta = (state.templateAssetsAudit?.templates || []).find((t) => t.slug === slug) || {};
      showAssetAuditFeedback(`${slotFile} tersimpan — memperbarui placeholder katalog otomatis...`);
      await composeAndUploadShowcaseThumb(slug, tplMeta).catch(() => null);
      showAssetAuditFeedback(res.message || `Foto ${slotFile} berhasil diganti & placeholder katalog otomatis diperbarui!`);
      await Promise.all([
        loadMasterAssetsAudit(),
        api('/invitation-templates').then((data) => { state.templates = data.templates; renderInvitationTemplates(); }).catch(() => {})
      ]);
    } catch (error) {
      showAssetAuditFeedback(error.message || 'Gagal mengunggah foto pengganti.', true);
    }
  }
});

document.addEventListener('click', async (event) => {
  const stageBgBtn = event.target.closest('[data-deco-stage-bg]');
  if (stageBgBtn) {
    const mode = stageBgBtn.dataset.decoStageBg;
    const stage = $('#deco-bg-preview-stage');
    if (stage) {
      stage.classList.toggle('is-checkerboard-dark', mode === 'dark');
      stage.classList.toggle('is-checkerboard', mode !== 'dark');
    }
    document.querySelectorAll('[data-deco-stage-bg]').forEach((b) => {
      b.classList.toggle('is-active', b === stageBgBtn);
    });
    return;
  }

  if (event.target.id === 'deco-bg-close-btn' || event.target.id === 'deco-bg-cancel-btn') {
    closeDecorationBgRemoverModal();
    return;
  }

  if (event.target.id === 'deco-bg-confirm-btn') {
    if (!decoModalState?.processed) return;
    const btn = event.target;
    const { slug, slotFile, processed } = decoModalState;
    btn.disabled = true;
    btn.textContent = 'Mengunggah WebP...';
    try {
      await api(`/master/template-assets/${encodeURIComponent(slug)}/upload`, {
        method: 'POST',
        body: JSON.stringify({ slotFile, imageDataUrl: processed.dataUrl })
      });
      const tplMeta = (state.templateAssetsAudit?.templates || []).find((t) => t.slug === slug) || {};
      closeDecorationBgRemoverModal();
      showAssetAuditFeedback(`Dekorasi ${slotFile} (${processed.sizeKb} KB WebP) terunggah — memperbarui placeholder otomatis...`);
      if (tplMeta.architecture === 'modern') {
        await composeAndUploadShowcaseThumb(slug, tplMeta).catch(() => null);
      }
      showAssetAuditFeedback(`Dekorasi melayang ${slotFile} (${processed.sizeKb} KB WebP) aktif di Halaman 2 & placeholder diperbarui!`);
      await Promise.all([
        loadMasterAssetsAudit(),
        api('/invitation-templates').then((data) => { state.templates = data.templates; renderInvitationTemplates(); }).catch(() => {})
      ]);
    } catch (error) {
      showAssetAuditFeedback(error.message || 'Gagal mengunggah dekorasi.', true);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Upload Dekorasi Terkompresi →';
    }
    return;
  }

  if (event.target.id === 'sync-stale-placeholders-btn') {
    const btn = event.target;
    const allModern = (state.templateAssetsAudit?.templates || []).filter((t) => t.architecture === 'modern');
    const staleList = allModern.filter((t) => t.placeholder_stale);
    const targets = staleList.length ? staleList : allModern.slice(0, 12);
    if (!targets.length) {
      showAssetAuditFeedback('Tidak ada template modern yang perlu disinkronkan.');
      return;
    }
    const orig = btn.textContent;
    btn.disabled = true;
    try {
      let done = 0;
      for (const item of targets) {
        btn.textContent = `Memperbarui ${done + 1}/${targets.length}...`;
        showAssetAuditFeedback(`Memperbarui placeholder ${item.name} (${done + 1}/${targets.length})...`);
        await composeAndUploadShowcaseThumb(item.slug, item).catch(() => null);
        done += 1;
      }
      showAssetAuditFeedback(`Selesai! ${done} placeholder showcase berhasil diperbarui ke versi terbaru.`);
      await Promise.all([
        loadMasterAssetsAudit(),
        api('/invitation-templates').then((data) => { state.templates = data.templates; renderInvitationTemplates(); }).catch(() => {})
      ]);
    } catch (error) {
      showAssetAuditFeedback(error.message || 'Gagal menyinkronkan placeholder.', true);
    } finally {
      btn.disabled = false;
      btn.textContent = orig;
    }
    return;
  }

  const refreshThumbBtn = event.target.closest('[data-refresh-placeholder-thumb]');
  if (refreshThumbBtn) {
    const slug = refreshThumbBtn.dataset.refreshPlaceholderThumb;
    const tplMeta = (state.templateAssetsAudit?.templates || []).find((t) => t.slug === slug) || {};
    const orig = refreshThumbBtn.textContent;
    refreshThumbBtn.disabled = true;
    refreshThumbBtn.textContent = 'Memperbarui...';
    try {
      await composeAndUploadShowcaseThumb(slug, tplMeta);
      showAssetAuditFeedback(`Placeholder showcase untuk ${slug} berhasil diperbarui!`);
      await Promise.all([
        loadMasterAssetsAudit(),
        api('/invitation-templates').then((data) => { state.templates = data.templates; renderInvitationTemplates(); }).catch(() => {})
      ]);
    } catch (error) {
      showAssetAuditFeedback(error.message || 'Gagal memperbarui placeholder.', true);
    } finally {
      refreshThumbBtn.disabled = false;
      refreshThumbBtn.textContent = orig;
    }
    return;
  }

  const jumpBtn = event.target.closest('[data-jump-asset-audit]');
  if (jumpBtn) {
    const slug = jumpBtn.dataset.jumpAssetAudit;
    showView('master-assets');
    if ($('#asset-audit-search')) $('#asset-audit-search').value = slug;
    if ($('#asset-audit-filter')) $('#asset-audit-filter').value = 'all';
    renderMasterAssetsAudit();
    return;
  }

  if (event.target.id === 'refresh-assets-audit-btn') {
    try {
      showAssetAuditFeedback('Memindai ulang seluruh folder template...');
      await loadMasterAssetsAudit();
      showAssetAuditFeedback('Audit foto & dekorasi Nano Banana diperbarui.');
    } catch (error) {
      showAssetAuditFeedback(error.message || 'Gagal memuat audit.', true);
    }
    return;
  }

  const copyBtn = event.target.closest('[data-copy-asset-prompt]');
  if (copyBtn) {
    const card = copyBtn.closest('.asset-slot-card');
    const promptText = card?.querySelector('.asset-prompt-box')?.value || '';
    if (!promptText) return;
    try {
      await navigator.clipboard.writeText(promptText);
      const orig = copyBtn.textContent;
      copyBtn.textContent = 'Tersalin ✓';
      setTimeout(() => { copyBtn.textContent = orig; }, 1600);
      showAssetAuditFeedback(`Prompt untuk ${copyBtn.dataset.slug}/${copyBtn.dataset.slot} disalin ke clipboard.`);
    } catch {
      showAssetAuditFeedback('Salin manual dari kotak prompt di atas.', true);
    }
    return;
  }

  const uploadBtn = event.target.closest('[data-upload-asset-slot]');
  if (uploadBtn) {
    pendingAssetUploadTarget = {
      slug: uploadBtn.dataset.slug,
      slotFile: uploadBtn.dataset.slot,
      targetWidth: Number(uploadBtn.dataset.w) || 1080,
      targetHeight: Number(uploadBtn.dataset.h) || 1920,
      isDecoration: uploadBtn.dataset.isDeco === '1'
    };
    $('#master-asset-file-input')?.click();
    return;
  }

  const deleteDecoBtn = event.target.closest('[data-delete-asset-slot]');
  if (deleteDecoBtn) {
    const slug = deleteDecoBtn.dataset.slug;
    const slotFile = deleteDecoBtn.dataset.slot;
    const label = deleteDecoBtn.dataset.label || slotFile;
    if (!window.confirm(`Hapus ${label} (${slotFile}) dari template ${slug}?`)) return;
    const orig = deleteDecoBtn.textContent;
    deleteDecoBtn.disabled = true;
    deleteDecoBtn.textContent = 'Menghapus...';
    try {
      const res = await api(`/master/template-assets/${encodeURIComponent(slug)}/${encodeURIComponent(slotFile)}`, {
        method: 'DELETE'
      });
      const tplMeta = (state.templateAssetsAudit?.templates || []).find((t) => t.slug === slug) || {};
      if (tplMeta.architecture === 'modern') {
        showAssetAuditFeedback(`Dekorasi ${slotFile} dihapus — memperbarui placeholder otomatis...`);
        await composeAndUploadShowcaseThumb(slug, tplMeta).catch(() => null);
      }
      showAssetAuditFeedback(res.message || `Dekorasi ${slotFile} berhasil dihapus dari template ${slug}.`);
      await Promise.all([
        loadMasterAssetsAudit(),
        api('/invitation-templates').then((data) => { state.templates = data.templates; renderInvitationTemplates(); }).catch(() => {})
      ]);
    } catch (error) {
      showAssetAuditFeedback(error.message || 'Gagal menghapus dekorasi.', true);
    } finally {
      deleteDecoBtn.disabled = false;
      deleteDecoBtn.textContent = orig;
    }
    return;
  }

  const toggleBtn = event.target.closest('[data-toggle-asset-status]');
  if (toggleBtn) {
    const slug = toggleBtn.dataset.slug;
    const slotFile = toggleBtn.dataset.slot;
    const nextStatus = toggleBtn.dataset.nextStatus;
    try {
      await api(`/master/template-assets/${encodeURIComponent(slug)}/mark`, {
        method: 'PATCH',
        body: JSON.stringify({ slotFile, status: nextStatus })
      });
      await Promise.all([
        loadMasterAssetsAudit(),
        api('/invitation-templates').then((data) => { state.templates = data.templates; renderInvitationTemplates(); }).catch(() => {})
      ]);
      showAssetAuditFeedback(`Status ${slug}/${slotFile} diubah ke ${nextStatus === 'placeholder' ? 'Perlu Ganti Foto' : 'Sudah Oke'}.`);
    } catch (error) {
      showAssetAuditFeedback(error.message || 'Gagal mengubah status foto.', true);
    }
  }
});

function ensureSellerRevenueUI() {
  if (!$('#seller-login-password')) {
    $('#seller-email').closest('label').insertAdjacentHTML('afterend', '<label>Password login seller<input id="seller-login-password" type="password" minlength="8" placeholder="Minimal 8 karakter" /><small id="seller-login-password-help">Wajib saat membuat seller baru.</small></label>');
  }
  if (!$('#seller-revenue-amount')) {
    $('#seller-billing-amount').closest('label').insertAdjacentHTML('afterend', '<label>Target / Pendapatan tercatat (IDR)<input id="seller-revenue-amount" type="number" min="0" value="0" required placeholder="15000000" /></label>');
  }
  if (!$('#seller-preview-view')) {
    $('#sellers-view').insertAdjacentHTML('afterend', '<section id="seller-preview-view" class="view-section hidden"><div class="section-heading"><div><p class="eyebrow">Seller dashboard preview</p><h2 id="seller-preview-name">Seller</h2><p id="seller-preview-domain" class="muted"></p></div><button id="back-to-sellers" class="secondary-button">← Kembali ke Seller Management</button></div><div class="stats"><article><p>Pendapatan seller</p><strong id="preview-revenue">—</strong><span>Nilai pendapatan tercatat</span></article><article><p>Proyek klien</p><strong id="preview-project-revenue">—</strong><span>Nilai total proyek klien</span></article><article><p>Klien</p><strong id="preview-client-count">—</strong><span id="preview-deadlines">Deadline dekat: —</span></article></div><div class="panels"><article class="panel"><div class="panel-title"><h2>Klien seller</h2><span>Proyek terbaru</span></div><ul id="preview-clients" class="activity-list"></ul></article><article class="panel"><div class="panel-title"><h2>Invoice seller</h2><span>Riwayat tagihan</span></div><ul id="preview-invoices" class="activity-list"></ul></article></div></section>');
  }
}

function ensureSellerLockUI() {
  if ($('#seller-locked-view')) return;
  $('#seller-overview-view').insertAdjacentHTML('afterend', `
    <section id="seller-locked-view" class="view-section hidden">
      <article class="seller-lock-panel">
        <p class="eyebrow">Akses sementara dinonaktifkan</p>
        <h2>Perpanjangan layanan via QRIS</h2>
        <p id="seller-lock-expiry" class="seller-lock-expiry"></p>
        <p id="seller-lock-message" class="muted"></p>
        <div id="seller-lock-actions" style="display:flex;gap:.65rem;flex-wrap:wrap;justify-content:center;margin:1.1rem 0">
          <button type="button" class="accent-button" data-pay-seller-sub="monthly">Perpanjang Bulanan (Rp150.000 · QRIS) →</button>
          <button type="button" class="secondary-button" data-pay-seller-sub="yearly">Perpanjang Tahunan (Rp1.200.000 · QRIS) →</button>
        </div>
        <div class="seller-lock-note">Setelah pembayaran QRIS Anda terverifikasi lunas, seluruh fitur partner otomatis aktif kembali.</div>
      </article>
    </section>
  `);
}

function ensureMasterSubPaymentsUI() {
  if ($('#master-sub-payments-panel')) return;
  $('#sellers-view')?.insertAdjacentHTML('beforeend', `
    <article id="master-sub-payments-panel" class="panel table-panel" style="margin-top:1.25rem">
      <div class="panel-title">
        <div>
          <h2>Pembayaran Langganan Partner via QRIS</h2>
          <span id="master-qris-status-note">Memuat status konfigurasi QRIS Gateway…</span>
        </div>
        <span id="master-sub-payments-total">— transaksi</span>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Referensi</th><th>Partner</th><th>Paket</th><th>Nominal</th><th>Status</th><th></th></tr></thead>
          <tbody id="master-sub-payments-table"></tbody>
        </table>
      </div>
    </article>
  `);
}

function renderMasterSubscriptionPayments(data) {
  ensureMasterSubPaymentsUI();
  const list = data?.payments || [];
  const cfg = data?.qris_config_status || {};
  $('#master-sub-payments-total').textContent = `${list.length} transaksi`;
  $('#master-qris-status-note').textContent = cfg.create_endpoint_configured
    ? `QRIS Gateway aktif (${cfg.provider}) · Webhook Secret: ${cfg.webhook_secret_configured ? 'Terpasang' : 'Belum diatur'}`
    : cfg.static_fallback_configured
      ? 'Mode Fallback QRIS Statis Dinamis aktif — ganti QRIS_CREATE_ENDPOINT di backend/.env saat gateway siap.'
      : 'QRIS_CREATE_ENDPOINT belum diisi di backend/.env (transaksi tercatat & bisa dikonfirmasi manual di sini).';
  $('#master-sub-payments-table').innerHTML = list.length ? list.map((p) => {
    const discountNote = Number(p.discount_amount || 0) > 0
      ? `<small style="color:#14734c">Diskon -${money(p.discount_amount, p.currency)} (${escapeHtml(p.referral_code_used || 'REF')})</small>`
      : '';
    return `
    <tr>
      <td><strong>${escapeHtml(p.payment_ref)}</strong><small>${dateText(p.created_at, true)}</small></td>
      <td><strong>${escapeHtml(p.seller_name)}</strong><small>${escapeHtml(partnerTypeLabel(p.partner_type))} · ${escapeHtml(p.seller_code)}</small></td>
      <td>${escapeHtml(planLabel(p.plan_code))}</td>
      <td><strong>${money(p.amount, p.currency)}</strong>${discountNote}</td>
      <td><span class="status-pill ${p.status === 'paid' ? 'active' : 'disabled'}">${escapeHtml(p.status)}</span></td>
      <td>
        ${p.status === 'pending' && can('seller_invoices.manage') ? `<button type="button" class="table-action lime-action" data-confirm-sub-payment="${p.id}">Konfirmasi Lunas</button>` : ''}
      </td>
    </tr>
  `;
  }).join('') : '<tr><td colspan="6" class="muted">Belum ada transaksi langganan QRIS partner.</td></tr>';
}

function showSellerDashboard(data) {
  const { seller, stats, clients, invoices } = data;
  document.querySelectorAll('.view-section').forEach((section) => section.classList.add('hidden'));
  $('#seller-preview-view').classList.remove('hidden');
  $('#seller-preview-name').textContent = seller.seller_name;
  $('#seller-preview-domain').textContent = `${partnerTypeLabel(seller.partner_type)} · ${seller.partner_type === 'mitra_wo' ? 'Tanpa Landing Page' : seller.seller_domain} · ${seller.seller_email}`;
  $('#preview-revenue').textContent = money(seller.revenue_amount, seller.billing_currency);
  $('#preview-project-revenue').textContent = money(stats.project_revenue, seller.billing_currency);
  $('#preview-client-count').textContent = stats.clients;
  $('#preview-deadlines').textContent = `Deadline dekat: ${stats.upcoming_deadlines}`;
  $('#preview-clients').innerHTML = clients.length
    ? clients.map((c) => `<li><div><strong>${escapeHtml(c.company_name)}</strong><small>${escapeHtml(c.project_name)} · ${dateText(c.deadline)}</small></div><span>${money(c.revenue, c.currency)}</span></li>`).join('')
    : '<li class="muted">Belum ada klien yang terhubung ke partner ini.</li>';
  $('#preview-invoices').innerHTML = invoices.length
    ? invoices.map((i) => `<li><div><strong>${escapeHtml(i.invoice_number)}</strong><small>${dateText(i.issued_at, true)} · jatuh tempo ${dateText(i.due_date)}</small></div><span class="status-pill ${i.status === 'paid' ? 'active' : 'disabled'}">${escapeHtml(statusText(i.status))}</span></li>`).join('')
    : '<li class="muted">Belum ada invoice.</li>';
}

function renderSellers() {
  const woCount = state.sellers.filter((s) => s.partner_type === 'mitra_wo').length;
  const resCount = state.sellers.length - woCount;
  $('#seller-total').textContent = `${state.sellers.length} partner (${resCount} Reseller · ${woCount} Mitra WO)`;
  $('#sellers-table').innerHTML = state.sellers.map((seller) => {
    const wo = seller.partner_type === 'mitra_wo';
    const refBadge = seller.referred_code_used ? ` · Ref: ${escapeHtml(seller.referred_code_used)}` : '';
    return `
    <tr>
      <td>
        <strong>${escapeHtml(seller.seller_name)}</strong>
        <span class="status-pill ${wo ? 'disabled' : 'active'}" style="margin-left:.35rem;font-size:.66rem">${wo ? 'Mitra WO' : 'Reseller'}</span>
        <small>${escapeHtml(seller.seller_id)} · ${escapeHtml(seller.seller_email)}${refBadge}</small>
      </td>
      <td>${wo ? '<span class="muted">Tanpa Landing Page (WO)</span>' : escapeHtml(seller.seller_domain)}<small>${seller.client_count || 0} klien · ${seller.published_count || 0} publik · Omzet ${money(seller.realized_client_revenue || 0)}</small></td>
      <td>${dateText(seller.expiry_date)}<small>Terdaftar ${dateText(seller.registered_on)}</small></td>
      <td>${money(seller.billing_amount, seller.billing_currency)}<small>${seller.billing_cycle === 'monthly' ? 'Bulanan' : 'Tahunan'}</small></td>
      <td><span class="status-pill ${seller.effective_status === 'active' ? 'active' : 'disabled'}">${escapeHtml(statusText(seller.effective_status))}</span></td>
      <td>
        <button class="table-action" data-open-seller="${seller.id}">Buka</button>
        ${!wo ? `<a class="table-action template-preview-link" data-storefront-seller="${escapeHtml(seller.seller_domain)}" href="${escapeHtml(buildStorefrontUrl(seller.seller_domain))}" target="_blank" rel="noopener">Etalase ↗</a>` : ''}
        ${can('seller_invoices.manage') ? ` <button class="table-action" data-generate-seller-invoice="${seller.id}">Invoice</button>${seller.effective_status === 'expired' && seller.open_invoice_id ? ` <button class="table-action lime-action" data-confirm-seller-payment="${seller.open_invoice_id}">Konfirmasi bayar</button>` : ''}` : ''}
        ${can('sellers.manage') ? ` <button class="table-action" data-edit-seller="${seller.id}">Edit</button> <button class="table-action danger-action" data-delete-seller="${seller.id}">Hapus</button>` : ''}
      </td>
    </tr>
  `;
  }).join('') || '<tr><td colspan="6" class="muted">Belum ada partner Reseller atau Mitra WO.</td></tr>';

  if (!isLocalFrontendHost()) {
    $('#sellers-table').querySelectorAll('a[data-storefront-seller]').forEach((link) => {
      const domain = link.dataset.storefrontSeller;
      if (!domain) return;
      resolveStorefrontLink(domain).then((info) => {
        if (!link.isConnected) return;
        link.href = info.recommended_url;
        link.title = info.subdomain_ready
          ? `Subdomain aktif: ${info.subdomain_url}`
          : `Subdomain belum aktif · Fallback URL query: ${info.query_url}`;
      }).catch(() => {});
    });
  }
}

function syncMasterSellerFormByPartnerType() {
  const pt = $('#seller-partner-type')?.value || 'reseller';
  const wo = pt === 'mitra_wo';
  const domInput = $('#seller-domain');
  if (domInput) {
    domInput.required = !wo;
    domInput.placeholder = wo ? 'Otomatis (Mitra WO tanpa landing page)' : 'namabrand.asakisah.id / domain.com';
  }
  const cycleSel = $('#seller-billing-cycle');
  if (cycleSel && wo) cycleSel.value = 'yearly';
  if (!$('#editing-seller-id')?.value && wo && !$('#seller-billing-amount').value) {
    $('#seller-billing-amount').value = 1000000;
  }
}

function openSellerForm(seller = null) {
  $('#seller-form').reset();
  $('#editing-seller-id').value = seller?.id || '';
  $('#seller-form-title').textContent = seller ? `Edit ${seller.seller_name}` : 'Tambah partner';
  if ($('#seller-partner-type')) $('#seller-partner-type').value = seller?.partner_type === 'mitra_wo' ? 'mitra_wo' : 'reseller';
  $('#seller-code').value = seller?.seller_id || '';
  $('#seller-name').value = seller?.seller_name || '';
  $('#seller-email').value = seller?.seller_email || '';
  $('#seller-domain').value = seller?.seller_domain || '';
  $('#seller-login-password').value = '';
  $('#seller-login-password').required = !seller || !seller?.admin_id;
  $('#seller-login-password-help').textContent = !seller
    ? 'Wajib saat membuat partner baru.'
    : seller.admin_id
      ? 'Akun login sudah terhubung; password diubah dari User Management.'
      : 'Partner lama belum memiliki akun login. Isi password untuk membuat akun login.';
  $('#seller-registered').value = dateInputValue(seller?.registered_on) || localToday();
  $('#seller-expiry').value = dateInputValue(seller?.expiry_date);
  $('#seller-billing-amount').value = seller?.billing_amount ?? '';
  $('#seller-revenue-amount').value = seller?.revenue_amount ?? 0;
  $('#seller-billing-cycle').value = seller?.billing_cycle || 'yearly';
  $('#seller-status').value = seller?.effective_status || seller?.status || 'active';
  $('#seller-status').dataset.initialStatus = seller?.effective_status || seller?.status || 'active';
  $('#seller-notes').value = seller?.notes || '';
  syncMasterSellerFormByPartnerType();
  $('#seller-form-error').textContent = '';
  $('#seller-form-panel').classList.remove('hidden');
}

function showSellerInvoice(data) {
  const { invoice, seller } = data;
  $('#seller-invoice-title').textContent = `Invoice · ${invoice.invoice_number}`;
  $('#seller-invoice-meta').textContent = `${seller.seller_name} · ${seller.seller_domain}`;
  const duration = invoice.days_remaining >= 0 ? `${invoice.days_remaining} hari tersisa` : `${Math.abs(invoice.days_remaining)} hari terlambat`;
  $('#seller-invoice-summary').textContent = `Masa aktif berakhir ${dateText(invoice.expiry_date)} (${duration}). Tagihan jatuh tempo: ${money(invoice.amount, invoice.currency)}.`;
  $('#seller-email-text').value = invoice.email_text;
  $('#download-seller-pdf').href = '#';
  $('#download-seller-pdf').dataset.invoiceId = invoice.id;
  $('#seller-invoice-panel').classList.remove('hidden');
}

function ensureMasterLeadsUI() {
  if ($('#master-leads-view')) return;
  $('#sellers-view').insertAdjacentHTML('afterend', `
    <section id="master-leads-view" class="view-section hidden">
      <div class="section-heading">
        <div>
          <p class="eyebrow">Master dashboard · Akuisisi Seller B2B</p>
          <h2>Leads &amp; Landing Page Utama</h2>
          <p class="muted">Bagikan landing page utama untuk menjaring calon seller baru, pantau prospek masuk, dan konversi jadi akun seller dalam 1 klik.</p>
        </div>
        <div class="section-actions-group">
          <button id="copy-main-landing-link" type="button" class="secondary-button">Salin Link Landing Page</button>
          <a id="open-main-landing-link" class="accent-button template-preview-link" style="padding:.85rem 1rem;border-radius:10px;font-weight:700" href="landing.html" target="_blank" rel="noopener">Buka Landing Page ↗</a>
        </div>
      </div>
      <div class="stats stats-4">
        <article><p>Total Leads</p><strong id="lead-stat-total">0</strong><span>Semua prospek masuk</span></article>
        <article><p>Baru Masuk</p><strong id="lead-stat-new">0</strong><span>Perlu segera dihubungi</span></article>
        <article><p>Dalam Follow-up</p><strong id="lead-stat-followup">0</strong><span>Dihubungi / potensial</span></article>
        <article><p>Jadi Seller Aktif</p><strong id="lead-stat-converted">0</strong><span>Berhasil closing</span></article>
      </div>
      <div class="template-toolbar" style="margin-top:1rem">
        <input id="lead-search" type="search" placeholder="Cari nama, usaha, WhatsApp, atau sumber UTM..." />
        <select id="lead-status-filter">
          <option value="">Semua status</option>
          <option value="new">Baru Masuk</option>
          <option value="contacted">Sudah Dihubungi</option>
          <option value="qualified">Potensial / Siap Closing</option>
          <option value="converted">Converted (Jadi Seller)</option>
          <option value="lost">Tidak Lanjut</option>
        </select>
      </div>
      <article class="panel table-panel">
        <div class="panel-title"><h2>Daftar Leads Calon Seller</h2><span id="lead-total-caption">0 lead</span></div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Prospek &amp; Usaha</th><th>Paket &amp; Target</th><th>Kontak &amp; Sumber</th><th>Status</th><th></th></tr></thead>
            <tbody id="master-leads-table"></tbody>
          </table>
        </div>
      </article>
      <article id="master-platform-reviews-panel" class="panel seller-topup-panel">
        <div class="panel-title"><div><h2>Review Partner Seller (Tampil di Landing Page Asakisah.id)</h2><span>Moderasi ulasan seller yang ditampilkan di halaman utama.</span></div></div>
        <div id="master-platform-reviews-list"></div>
      </article>
    </section>
  `);
}

function renderMasterLeads() {
  if (!$('#master-leads-table')) return;
  const s = state.sellerLeadsSummary || {};
  $('#lead-stat-total').textContent = s.total || 0;
  $('#lead-stat-new').textContent = s.new_count || 0;
  $('#lead-stat-followup').textContent = s.active_followup || 0;
  $('#lead-stat-converted').textContent = s.converted_count || 0;

  const q = ($('#lead-search')?.value || '').trim().toLowerCase();
  const st = $('#lead-status-filter')?.value || '';
  const list = (state.sellerLeads || []).filter((l) =>
    (!q || `${l.full_name} ${l.business_name} ${l.whatsapp_number} ${l.email || ''} ${l.source}`.toLowerCase().includes(q))
    && (!st || l.status === st)
  );
  $('#lead-total-caption').textContent = `${list.length} dari ${(state.sellerLeads || []).length} lead`;
  const planLabels = { trial: 'Trial 14 Hari', monthly: 'Starter Bulanan', yearly: 'Partner Tahunan', enterprise: 'Agency / Custom' };

  $('#master-leads-table').innerHTML = list.length ? list.map((l) => {
    const waText = encodeURIComponent(`Halo Kak ${l.full_name} dari ${l.business_name}, terima kasih sudah mendaftar minat partner seller di Asakisah.id (${planLabels[l.plan_interest] || l.plan_interest}). Apakah ada waktu 5 menit untuk kami bantu aktivasi akun & demo etalasenya?`);
    const isConverted = l.status === 'converted';
    return `
      <tr>
        <td>
          <strong>${escapeHtml(l.business_name)}</strong>
          <small style="display:block;color:#667085">${escapeHtml(l.full_name)}${l.notes ? ` · "${escapeHtml(l.notes)}"` : ''}</small>
        </td>
        <td>
          <strong>${escapeHtml(planLabels[l.plan_interest] || l.plan_interest)}</strong>
          <small style="display:block;color:#667085">Target: ${escapeHtml(l.estimated_monthly_clients || '-')} klien/bln</small>
        </td>
        <td>
          <strong>+${escapeHtml(l.whatsapp_number)}</strong>
          <small style="display:block;color:#667085">${escapeHtml(l.email || '-')} · ${escapeHtml(l.source || 'landing_page')} · ${dateText(l.created_at, true)}</small>
        </td>
        <td>
          ${isConverted
            ? `<span class="status-pill active">Seller · ${escapeHtml(l.converted_seller_code || 'Aktif')}</span>`
            : `<select class="lead-status-select" data-lead-status="${l.id}" style="padding:.35rem .5rem;font-size:.76rem;border-radius:8px;border:1px solid #d4d8e0">
                <option value="new" ${l.status === 'new' ? 'selected' : ''}>Baru Masuk</option>
                <option value="contacted" ${l.status === 'contacted' ? 'selected' : ''}>Dihubungi</option>
                <option value="qualified" ${l.status === 'qualified' ? 'selected' : ''}>Potensial</option>
                <option value="lost" ${l.status === 'lost' ? 'selected' : ''}>Tidak Lanjut</option>
              </select>`}
        </td>
        <td style="white-space:nowrap">
          <a class="table-action wa-action template-preview-link" href="https://wa.me/${encodeURIComponent(l.whatsapp_number)}?text=${waText}" target="_blank" rel="noopener">Follow-up WA</a>
          ${!isConverted && can('sellers.manage') ? `<button type="button" class="table-action primary-action" data-convert-lead="${l.id}">Jadikan Seller</button>` : ''}
          ${can('sellers.manage') ? `<button type="button" class="table-action danger-action" data-delete-lead="${l.id}">Hapus</button>` : ''}
        </td>
      </tr>
    `;
  }).join('') : '<tr><td colspan="5" class="muted">Belum ada leads masuk. Bagikan link Landing Page Utama untuk mulai menjaring calon seller!</td></tr>';
}

function renderMasterPlatformReviews() {
  const el = $('#master-platform-reviews-list');
  if (!el) return;
  const list = state.masterPlatformReviews || [];
  el.innerHTML = list.length ? list.map((r) => `
    <div class="sf-order-row">
      <div>
        <strong>${escapeHtml(r.author_name)} <span style="color:#d97706">${'★'.repeat(r.rating)}${'☆'.repeat(5 - r.rating)}</span> <span class="status-pill ${r.is_published ? 'active' : 'disabled'}">${r.is_published ? 'Tampil' : 'Disembunyikan'}</span></strong>
        <small style="display:block;color:#667085;margin-top:.2rem">${escapeHtml(r.author_role || 'Partner Seller')} · ${dateText(r.updated_at || r.created_at, true)}</small>
        <p style="margin:.35rem 0 0;font-size:.82rem;color:#334155">"${escapeHtml(r.comment)}"</p>
      </div>
      ${can('sellers.manage') ? `<button type="button" class="table-action" data-toggle-master-review="${r.id}" data-next-pub="${r.is_published ? '0' : '1'}">${r.is_published ? 'Sembunyikan' : 'Tampilkan'}</button>` : ''}
    </div>
  `).join('') : '<p class="muted" style="margin:1rem 0 0">Belum ada review masuk dari seller.</p>';
}

function ensureMasterAffiliatesUI() {
  if ($('#master-affiliates-view')) return;
  $('#sellers-view')?.insertAdjacentHTML('afterend', `
    <section id="master-affiliates-view" class="view-section hidden">
      <div class="section-heading">
        <div>
          <p class="eyebrow">Master dashboard · Program Affiliator</p>
          <h2>Affiliator, Komisi 30% &amp; Pencairan (Payout)</h2>
          <p class="muted">Pantau performa affiliator, komisi leads baru (1x per partner setelah potongan Rp 100.000), dan proses persetujuan withdraw saldo.</p>
        </div>
      </div>
      <div class="stats">
        <article><p>Affiliator Aktif</p><strong id="ma-active-count">—</strong><span id="ma-total-leads">Memuat data…</span></article>
        <article><p>Total Komisi Terbit</p><strong id="ma-total-earned">—</strong><span id="ma-avail-balance">Saldo beredar: —</span></article>
        <article><p>Antrean Withdraw</p><strong id="ma-pending-payouts">—</strong><span id="ma-total-withdrawn">Sudah ditransfer: —</span></article>
      </div>

      <article class="panel table-panel" style="margin-bottom:1.25rem">
        <div class="panel-title"><div><h2>Antrean Pengajuan Pencairan (Withdraw)</h2><span>Verifikasi transfer lalu klik Setujui, atau Tolak untuk mengembalikan saldo ke affiliator.</span></div><span id="ma-payout-count">— pengajuan</span></div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Ref &amp; Tanggal</th><th>Affiliator</th><th>Tujuan Transfer</th><th>Nominal</th><th>Status</th><th></th></tr></thead>
            <tbody id="ma-payouts-table"></tbody>
          </table>
        </div>
      </article>

      <article class="panel table-panel" style="margin-bottom:1.25rem">
        <div class="panel-title"><div><h2>Daftar Affiliator Terdaftar</h2><span>Performa klik, leads baru, konversi, dan saldo komisi</span></div><span id="ma-aff-count">— affiliator</span></div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Affiliator &amp; Kode</th><th>Klik / Leads / Bayar</th><th>Saldo Tersedia</th><th>Total Komisi</th><th>Status</th><th></th></tr></thead>
            <tbody id="ma-affiliates-table"></tbody>
          </table>
        </div>
      </article>

      <article class="panel table-panel">
        <div class="panel-title"><div><h2>Riwayat Komisi Leads Baru (30%)</h2><span>Berlaku 1x per partner baru setelah potongan diskon Rp 100.000</span></div><span id="ma-comm-count">— transaksi</span></div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Tanggal</th><th>Affiliator</th><th>Partner Baru</th><th>Paket &amp; Potongan</th><th>Komisi 30%</th></tr></thead>
            <tbody id="ma-commissions-table"></tbody>
          </table>
        </div>
      </article>
    </section>
  `);
}

function renderMasterAffiliates(data) {
  ensureMasterAffiliatesUI();
  const s = data?.summary || {};
  const payouts = data?.payouts || [];
  const affiliates = data?.affiliates || [];
  const commissions = data?.commissions || [];

  const badge = $('#nav-payout-badge');
  if (badge) {
    const pendingCount = Number(s.pending_payouts_count || 0);
    badge.textContent = String(pendingCount);
    badge.classList.toggle('hidden', pendingCount <= 0);
  }

  $('#ma-active-count').textContent = `${s.active_affiliates || 0} / ${s.total_affiliates || 0}`;
  $('#ma-total-leads').textContent = `${s.total_leads || 0} leads · ${s.converted_leads || 0} konversi bayar`;
  $('#ma-total-earned').textContent = money(s.total_commissions_earned || 0);
  $('#ma-avail-balance').textContent = `Saldo belum ditarik: ${money(s.total_available_balance || 0)}`;
  $('#ma-pending-payouts').textContent = `${s.pending_payouts_count || 0} (${money(s.pending_payouts_amount || 0)})`;
  $('#ma-total-withdrawn').textContent = `Total sudah ditransfer: ${money(s.total_withdrawn || 0)}`;

  $('#ma-payout-count').textContent = `${payouts.length} pengajuan`;
  $('#ma-payouts-table').innerHTML = payouts.length ? payouts.map((p) => `
    <tr>
      <td><strong>${escapeHtml(p.payout_ref)}</strong><small>${dateText(p.created_at, true)}</small></td>
      <td><strong>${escapeHtml(p.affiliate_name)}</strong><small>${escapeHtml(p.affiliate_code)} · ${escapeHtml(p.affiliate_whatsapp || p.affiliate_email)}</small></td>
      <td><strong>${escapeHtml(p.bank_name)} · ${escapeHtml(p.bank_account_number)}</strong><small>a.n. ${escapeHtml(p.bank_account_name)}${p.affiliate_note ? ` · "${escapeHtml(p.affiliate_note)}"` : ''}</small></td>
      <td><strong>${money(p.amount)}</strong>${p.transfer_reference ? `<small>Ref: ${escapeHtml(p.transfer_reference)}</small>` : ''}</td>
      <td><span class="status-pill ${p.status === 'paid' ? 'active' : 'disabled'}">${escapeHtml(p.status === 'paid' ? 'Sudah Ditransfer' : p.status === 'rejected' ? 'Ditolak' : 'Menunggu')}</span>${p.admin_note ? `<small>${escapeHtml(p.admin_note)}</small>` : ''}</td>
      <td>
        ${p.status === 'pending' && can('affiliates.manage')
          ? `<button type="button" class="table-action lime-action" data-approve-payout="${p.id}">Setujui &amp; Transfer</button> <button type="button" class="table-action danger-action" data-reject-payout="${p.id}">Tolak</button>`
          : ''}
      </td>
    </tr>
  `).join('') : '<tr><td colspan="6" class="muted">Belum ada pengajuan pencairan komisi.</td></tr>';

  $('#ma-aff-count').textContent = `${affiliates.length} affiliator`;
  $('#ma-affiliates-table').innerHTML = affiliates.length ? affiliates.map((a) => `
    <tr>
      <td><strong>${escapeHtml(a.full_name)}</strong><small>Kode: <code>${escapeHtml(a.affiliate_code)}</code> · ${escapeHtml(a.email)}</small></td>
      <td><strong>${a.total_clicks || 0} klik</strong><small>${a.total_leads || 0} leads · ${a.converted_leads || 0} bayar</small></td>
      <td><strong>${money(a.available_balance)}</strong><small>Ditarik: ${money(a.total_withdrawn)}</small></td>
      <td><strong>${money(a.total_earned)}</strong><small>Komisi ${Math.round(Number(a.commission_rate || 0.3) * 100)}%</small></td>
      <td><span class="status-pill ${a.status === 'active' ? 'active' : 'disabled'}">${escapeHtml(a.status === 'active' ? 'Aktif' : 'Ditangguhkan')}</span></td>
      <td>
        ${can('affiliates.manage')
          ? `<button type="button" class="table-action ${a.status === 'active' ? 'danger-action' : 'lime-action'}" data-toggle-affiliate="${a.id}" data-next-status="${a.status === 'active' ? 'suspended' : 'active'}">${a.status === 'active' ? 'Tangguhkan' : 'Aktifkan'}</button>`
          : ''}
      </td>
    </tr>
  `).join('') : '<tr><td colspan="6" class="muted">Belum ada affiliator terdaftar.</td></tr>';

  $('#ma-comm-count').textContent = `${commissions.length} transaksi`;
  $('#ma-commissions-table').innerHTML = commissions.length ? commissions.map((c) => `
    <tr>
      <td>${dateText(c.created_at, true)}</td>
      <td><strong>${escapeHtml(c.affiliate_name)}</strong><small>${escapeHtml(c.affiliate_code)}</small></td>
      <td><strong>${escapeHtml(c.seller_name)}</strong><small>${escapeHtml(partnerTypeLabel(c.partner_type))} · ${escapeHtml(c.seller_code)}</small></td>
      <td><strong>${escapeHtml(planLabel(c.plan_code))}</strong><small>${money(c.original_amount)} - ${money(c.discount_amount)} = ${money(c.net_paid_amount)}</small></td>
      <td><strong style="color:#14734c">+ ${money(c.commission_amount)}</strong><small>${Math.round(Number(c.commission_rate || 0.3) * 100)}% dari neto</small></td>
    </tr>
  `).join('') : '<tr><td colspan="5" class="muted">Belum ada komisi referal yang tercatat.</td></tr>';
}

async function loadMasterData() {
  const requests = [];
  if (state.profile?.role_keys?.includes('master_admin')) {
    requests.push(api('/master/security/admin-portal').then(renderMasterPortalSecurity).catch(() => {}));
  }
  if (can('templates.manage')) {
    requests.push(api('/master/storage/r2').then(renderMasterR2Storage).catch(() => {}));
  }
  if (can('sellers.view')) {
    requests.push(api('/master/finance').then(renderFinance));
    requests.push(api('/master/seller-leads').then((data) => {
      state.sellerLeads = data.leads || [];
      state.sellerLeadsSummary = data.summary || {};
      renderMasterLeads();
    }).catch(() => {}));
    requests.push(api('/master/platform-reviews').then((data) => {
      state.masterPlatformReviews = data.reviews || [];
      renderMasterPlatformReviews();
    }).catch(() => {}));
  }
  if (can('affiliates.view')) {
    requests.push(api('/master/affiliates').then((data) => {
      state.masterAffiliatesData = data;
      renderMasterAffiliates(data);
    }).catch(() => {}));
  }
  if (can('users.view')) requests.push(api('/users').then((data) => { state.users = data.users; renderUsers(); }));
  if (can('roles.view')) {
    requests.push(Promise.all([api('/roles'), api('/permissions')]).then(([roleData, permData]) => {
      state.roles = roleData.roles;
      state.permissions = permData.permissions;
      renderRoles();
      roleOptions();
      if ($('#role-editor-panel')) renderCustomPermissions();
    }));
  }
  if (can('sellers.view')) {
    requests.push(api('/sellers').then((data) => { state.sellers = data.sellers; renderSellers(); }));
    requests.push(api('/master/subscription-payments').then((data) => {
      state.masterSubPayments = data;
      renderMasterSubscriptionPayments(data);
    }).catch(() => {}));
  }
  if (can('templates.view')) {
    requests.push(api('/invitation-templates').then((data) => { state.templates = data.templates; renderInvitationTemplates(); }));
    requests.push(api('/master/template-assets-audit').then((data) => {
      state.templateAssetsAudit = data;
      renderMasterAssetsAudit();
    }).catch(() => {}));
  }
  await Promise.all(requests);
  $('#add-user-button').classList.toggle('hidden', !can('users.manage'));
  $('#add-seller-button').classList.toggle('hidden', !can('sellers.manage'));
}

// =============================================================================
// SELLER DASHBOARD: OVERVIEW, CLIENTS, CATALOG/STOREFRONT, WORKSPACE, GUESTS
// =============================================================================
function ensureSellerOverviewExtras() {
  if ($('#seller-revenue-chart')) return;
  $('#seller-overview-view').insertAdjacentHTML('beforeend', `
    <div class="panels seller-insight-panels">
      <article class="panel seller-revenue-panel">
        <div class="panel-title"><div><h2>Grafik pendapatan</h2><span id="seller-revenue-caption">Pendapatan lunas per hari</span></div><strong id="seller-revenue-total">Rp0</strong></div>
        <div id="seller-revenue-periods" class="chart-periods"><button class="active" data-revenue-period="day">Hari</button><button data-revenue-period="week">Minggu</button><button data-revenue-period="month">Bulan</button></div>
        <div id="seller-revenue-chart" class="seller-revenue-chart"></div>
      </article>
      <article class="panel">
        <div class="panel-title"><div><h2>Review Anda untuk Asakisah.id</h2><span>Tampil di landing page utama Asakisah.id</span></div></div>
        <form id="seller-platform-review-form" class="invoice-form" style="margin-top:.85rem">
          <label>Rating
            <select id="spr-rating">
              <option value="5" selected>★★★★★ (5 — Sangat Puas)</option>
              <option value="4">★★★★☆ (4 — Puas)</option>
              <option value="3">★★★☆☆ (3 — Cukup)</option>
              <option value="2">★★☆☆☆ (2 — Kurang)</option>
              <option value="1">★☆☆☆☆ (1 — Sangat Kurang)</option>
            </select>
          </label>
          <label>Nama Tampilan<input id="spr-name" required maxlength="160" placeholder="Nama Anda" /></label>
          <label>Nama Studio / Peran<input id="spr-role" maxlength="160" placeholder="Owner · Studio Undangan Anda" /></label>
          <label>Ulasan Anda<textarea id="spr-comment" rows="3" required minlength="10" maxlength="1000" placeholder="Bagikan pengalaman Anda berjualan bersama Asakisah.id..."></textarea></label>
          <p id="spr-status" class="form-error" style="color:#14734c"></p>
          <button type="submit">Simpan Review ke Asakisah.id <span>→</span></button>
        </form>
      </article>
    </div>
  `);
}

function sellerDateKey(date) { return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`; }
function sellerWeekStart(date) { const v = new Date(date.getFullYear(), date.getMonth(), date.getDate()); v.setDate(v.getDate() - ((v.getDay() + 6) % 7)); return v; }
function sellerMonthKey(date) { return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`; }

function sellerRevenueBuckets(history, period) {
  const now = new Date();
  const buckets = [];
  if (period === 'day') {
    for (let offset = 6; offset >= 0; offset -= 1) {
      const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset);
      buckets.push({ key: sellerDateKey(date), label: new Intl.DateTimeFormat('id-ID', { day: '2-digit', month: 'short' }).format(date), value: 0 });
    }
  } else if (period === 'week') {
    for (let offset = 7; offset >= 0; offset -= 1) {
      const date = sellerWeekStart(new Date(now.getFullYear(), now.getMonth(), now.getDate() - (offset * 7)));
      buckets.push({ key: sellerDateKey(date), label: new Intl.DateTimeFormat('id-ID', { day: '2-digit', month: 'short' }).format(date), value: 0 });
    }
  } else if (period === 'month') {
    for (let offset = 5; offset >= 0; offset -= 1) {
      const date = new Date(now.getFullYear(), now.getMonth() - offset, 1);
      buckets.push({ key: sellerMonthKey(date), label: new Intl.DateTimeFormat('id-ID', { month: 'short', year: '2-digit' }).format(date), value: 0 });
    }
  }
  const indexed = new Map(buckets.map((b) => [b.key, b]));
  history.forEach((item) => {
    const date = new Date(item.earned_at);
    if (Number.isNaN(date.valueOf())) return;
    const key = period === 'day' ? sellerDateKey(date) : period === 'week' ? sellerDateKey(sellerWeekStart(date)) : sellerMonthKey(date);
    const bucket = indexed.get(key);
    if (bucket) bucket.value += Number(item.amount || 0);
  });
  return buckets;
}

function renderSellerRevenueChart() {
  ensureSellerOverviewExtras();
  const buckets = sellerRevenueBuckets(sellerRevenueHistory, sellerRevenuePeriod);
  const highest = Math.max(1, ...buckets.map((b) => b.value));
  const names = { day: 'Pendapatan lunas per hari', week: 'Pendapatan lunas per minggu', month: 'Pendapatan lunas per bulan' };
  $('#seller-revenue-caption').textContent = names[sellerRevenuePeriod];
  $('#seller-revenue-total').textContent = money(buckets.reduce((t, b) => t + b.value, 0));
  $('#seller-revenue-chart').innerHTML = buckets.map((b) => `<div class="seller-revenue-bar-group"><div class="seller-revenue-bar" title="${escapeHtml(b.label)}: ${money(b.value)}" style="height:${b.value ? Math.max(5, (b.value / highest) * 100) : 2}%"></div><strong>${escapeHtml(b.label)}</strong><small>${b.value ? money(b.value) : '—'}</small></div>`).join('');
  document.querySelectorAll('[data-revenue-period]').forEach((btn) => btn.classList.toggle('active', btn.dataset.revenuePeriod === sellerRevenuePeriod));
}

function renderSellerOverview(data) {
  ensureSellerOverviewExtras();
  $('#client-count').textContent = data.stats.clients;
  $('#revenue-total').textContent = money(data.stats.revenue);
  $('#deadline-count').textContent = data.stats.published_invitations ?? 0;
  if ($('#deadline-caption')) $('#deadline-caption').textContent = `Deadline 7 hari: ${data.stats.upcoming_deadlines || 0} klien`;
  $('#open-invoice-count').textContent = data.stats.open_invoices;
  $('#seller-activity-list').innerHTML = data.recentActivity.length
    ? data.recentActivity.map((item) => `<li><div style="display:flex"><span class="event-dot"></span><div><strong>${escapeHtml(item.action.replaceAll('_', ' '))}</strong><small>${dateText(item.created_at, true)}</small></div></div></li>`).join('')
    : '<li class="muted">Belum ada aktivitas.</li>';
  sellerRevenueHistory = data.revenueHistory || [];
  renderSellerRevenueChart();
}

function ensureInvoiceDesignUI() {
  if ($('#invoice-design-view')) return;
  $('#seller-nav').insertAdjacentHTML('beforeend', '<a href="#invoice-design" data-view="invoice-design" data-permission="clients.manage">Desain invoice</a>');
  $('#clients-view').insertAdjacentHTML('afterend', '<section id="invoice-design-view" class="view-section hidden"><div class="section-heading"><div><p class="eyebrow">Seller dashboard</p><h2>Desain invoice</h2><p class="muted">Atur tampilan invoice PDF yang digunakan khusus untuk klien Anda.</p></div></div><div class="panels invoice-design-layout"><article class="panel"><div class="panel-title"><div><h2>Template invoice</h2><span>Identitas dan warna PDF</span></div></div><form id="invoice-design-form" class="user-form"><label>Nama bisnis<input id="invoice-design-business" required maxlength="160" /></label><label>Warna utama<input id="invoice-design-primary" type="color" value="#1c1510" /></label><label>Warna aksen<input id="invoice-design-accent" type="color" value="#d4a24c" /></label><label style="grid-column:1/-1">Catatan footer<textarea id="invoice-design-footer" rows="3" maxlength="280"></textarea></label><p id="invoice-design-error" class="form-error"></p><div class="form-actions"><button type="submit">Simpan desain <span>→</span></button></div></form></article><article class="panel invoice-design-preview-panel"><div class="panel-title"><div><h2>Pratinjau</h2><span>Contoh PDF invoice</span></div></div><div id="invoice-design-preview" class="invoice-design-preview"></div></article></div></section>');
}

function ensureSellerWorkspaceUI() {
  if ($('#workspace-view')) return;
  $('#seller-nav').insertAdjacentHTML('beforeend', `
    <a href="#landingpages" data-view="landingpages" data-permission="clients.view">Katalog &amp; Etalase</a>
    <a href="#seller-subscription" data-view="seller-subscription" data-permission="clients.view">Langganan QRIS</a>
    <a href="#workspace" data-view="workspace" data-workspace-toggle data-permission="clients.view" aria-expanded="false">Workspace Undangan <span class="workspace-nav-caret" aria-hidden="true">›</span></a>
    <div id="workspace-subnav" class="workspace-subnav hidden">
      <button type="button" class="workspace-subnav-parent" data-workspace-upload-toggle aria-expanded="false">Upload file <span aria-hidden="true">›</span></button>
      <div id="workspace-upload-types" class="workspace-upload-types hidden">
        <button type="button" data-workspace-upload-type="image">Gambar</button>
        <button type="button" data-workspace-upload-type="music">Musik</button>
      </div>
    </div>
  `);

  $('#invoice-design-view').insertAdjacentHTML('afterend', `
    <section id="seller-subscription-view" class="view-section hidden">
      <div class="section-heading">
        <div>
          <p class="eyebrow" id="sub-eyebrow">Dashboard Partner · Pembayaran QRIS</p>
          <h2 id="sub-heading">Langganan Partner Asakisah.id</h2>
          <p class="muted" id="sub-subtitle">Perpanjang atau aktifkan paket langganan Anda langsung via QRIS pada halaman pembayaran privat.</p>
        </div>
      </div>
      <div class="stats" id="seller-sub-stats">
        <article><p>Status &amp; Kategori</p><strong id="sub-status-text">—</strong><span id="sub-cycle-text">Memuat paket…</span></article>
        <article><p>Masa Aktif Hingga</p><strong id="sub-expiry-text">—</strong><span id="sub-days-text">—</span></article>
        <article><p>Metode Pembayaran</p><strong>QRIS Dinamis</strong><span>Dialihkan ke halaman pembayaran privat</span></article>
      </div>
      <article id="seller-sub-referral-box" class="panel" style="min-height:0;margin-bottom:1.15rem">
        <div class="panel-title">
          <div>
            <h2>Kode Referal / Partner</h2>
            <span id="sub-ref-desc">Punya kode referal dari partner kami? Masukkan di bawah sebelum pembayaran langganan pertama.</span>
          </div>
          <span id="sub-ref-badge" class="status-pill disabled">Opsional</span>
        </div>
        <div id="sub-ref-input-row" class="mobile-stack-row" style="margin-top:.85rem">
          <input id="sub-referral-input" maxlength="32" placeholder="Masukkan kode referal" style="text-transform:uppercase" />
          <button type="button" id="sub-referral-apply-btn" class="secondary-button">Gunakan Kode</button>
          <small id="sub-ref-feedback" class="muted" style="margin:0"></small>
        </div>
      </article>
      <div id="seller-sub-plans-grid" class="panels" style="margin-bottom:1.25rem"></div>
      <article class="panel table-panel">
        <div class="panel-title"><div><h2>Riwayat Pembayaran Langganan QRIS</h2><span>Klik Bayar QRIS untuk melanjutkan transaksi pending</span></div></div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Referensi</th><th>Paket</th><th>Nominal</th><th>Status</th><th>Tanggal</th><th></th></tr></thead>
            <tbody id="seller-sub-history-table"></tbody>
          </table>
        </div>
      </article>
    </section>

    <section id="landingpages-view" class="view-section hidden">
      <div class="section-heading">
        <div>
          <p id="seller-catalog-heading-eyebrow" class="eyebrow">Seller dashboard · Reseller Storefront</p>
          <h2 id="seller-catalog-heading-title">Katalog, Kategori &amp; Etalase Seller</h2>
          <p class="muted">Atur manual 3 klasifikasi utama (Pernikahan, Aqiqah, Ulang Tahun) dan 6 kategori gaya (Adat, Classic, Luxury, Game 2D, Game 3D, Religion), harga jual, serta template aktif Anda.</p>
        </div>
        <div id="seller-storefront-actions" class="section-actions-group">
          <button id="copy-storefront-link" type="button" class="secondary-button">Salin Link Etalase</button>
          <a id="open-storefront-link" class="accent-button template-preview-link" style="padding:.85rem 1rem;border-radius:10px;font-weight:700" href="#" target="_blank" rel="noopener">Buka Etalase ↗</a>
        </div>
      </div>
      <article id="seller-storefront-profile-panel" class="panel" style="min-height:0;margin-bottom:1.25rem">
        <div class="panel-title"><div><h2>Company Profile, Harga Paket &amp; Setup Pembayaran QRIS Mitra</h2><span id="storefront-domain-label">Domain seller</span></div></div>
        <form id="storefront-profile-form" class="user-form" style="margin-top:1rem;margin-bottom:0">
          <label>Judul Hero Landing Page<input id="sf-hero-title" maxlength="200" placeholder="Wujudkan Undangan Digital Impian Anda" /></label>
          <label>Tagline Singkat<input id="sf-tagline" maxlength="240" placeholder="Koleksi undangan digital elegan &amp; siap custom" /></label>
          <label>Nomor WhatsApp Bisnis<input id="sf-whatsapp" type="tel" placeholder="6281234567890" /></label>
          <label>Instagram (tanpa @)<input id="sf-instagram" maxlength="80" placeholder="undangan.nusantara" /></label>
          <label>Alamat Studio / Kota<input id="sf-address" maxlength="240" placeholder="Jakarta Selatan, Indonesia" /></label>
          <label>Warna Utama Brand<input id="sf-brand-color" type="color" value="#1c1917" /></label>
          <label>Warna Aksen Brand<input id="sf-accent-color" type="color" value="#d4a84f" /></label>
          <div class="seller-upload-field" style="grid-column:1/-1">
            <span class="seller-upload-label">Logo Studio (Ditampilkan sebagai Logo Title &amp; Favicon Etalase)</span>
            <div class="seller-upload-card">
              <div id="sf-logo-preview" class="seller-upload-preview logo-preview"><span>Belum ada logo</span></div>
              <div class="seller-upload-meta">
                <div class="seller-upload-actions">
                  <label class="table-action primary-action seller-file-trigger" for="sf-logo-file">Unggah Logo</label>
                  <input id="sf-logo-file" type="file" accept="image/png,image/jpeg,image/webp,image/gif" class="hidden" />
                  <button id="sf-logo-delete" type="button" class="table-action hidden">Hapus Logo</button>
                </div>
                <small id="sf-logo-status" class="muted">Pilih file PNG/JPG/WebP. Otomatis dikompresi (maks 256×256 px, target &le; 45 KB) sebelum disimpan agar hemat server.</small>
              </div>
            </div>
          </div>
          <label style="grid-column:1/-1">Tentang Studio / Company Profile<textarea id="sf-about" rows="3" maxlength="1200" placeholder="Ceritakan keunggulan dan gaya desain studio undangan Anda..."></textarea></label>
          <label>Selisih Harga Paket "Bebas Edit Sendiri" (IDR)<input id="sf-selfedit-delta" type="number" step="5000" value="50000" /><small>Contoh: 50000 (+Rp50rb untuk akses edit studio mandiri) atau -25000 (lebih hemat).</small></label>
          <label>Mode QRIS Client → Mitra (Setup Bareng Mitra)
            <select id="sf-qris-mode">
              <option value="pending_setup">Belum Diatur (Setup bersama Tim Asakisah.id nanti)</option>
              <option value="partner_gateway">Payment Gateway QRIS Dinamis Mitra (API Endpoint)</option>
              <option value="partner_qris_static">QRIS Manual / Statis Mitra (Hanya muncul di halaman bayar privat)</option>
            </select>
            <small>QRIS tidak pernah dipajang di halaman etalase umum; hanya muncul di halaman pembayaran privat setelah klien order.</small>
          </label>
          <label>Provider QRIS Mitra<input id="sf-qris-provider" maxlength="40" placeholder="custom_qris / midtrans_qris / tripay / xendit" /></label>
          <label>Merchant ID QRIS Mitra<input id="sf-qris-merchant-id" maxlength="120" placeholder="Opsional sesuai provider" /></label>
          <label style="grid-column:1/-1">Endpoint API Create QRIS Mitra (HTTPS)<input id="sf-qris-create-ep" maxlength="500" placeholder="https://api-qris-mitra.example.com/v1/qris/create" /></label>
          <label style="grid-column:1/-1">Endpoint API Status QRIS Mitra (HTTPS, gunakan {reference})<input id="sf-qris-status-ep" maxlength="500" placeholder="https://api-qris-mitra.example.com/v1/qris/status/{reference}" /></label>
          <label>API Key QRIS Mitra (kosongkan jika tidak mengubah)<input id="sf-qris-api-key" type="password" autocomplete="off" maxlength="400" placeholder="Disimpan terenkripsi/tersembunyi di server" /><small id="sf-qris-api-key-hint"></small></label>
          <label>Webhook Secret QRIS Mitra (kosongkan jika tidak mengubah)<input id="sf-qris-webhook-secret" type="password" autocomplete="off" maxlength="400" placeholder="Secret HMAC-SHA256 webhook mitra" /><small id="sf-qris-webhook-hint"></small></label>
          <label style="grid-column:1/-1">String EMVCo QRIS Statis Mitra (opsional, mulai "000201...", kosongkan jika tidak diubah)<input id="sf-qris-static-payload" maxlength="1200" placeholder="000201010211..." /><small id="sf-qris-static-hint"></small></label>
          <label>Nama Bank Fallback (opsional)<input id="sf-bank-name" maxlength="80" placeholder="Bank BCA / Mandiri / BRI" /></label>
          <label>Nomor Rekening Fallback (hanya tampil di halaman bayar privat)<input id="sf-bank-no" maxlength="60" placeholder="1234567890" /></label>
          <label>Atas Nama Rekening<input id="sf-bank-owner" maxlength="120" placeholder="Nama pemilik rekening" /></label>
          <div class="seller-upload-field" style="grid-column:1/-1">
            <span class="seller-upload-label">Upload Gambar QRIS Manual Mitra (Hanya Tampil di Halaman Bayar Privat)</span>
            <div class="seller-upload-card">
              <div id="sf-qris-preview" class="seller-upload-preview qris-preview"><span>Belum ada QRIS</span></div>
              <div class="seller-upload-meta">
                <div class="seller-upload-actions">
                  <label class="table-action primary-action seller-file-trigger" for="sf-qris-file">Unggah QRIS Manual</label>
                  <input id="sf-qris-file" type="file" accept="image/png,image/jpeg,image/webp" class="hidden" />
                  <button id="sf-qris-delete" type="button" class="table-action hidden">Hapus QRIS</button>
                </div>
                <small id="sf-qris-status" class="muted">Unggah gambar QRIS merchant Anda. Otomatis dikompresi tajam (maks 900×1200 px, target &le; 140 KB) agar mudah dipindai &amp; ringan di server.</small>
              </div>
            </div>
          </div>
          <div class="form-actions"><button type="submit">Simpan Landing Page &amp; Pembayaran <span>→</span></button></div>
        </form>
        <p id="sf-profile-status" class="form-error" style="margin-top:.65rem;color:#14734c"></p>
      </article>

      <article id="seller-catalog-config-panel" class="panel" style="min-height:0;margin-bottom:1.25rem">
        <div class="panel-title">
          <div>
            <h2>Pengaturan Kategori Etalase (Manual)</h2>
            <span>Centang jenis undangan &amp; kategori gaya yang ingin ditampilkan di landing page &amp; portal klien Anda.</span>
          </div>
        </div>
        <form id="seller-catalog-config-form" class="seller-cat-config-form">
          <div class="seller-cat-group">
            <strong class="seller-cat-group-title">1. Klasifikasi Utama (Jenis Undangan)</strong>
            <div class="seller-cat-checks">
              <label class="cat-check-pill"><input type="checkbox" name="enabledEventTypes" value="pernikahan" checked /> 💍 Undangan Pernikahan</label>
              <label class="cat-check-pill"><input type="checkbox" name="enabledEventTypes" value="aqiqah" checked /> 👶 Undangan Aqiqah</label>
              <label class="cat-check-pill"><input type="checkbox" name="enabledEventTypes" value="ulang_tahun" checked /> 🎂 Undangan Ulang Tahun</label>
            </div>
          </div>
          <div class="seller-cat-group">
            <strong class="seller-cat-group-title">2. Kategori Gaya Desain</strong>
            <div class="seller-cat-checks">
              <label class="cat-check-pill"><input type="checkbox" name="enabledCategories" value="Adat" checked /> Adat</label>
              <label class="cat-check-pill"><input type="checkbox" name="enabledCategories" value="Classic" checked /> Classic</label>
              <label class="cat-check-pill"><input type="checkbox" name="enabledCategories" value="Luxury" checked /> Luxury</label>
              <label class="cat-check-pill"><input type="checkbox" name="enabledCategories" value="Game 2D" checked /> Game 2D</label>
              <label class="cat-check-pill"><input type="checkbox" name="enabledCategories" value="Game 3D" checked /> Game 3D</label>
              <label class="cat-check-pill"><input type="checkbox" name="enabledCategories" value="Religion" checked /> Religion</label>
            </div>
          </div>
          <div class="seller-cat-config-actions">
            <button type="submit" class="table-action primary-action" style="padding:.62rem 1rem">Simpan Kategori Aktif</button>
            <span id="seller-cat-config-status" class="muted" style="font-size:.78rem"></span>
          </div>
        </form>
      </article>

      <div id="seller-catalog-toolbar" class="panel seller-catalog-toolbar">
        <div class="template-toolbar" style="margin:0">
          <input id="sc-search" type="search" placeholder="Cari nama, slug, atau kategori template..." />
          <select id="sc-event-filter">
            <option value="">Semua Jenis Undangan</option>
            <option value="pernikahan">Undangan Pernikahan</option>
            <option value="aqiqah">Undangan Aqiqah</option>
            <option value="ulang_tahun">Undangan Ulang Tahun</option>
          </select>
          <select id="sc-cat-filter">
            <option value="">Semua Kategori Gaya</option>
            <option>Adat</option><option>Classic</option><option>Luxury</option><option>Game 2D</option><option>Game 3D</option><option>Religion</option>
          </select>
          <select id="sc-status-filter">
            <option value="">Semua Status</option>
            <option value="enabled">Aktif Dijual</option>
            <option value="disabled">Disembunyikan</option>
          </select>
          <span id="sc-count" class="muted" style="font-size:.78rem;white-space:nowrap"></span>
        </div>
        <div class="seller-bulk-bar">
          <label class="switch-label" style="margin:0;white-space:nowrap"><input id="sc-bulk-select-all" type="checkbox" /> Pilih semua hasil (<span id="sc-selected-count">0</span>)</label>
          <select id="sc-bulk-event">
            <option value="">— Ubah Jenis Undangan —</option>
            <option value="pernikahan">Undangan Pernikahan</option>
            <option value="aqiqah">Undangan Aqiqah</option>
            <option value="ulang_tahun">Undangan Ulang Tahun</option>
          </select>
          <select id="sc-bulk-cat">
            <option value="">— Ubah Kategori Gaya —</option>
            <option>Adat</option><option>Classic</option><option>Luxury</option><option>Game 2D</option><option>Game 3D</option><option>Religion</option>
          </select>
          <select id="sc-bulk-status">
            <option value="">— Status Jual —</option>
            <option value="enable">Aktifkan (Jual)</option>
            <option value="disable">Nonaktifkan</option>
          </select>
          <button id="sc-bulk-apply" type="button" class="table-action primary-action">Terapkan Massal</button>
        </div>
      </div>

      <div id="seller-catalog-grid" class="catalog-grid"></div>
      <div id="sc-load-more-wrap" class="sc-load-more-wrap hidden">
        <button type="button" id="sc-load-more-btn" class="secondary-button">Tampilkan Lebih Banyak ↓</button>
        <small id="sc-load-more-hint" class="muted"></small>
      </div>
      <article id="seller-client-reviews-panel" class="panel seller-topup-panel" style="margin-top:1.5rem">
        <div class="panel-title"><div><h2>Review Klien (Tampil di Landing Page Etalase Anda)</h2><span>Ulasan yang dikirim klien dari Client Portal.</span></div></div>
        <div id="seller-client-reviews-list"></div>
      </article>
    </section>

    <section id="workspace-view" class="view-section hidden">
      <div class="section-heading">
        <div>
          <p class="eyebrow">Seller dashboard</p>
          <h2>Workspace Undangan</h2>
          <p class="muted">Edit desain setiap klien di Design Studio, publikasikan link undangan, kelola daftar tamu, dan pantau RSVP.</p>
        </div>
      </div>
      <div id="workspace-task-list" class="workspace-task-list"></div>
      <h3 id="workspace-completed-heading" class="workspace-sub-heading hidden">Undangan Selesai</h3>
      <div id="workspace-completed-list" class="workspace-task-list"></div>

      <article id="guest-rsvp-panel" class="panel invoice-panel hidden">
        <div class="panel-title">
          <div>
            <h2 id="guest-rsvp-title">Tamu &amp; RSVP</h2>
            <span id="guest-rsvp-meta"></span>
          </div>
          <button id="close-guest-rsvp" class="icon-button">×</button>
        </div>
        <div class="guest-rsvp-grid">
          <div>
            <div class="panel-subbar">
              <h3 style="margin:0;font-size:.95rem">Daftar Tamu, Link Personal &amp; Kirim WA</h3>
              <div style="display:flex;gap:.4rem;flex-wrap:wrap">
                <button type="button" id="copy-all-seller-links" class="table-action lime-action">Salin Semua Link</button>
                <button type="button" id="toggle-seller-bulk-import" class="table-action">Import Massal (CSV)</button>
                <button type="button" id="export-seller-guests-csv" class="table-action">Export Tamu (.csv)</button>
              </div>
            </div>
            <div class="mobile-grid-2" style="margin-bottom:.75rem;padding:.65rem .75rem;border:1px solid #e6ddd0;border-radius:12px;background:#faf6ee">
              <label style="display:grid;gap:.25rem;font-size:.74rem;font-weight:700;color:#4c3d2e">Gaya Pesan WhatsApp
                <select id="seller-wa-preset" style="padding:.48rem .6rem;border-radius:8px;border:1px solid #d9cbb3;font:600 .78rem inherit;background:#fff">
                  <option value="formal_islami">Formal Islami (Lengkap &amp; Sopan)</option>
                  <option value="formal_umum">Formal Umum / Nasional</option>
                  <option value="hangat_santai">Hangat &amp; Santai (Sahabat / Teman)</option>
                </select>
              </label>
              <label style="display:grid;gap:.25rem;font-size:.74rem;font-weight:700;color:#4c3d2e">Cari Tamu / Grup
                <input id="seller-guest-search" type="search" placeholder="Ketik nama atau grup tamu..." style="padding:.48rem .65rem;border-radius:8px;border:1px solid #d9cbb3;font:.78rem inherit;background:#fff" />
              </label>
              <small id="seller-copy-status" class="muted" style="grid-column:1/-1;margin:0;min-height:1em;color:#1f7a4c;font-weight:600"></small>
            </div>
            <div id="seller-bulk-import-box" class="bulk-import-box hidden">
              <div class="bulk-import-head">
                <strong style="font-size:.82rem">Import Tamu Massal (Copy-Paste atau File CSV)</strong>
                <input type="file" id="seller-bulk-file" accept=".csv,.txt" style="padding:.35rem;font-size:.74rem;max-width:220px" />
              </div>
              <textarea id="seller-bulk-text" rows="5" placeholder="Format per baris (bebas pilih):&#10;Budi Santoso&#10;Siti Rahma, 081234567890, Keluarga&#10;Bapak, Hendra Wijaya, 081298765432, VIP, 2"></textarea>
              <div class="bulk-import-actions">
                <span id="seller-bulk-count" class="muted" style="margin:0;font-size:.76rem">0 tamu siap diimpor</span>
                <button type="button" id="seller-bulk-submit" class="table-action primary-action" style="margin-left:auto">Impor Semua Tamu</button>
              </div>
            </div>
            <form id="guest-add-form" class="user-form" style="margin-top:0;margin-bottom:1rem">
              <label>Nama tamu<input id="guest-name-input" required placeholder="Bpk. Ahmad &amp; Keluarga" /></label>
              <label>Grup<input id="guest-group-input" placeholder="Keluarga / Kantor" value="Umum" /></label>
              <label>WhatsApp (opsional)<input id="guest-phone-input" placeholder="62812..." /></label>
              <label>Maks. orang<input id="guest-pax-input" type="number" min="1" max="20" value="2" /></label>
              <div class="form-actions"><button type="submit">Tambah tamu <span>+</span></button></div>
            </form>
            <div id="guest-list"></div>
          </div>
          <div>
            <div class="panel-subbar">
              <h3 style="margin:0;font-size:.95rem">RSVP &amp; Ucapan Masuk</h3>
              <button type="button" id="export-seller-rsvps-csv" class="table-action">Export RSVP (.csv)</button>
            </div>
            <div id="rsvp-list"></div>
          </div>
        </div>
      </article>
    </section>

    <section id="workspace-upload-view" class="view-section hidden">
      <div class="section-heading">
        <div>
          <p class="eyebrow">Seller dashboard · Workspace</p>
          <h2 id="workspace-upload-title">Upload file</h2>
          <p id="workspace-upload-description" class="muted">Pilih jenis file yang akan diunggah.</p>
        </div>
      </div>
      <article class="panel workspace-upload-panel">
        <form id="workspace-upload-form" class="workspace-upload-form">
          <label>Klien<select id="workspace-upload-client" required></select></label>
          <label id="workspace-file-label" for="workspace-file-input">Pilih file<input id="workspace-file-input" type="file" required /></label>
          <p id="workspace-file-status" class="muted workspace-file-status">Belum ada file yang dipilih.</p>
          <p id="workspace-upload-error" class="form-error"></p>
          <div class="form-actions"><button id="workspace-upload-submit" type="submit">Upload file <span>→</span></button></div>
        </form>
        <p class="workspace-upload-note">Maksimum ukuran file 3 MB. File ini langsung muncul di tab Unggah &amp; Musik pada Design Studio.</p>
      </article>
      <article class="panel workspace-upload-list-panel">
        <div class="panel-title"><div><h2>File Anda</h2><span id="workspace-upload-list-caption">Belum ada file</span></div></div>
        <div id="workspace-upload-list" class="workspace-upload-list"></div>
      </article>
    </section>
  `);
}

// =============================================================================
// SELLER CATALOG & STOREFRONT MANAGEMENT
// =============================================================================
function renderSellerClientReviews() {
  const el = $('#seller-client-reviews-list');
  if (!el) return;
  const list = state.sellerClientReviews || [];
  el.innerHTML = list.length ? list.map((r) => `
    <div class="sf-order-row">
      <div>
        <strong>${escapeHtml(r.author_name)} <span style="color:#d97706">${'★'.repeat(r.rating)}${'☆'.repeat(5 - r.rating)}</span> <span class="status-pill ${r.is_published ? 'active' : 'disabled'}">${r.is_published ? 'Tampil di Etalase' : 'Disembunyikan'}</span></strong>
        <small style="display:block;color:#667085;margin-top:.2rem">${escapeHtml(r.author_role || 'Klien')} · ${dateText(r.updated_at || r.created_at, true)}</small>
        <p style="margin:.35rem 0 0;font-size:.82rem;color:#334155">"${escapeHtml(r.comment)}"</p>
      </div>
      ${can('clients.manage') ? `<button type="button" class="table-action" data-toggle-seller-review="${r.id}" data-next-pub="${r.is_published ? '0' : '1'}">${r.is_published ? 'Sembunyikan' : 'Tampilkan'}</button>` : ''}
    </div>
  `).join('') : '<p class="muted" style="margin:1rem 0 0">Belum ada ulasan dari klien. Klien dapat memberi review dari menu Ringkasan di Client Portal.</p>';
}

async function loadSellerCatalog() {
  const [data, revData] = await Promise.all([
    api('/seller/catalog'),
    api('/seller/client-reviews').catch(() => ({ reviews: [] }))
  ]);
  state.sellerStorefront = data.storefront;
  state.sellerCatalogConfig = data.catalog_config || data.storefront?.catalog_config || {
    enabled_event_types: EVENT_TYPE_OPTIONS.map((x) => x.value),
    enabled_categories: [...STYLE_CATEGORY_OPTIONS]
  };
  state.sellerCatalog = data.templates || [];
  state.sellerCatalogSelected = new Set();
  state.sellerClientReviews = revData.reviews || [];
  renderSellerCatalog();
  renderSellerClientReviews();
}

let sellerSubMeta = { plans: [], referral: null, appliedReferralCode: '', appliedDiscount: 0 };

function renderSellerSubPlans() {
  const grid = $('#seller-sub-plans-grid');
  if (!grid) return;
  const plans = sellerSubMeta.plans || [];
  const discount = Number(sellerSubMeta.appliedDiscount || 0);
  grid.innerHTML = plans.map((p) => {
    const orig = Number(p.amount || 0);
    const appliedDisc = discount > 0 && orig > 1000 ? Math.min(discount, orig - 1000) : 0;
    const net = Math.max(1000, orig - appliedDisc);
    const priceHtml = appliedDisc > 0
      ? `<span style="text-decoration:line-through;opacity:.6;margin-right:.45rem">${money(orig)}</span><strong style="color:#14734c">${money(net)}</strong> <small style="color:#14734c">(Hemat ${money(appliedDisc)} · Pembayaran Pertama)</small>`
      : `<strong>${money(orig)}</strong> / ${p.durationDays === 365 ? '365 hari' : '30 hari'}`;
    return `
      <article class="panel">
        <div class="panel-title"><div><h2>${escapeHtml(p.name)}</h2><span>${priceHtml}</span></div></div>
        <p class="muted" style="margin:.75rem 0 1rem">${escapeHtml(p.description || '')}</p>
        <button type="button" class="accent-button" data-pay-seller-sub="${escapeHtml(p.code)}">Bayar ${money(net)} via QRIS →</button>
      </article>
    `;
  }).join('');
}

async function loadSellerSubscription() {
  const data = await api('/seller/subscription');
  const s = data.seller || {};
  const wo = s.partner_type === 'mitra_wo';
  const ref = data.referral_eligibility || {};

  $('#sub-eyebrow').textContent = wo ? 'Mitra Wedding Organizer · Pembayaran QRIS' : 'Reseller Dashboard · Pembayaran QRIS';
  $('#sub-heading').textContent = wo ? 'Langganan Mitra Wedding Organizer' : 'Langganan Partner Reseller';
  $('#sub-subtitle').textContent = wo
    ? 'Paket tahunan khusus Mitra Wedding Organizer (tanpa landing page etalase, fokus operasional klien & Design Studio).'
    : 'Perpanjang atau upgrade paket Reseller Asakisah.id Anda langsung via QRIS pada halaman pembayaran privat.';

  $('#sub-status-text').textContent = `${statusText(s.status || 'active')} · ${wo ? 'Mitra WO' : 'Reseller'}`;
  $('#sub-cycle-text').textContent = wo ? 'Mitra WO Tahunan (Rp 1.000.000/thn)' : (s.billing_cycle === 'yearly' ? 'Reseller Partner Tahunan' : 'Reseller Starter Bulanan');
  $('#sub-expiry-text').textContent = dateText(s.expiry_date);
  const days = Number(s.days_remaining);
  $('#sub-days-text').textContent = Number.isFinite(days)
    ? (days >= 0 ? `Tersisa ${days} hari` : `Lewat ${Math.abs(days)} hari`)
    : 'Belum diatur';

  sellerSubMeta.plans = data.plans || [];
  sellerSubMeta.referral = ref;
  sellerSubMeta.appliedReferralCode = ref.referred_code_used || '';
  sellerSubMeta.appliedDiscount = Number(ref.discount_amount || 0);

  const refInput = $('#sub-referral-input');
  const refBtn = $('#sub-referral-apply-btn');
  const refBadge = $('#sub-ref-badge');
  const refFeedback = $('#sub-ref-feedback');
  const refRow = $('#sub-ref-input-row');

  if (!ref.eligible_for_first_payment_discount) {
    refBadge.className = 'status-pill disabled';
    refBadge.textContent = 'Khusus Langganan Pertama';
    $('#sub-ref-desc').textContent = 'Akun ini sudah pernah menyelesaikan langganan sebelumnya. Kode referal hanya berlaku satu kali pada pembayaran pertama.';
    refRow?.classList.add('hidden');
  } else if (ref.referred_code_used) {
    refBadge.className = 'status-pill active';
    refBadge.textContent = `Aktif · -${money(ref.discount_amount || 100000)}`;
    $('#sub-ref-desc').textContent = `Kode referal ${ref.referred_code_used}${ref.affiliate_name ? ` (${ref.affiliate_name})` : ''} sudah terpasang! Potongan ${money(ref.discount_amount || 100000)} otomatis diterapkan saat bayar pertama.`;
    if (refInput) { refInput.value = ref.referred_code_used; refInput.disabled = true; }
    if (refBtn) refBtn.classList.add('hidden');
    if (refFeedback) { refFeedback.style.color = '#14734c'; refFeedback.textContent = '✓ Siap dipotong otomatis di QRIS checkout.'; }
    refRow?.classList.remove('hidden');
  } else {
    refBadge.className = 'status-pill disabled';
    refBadge.textContent = 'Opsional';
    $('#sub-ref-desc').textContent = 'Punya kode referal dari partner kami? Masukkan di bawah sebelum melakukan pembayaran langganan pertama.';
    if (refInput) {
      refInput.disabled = false;
      const saved = String(localStorage.getItem('asakisah_ref_code') || '').trim().toUpperCase();
      if (saved && !refInput.value) refInput.value = saved;
    }
    if (refBtn) refBtn.classList.remove('hidden');
    if (refFeedback) refFeedback.textContent = '';
    refRow?.classList.remove('hidden');
  }

  renderSellerSubPlans();

  const rows = data.payments || [];
  $('#seller-sub-history-table').innerHTML = rows.length ? rows.map((p) => {
    const discTag = Number(p.discount_amount || 0) > 0
      ? `<small style="color:#14734c">Diskon -${money(p.discount_amount, p.currency)} (${escapeHtml(p.referral_code_used || 'REF')})</small>`
      : '';
    return `
    <tr>
      <td><strong>${escapeHtml(p.payment_ref)}</strong></td>
      <td>${escapeHtml(planLabel(p.plan_code))}</td>
      <td><strong>${money(p.amount, p.currency)}</strong>${discTag}</td>
      <td><span class="status-pill ${p.status === 'paid' ? 'active' : 'disabled'}">${escapeHtml(p.status)}</span></td>
      <td>${dateText(p.paid_at || p.created_at, true)}</td>
      <td>
        ${p.status === 'pending' ? `<a class="table-action lime-action" href="payment.html?type=seller_subscription&ref=${encodeURIComponent(p.payment_ref)}">Bayar QRIS →</a>` : ''}
      </td>
    </tr>
  `;
  }).join('') : '<tr><td colspan="6" class="muted">Belum ada riwayat pembayaran langganan QRIS.</td></tr>';
}

async function startSellerSubscriptionQris(planCode) {
  try {
    const referralCode = sellerSubMeta.referral?.eligible_for_first_payment_discount
      ? String(sellerSubMeta.appliedReferralCode || $('#sub-referral-input')?.value || '').trim().toUpperCase()
      : '';
    const res = await api('/seller/subscription/checkout-qris', {
      method: 'POST',
      body: JSON.stringify({ planCode, referralCode: referralCode || undefined })
    });
    if (res?.paymentPageUrl) {
      location.href = res.paymentPageUrl;
    }
  } catch (error) {
    showError(error);
  }
}

function getFilteredSellerCatalog() {
  const search = ($('#sc-search')?.value || '').trim().toLowerCase();
  const eventFilter = $('#sc-event-filter')?.value || '';
  const catFilter = $('#sc-cat-filter')?.value || '';
  const statusFilter = $('#sc-status-filter')?.value || '';
  return (state.sellerCatalog || []).filter((t) => {
    const et = t.event_type || 'pernikahan';
    const cat = t.category || 'Classic';
    if (eventFilter && et !== eventFilter) return false;
    if (catFilter && cat !== catFilter) return false;
    if (statusFilter === 'enabled' && !t.is_enabled) return false;
    if (statusFilter === 'disabled' && t.is_enabled) return false;
    if (search) {
      const hay = `${t.custom_name || ''} ${t.name || ''} ${t.slug || ''} ${cat} ${eventTypeLabel(et)}`.toLowerCase();
      if (!hay.includes(search)) return false;
    }
    return true;
  });
}

function updateSellerBulkSelectedCount() {
  const selected = state.sellerCatalogSelected || new Set();
  const el = $('#sc-selected-count');
  if (el) el.textContent = String(selected.size);
}

const SELLER_CATALOG_PAGE_SIZE = 18;

function renderSellerCatalogCardHtml(t) {
  const selected = state.sellerCatalogSelected || new Set();
  const curEvent = t.event_type || 'pernikahan';
  const curCat = t.category || 'Classic';
  const isCustomized = Boolean(t.custom_event_type || t.custom_category);
  const isChecked = selected.has(Number(t.id));
  return `
    <article class="catalog-card ${t.is_enabled ? '' : 'is-disabled'}" data-catalog-template="${t.id}">
      ${templatePreviewHtml(t, t.custom_name || t.name, `Terima Beres: ${money(t.selling_price)} · Self-Edit: ${money(t.self_edit_price)}`, 'min-height:155px;')}
      <form class="catalog-form" data-catalog-form="${t.id}">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:.4rem;flex-wrap:wrap">
          <label class="switch-label" style="margin:0"><input type="checkbox" data-bulk-tpl-id="${t.id}" ${isChecked ? 'checked' : ''} /> Pilih massal</label>
          <div style="display:flex;gap:.3rem;flex-wrap:wrap">
            <span class="status-pill active" style="font-size:.64rem">${escapeHtml(eventTypeLabel(curEvent))}</span>
            <span class="status-pill" style="background:#f3efe6;color:#5b4d3c;font-size:.64rem">${escapeHtml(curCat)}${isCustomized ? ' · Custom' : ''}</span>
          </div>
        </div>
        <label class="switch-label"><input type="checkbox" name="isEnabled" ${t.is_enabled ? 'checked' : ''} /> Jual di etalase &amp; portal klien</label>
        <div class="mobile-grid-2">
          <label>Jenis Undangan
            <select name="customEventType">
              ${EVENT_TYPE_OPTIONS.map((opt) => `<option value="${opt.value}" ${curEvent === opt.value ? 'selected' : ''}>${escapeHtml(opt.label)}</option>`).join('')}
            </select>
          </label>
          <label>Kategori Gaya
            <select name="customCategory">
              ${STYLE_CATEGORY_OPTIONS.map((cat) => `<option value="${escapeHtml(cat)}" ${curCat === cat ? 'selected' : ''}>${escapeHtml(cat)}</option>`).join('')}
            </select>
          </label>
        </div>
        <div class="mobile-grid-2">
          <label>Harga Terima Beres (IDR)<input type="number" name="sellingPrice" min="0" value="${Number(t.selling_price || 0)}" required /></label>
          <label>Harga Self-Edit (IDR)<input type="number" name="selfEditPrice" min="0" value="${Number(t.self_edit_price ?? t.selling_price ?? 0)}" required /></label>
        </div>
        <label>Nama tampil kustom (opsional)<input type="text" name="customName" value="${escapeHtml(t.custom_name || '')}" placeholder="${escapeHtml(t.name)}" /></label>
        <div class="catalog-card-actions">
          ${t.has_files ? `<a class="table-action template-preview-link" href="templates/${encodeURIComponent(t.slug)}/index.html" target="_blank" rel="noopener">Preview</a>` : ''}
          <button type="submit" class="table-action primary-action">Simpan</button>
        </div>
      </form>
    </article>
  `;
}

function updateSellerCatalogFooter(filtered) {
  const shown = Math.min(state.sellerCatalogVisibleCount || SELLER_CATALOG_PAGE_SIZE, filtered.length);
  const remaining = Math.max(0, filtered.length - shown);
  const countEl = $('#sc-count');
  if (countEl) countEl.textContent = `Menampilkan ${shown} dari ${filtered.length} hasil (${(state.sellerCatalog || []).length} total)`;
  const wrap = $('#sc-load-more-wrap');
  if (wrap) {
    if (remaining > 0) {
      wrap.classList.remove('hidden');
      $('#sc-load-more-btn').textContent = `Tampilkan Lebih Banyak (${Math.min(SELLER_CATALOG_PAGE_SIZE, remaining)} lagi) ↓`;
      $('#sc-load-more-hint').textContent = `Tersisa ${remaining} template lagi · Dimuat bertahap agar dashboard tetap ringan`;
    } else {
      wrap.classList.add('hidden');
    }
  }
}

function renderSellerCatalogGrid(resetPage = true) {
  const filtered = getFilteredSellerCatalog();
  const selected = state.sellerCatalogSelected || new Set();
  if (resetPage || !state.sellerCatalogVisibleCount) {
    state.sellerCatalogVisibleCount = SELLER_CATALOG_PAGE_SIZE;
  }
  const selectAllEl = $('#sc-bulk-select-all');
  if (selectAllEl) {
    selectAllEl.checked = filtered.length > 0 && filtered.every((t) => selected.has(Number(t.id)));
  }
  updateSellerBulkSelectedCount();

  const grid = $('#seller-catalog-grid');
  const slice = filtered.slice(0, state.sellerCatalogVisibleCount);
  grid.innerHTML = slice.map(renderSellerCatalogCardHtml).join('') || '<p class="muted">Tidak ada template yang cocok dengan filter saat ini.</p>';
  observeDashboardLazyImages(grid);
  updateSellerCatalogFooter(filtered);
}

function appendMoreSellerCatalogCards() {
  const filtered = getFilteredSellerCatalog();
  const prev = state.sellerCatalogVisibleCount || SELLER_CATALOG_PAGE_SIZE;
  if (prev >= filtered.length) return;
  const next = Math.min(filtered.length, prev + SELLER_CATALOG_PAGE_SIZE);
  const batch = filtered.slice(prev, next);
  state.sellerCatalogVisibleCount = next;
  const grid = $('#seller-catalog-grid');
  grid.insertAdjacentHTML('beforeend', batch.map(renderSellerCatalogCardHtml).join(''));
  observeDashboardLazyImages(grid);
  updateSellerCatalogFooter(filtered);
}

let sellerQrisPreviewState = { cacheKey: '', objectUrl: '' };

function resolveSellerPublicLogoUrl(rawUrl) {
  const val = String(rawUrl || '').trim();
  if (!val) return '';
  if (val.startsWith('/api/')) return `${API_ORIGIN}${val}`;
  if (/^https?:\/\//i.test(val)) return val;
  return '';
}

async function renderSellerMediaPreviews(sf = {}) {
  const pay = sf.payment_config || {};

  // 1. Logo Studio Preview
  const logoPreview = $('#sf-logo-preview');
  const logoDeleteBtn = $('#sf-logo-delete');
  const logoStatus = $('#sf-logo-status');
  const logoSrc = resolveSellerPublicLogoUrl(sf.logo_url);
  if (logoPreview) {
    if (logoSrc) {
      logoPreview.innerHTML = `<img src="${escapeHtml(logoSrc)}" alt="Logo Studio" />`;
      logoDeleteBtn?.classList.remove('hidden');
      if (logoStatus && !logoStatus.dataset.busy) {
        const sizeLabel = sf.logo_byte_size > 0 ? ` (${formatUploadBytes(sf.logo_byte_size)})` : '';
        logoStatus.style.color = '#14734c';
        logoStatus.textContent = `✓ Logo aktif${sizeLabel} · otomatis tampil sebagai logo title & favicon etalase.`;
      }
    } else {
      logoPreview.innerHTML = '<span>Belum ada logo</span>';
      logoDeleteBtn?.classList.add('hidden');
      if (logoStatus && !logoStatus.dataset.busy) {
        logoStatus.style.color = '';
        logoStatus.textContent = 'Pilih file PNG/JPG/WebP. Otomatis dikompresi (maks 256×256 px, target ≤ 45 KB) sebelum disimpan agar hemat server.';
      }
    }
  }

  // 2. Manual QRIS Preview (authenticated fetch so QRIS never exposed publicly)
  const qrisPreview = $('#sf-qris-preview');
  const qrisDeleteBtn = $('#sf-qris-delete');
  const qrisStatus = $('#sf-qris-status');
  if (!qrisPreview) return;

  if (pay.qris_image_uploaded) {
    qrisDeleteBtn?.classList.remove('hidden');
    if (qrisStatus && !qrisStatus.dataset.busy) {
      const sizeLabel = pay.qris_image_byte_size > 0 ? ` (${formatUploadBytes(pay.qris_image_byte_size)})` : '';
      qrisStatus.style.color = '#14734c';
      qrisStatus.textContent = `✓ QRIS manual terunggah${sizeLabel} · hanya tampil di halaman pembayaran privat klien.`;
    }
    const cacheKey = `${sf.seller_id || ''}:${pay.qris_image_updated_at || pay.qris_image_byte_size || '1'}`;
    if (sellerQrisPreviewState.cacheKey === cacheKey && sellerQrisPreviewState.objectUrl) {
      qrisPreview.innerHTML = `<img src="${sellerQrisPreviewState.objectUrl}" alt="QRIS Manual Mitra" />`;
      return;
    }
    try {
      const res = await fetch(`${API_URL}/seller/assets/qris`, {
        headers: { Authorization: `Bearer ${state.token}` },
        cache: 'no-store'
      });
      if (!res.ok) throw new Error('Gagal memuat pratinjau QRIS.');
      const blob = await res.blob();
      if (sellerQrisPreviewState.objectUrl) URL.revokeObjectURL(sellerQrisPreviewState.objectUrl);
      const nextUrl = URL.createObjectURL(blob);
      sellerQrisPreviewState = { cacheKey, objectUrl: nextUrl };
      qrisPreview.innerHTML = `<img src="${nextUrl}" alt="QRIS Manual Mitra" />`;
    } catch {
      qrisPreview.innerHTML = '<span>QRIS tersimpan</span>';
    }
  } else if (pay.qris_image_url && /^https?:\/\//i.test(pay.qris_image_url)) {
    qrisPreview.innerHTML = `<img src="${escapeHtml(pay.qris_image_url)}" alt="QRIS Manual Mitra" referrerpolicy="no-referrer" />`;
    qrisDeleteBtn?.classList.remove('hidden');
    if (qrisStatus && !qrisStatus.dataset.busy) {
      qrisStatus.style.color = '#14734c';
      qrisStatus.textContent = 'QRIS lama (dari tautan) masih aktif. Unggah gambar baru untuk menyimpannya terkompresi di server.';
    }
  } else {
    if (sellerQrisPreviewState.objectUrl) {
      URL.revokeObjectURL(sellerQrisPreviewState.objectUrl);
      sellerQrisPreviewState = { cacheKey: '', objectUrl: '' };
    }
    qrisPreview.innerHTML = '<span>Belum ada QRIS</span>';
    qrisDeleteBtn?.classList.add('hidden');
    if (qrisStatus && !qrisStatus.dataset.busy) {
      qrisStatus.style.color = '';
      qrisStatus.textContent = 'Unggah gambar QRIS merchant Anda. Otomatis dikompresi tajam (maks 900×1200 px, target ≤ 140 KB) agar mudah dipindai & ringan di server.';
    }
  }
}

function renderSellerCatalog() {
  const sf = state.sellerStorefront || {};
  const pay = sf.payment_config || {};
  const catCfg = state.sellerCatalogConfig || sf.catalog_config || {
    enabled_event_types: EVENT_TYPE_OPTIONS.map((x) => x.value),
    enabled_categories: [...STYLE_CATEGORY_OPTIONS]
  };
  const enabledEvents = new Set(catCfg.enabled_event_types || EVENT_TYPE_OPTIONS.map((x) => x.value));
  const enabledCats = new Set(catCfg.enabled_categories || STYLE_CATEGORY_OPTIONS);
  document.querySelectorAll('#seller-catalog-config-form input[name="enabledEventTypes"]').forEach((cb) => {
    cb.checked = enabledEvents.has(cb.value);
  });
  document.querySelectorAll('#seller-catalog-config-form input[name="enabledCategories"]').forEach((cb) => {
    cb.checked = enabledCats.has(cb.value);
  });

  const identifier = sf.seller_domain || sf.seller_id || '';
  const targetHost = getCanonicalSellerHost(identifier);
  $('#storefront-domain-label').textContent = identifier
    ? (isLocalFrontendHost() ? `Domain / Etalase publik: ${identifier}` : `Memeriksa subdomain ${targetHost || identifier}...`)
    : 'Etalase publik seller';
  $('#sf-hero-title').value = sf.hero_title || '';
  $('#sf-tagline').value = sf.brand_tagline || '';
  $('#sf-whatsapp').value = sf.whatsapp_number || '';
  $('#sf-instagram').value = sf.instagram_handle || '';
  $('#sf-address').value = sf.office_address || '';
  $('#sf-brand-color').value = sf.brand_color || '#1c1917';
  $('#sf-accent-color').value = sf.accent_color || '#d4a84f';
  $('#sf-about').value = sf.about_text || '';
  $('#sf-selfedit-delta').value = Number(sf.self_edit_price_delta ?? 50000);
  $('#sf-qris-mode').value = pay.qris_mode || 'pending_setup';
  $('#sf-qris-provider').value = pay.qris_provider || 'custom_qris';
  $('#sf-qris-merchant-id').value = pay.qris_merchant_id || '';
  $('#sf-qris-create-ep').value = pay.qris_create_endpoint || '';
  $('#sf-qris-status-ep').value = pay.qris_status_endpoint || '';
  $('#sf-qris-api-key').value = '';
  $('#sf-qris-api-key-hint').textContent = pay.has_qris_api_key ? `Terpasang (${pay.qris_api_key_masked})` : 'Belum diatur';
  $('#sf-qris-webhook-secret').value = '';
  $('#sf-qris-webhook-hint').textContent = pay.has_qris_webhook_secret
    ? `Terpasang (${pay.qris_webhook_secret_masked}) · Webhook: /api/payments/webhook/qris/partner/${sf.seller_id || 'SELLER_ID'}`
    : `Webhook mitra: /api/payments/webhook/qris/partner/${sf.seller_id || 'SELLER_ID'}`;
  $('#sf-qris-static-payload').value = '';
  $('#sf-qris-static-hint').textContent = pay.has_qris_static_payload ? 'String EMVCo QRIS statis sudah tersimpan di server.' : 'Opsional jika memakai QRIS statis mitra.';
  $('#sf-bank-name').value = pay.bank_name || '';
  $('#sf-bank-no').value = pay.bank_account_no || '';
  $('#sf-bank-owner').value = pay.bank_account_name || '';
  renderSellerMediaPreviews(sf);
  if (identifier && !isMitraWo()) {
    $('#open-storefront-link').href = buildStorefrontUrl(identifier);
    resolveStorefrontLink(identifier).then((info) => {
      const currentId = state.sellerStorefront?.seller_domain || state.sellerStorefront?.seller_id || '';
      if (currentId !== identifier) return;
      $('#open-storefront-link').href = info.recommended_url;
      $('#storefront-domain-label').textContent = info.subdomain_ready
        ? `Subdomain aktif: ${info.subdomain_url}`
        : (isLocalFrontendHost()
          ? `Mode lokal · Link etalase: ${info.query_url}`
          : `Subdomain ${info.target_host || identifier} belum aktif · Fallback URL query aktif`);
    }).catch(() => {});
  }
  renderSellerCatalogGrid();
}

// =============================================================================
// WORKSPACE TASKS, GUESTS & RSVPS
// =============================================================================
async function downloadInvitationArchive(endpointPath, fallbackName, statusEl = null, buttonEl = null) {
  const prevText = buttonEl?.textContent || '';
  try {
    if (buttonEl) {
      buttonEl.disabled = true;
      buttonEl.textContent = 'Menyiapkan…';
    }
    if (statusEl) {
      statusEl.style.color = '#6e5f4f';
      statusEl.textContent = 'Sedang mengemas file undangan Anda…';
    }
    const response = await fetch(`${API_URL}${endpointPath}`, {
      headers: { Authorization: `Bearer ${state.token}` }
    });
    if (!response.ok) {
      const errBody = await response.json().catch(() => ({}));
      throw new Error(errBody?.message || 'Gagal mengunduh berkas undangan.');
    }
    const blob = await response.blob();
    const disp = response.headers.get('Content-Disposition') || '';
    const match = disp.match(/filename="?([^";\n]+)"?/i);
    const filename = match?.[1] || fallbackName;
    const blobUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = blobUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(blobUrl), 2500);
    if (statusEl) {
      statusEl.style.color = '#14734c';
      statusEl.textContent = `✓ Berhasil mengunduh ${filename}`;
    }
  } catch (error) {
    if (statusEl) {
      statusEl.style.color = '#b42318';
      statusEl.textContent = error.message || 'Gagal mengunduh berkas undangan.';
    } else {
      showError(error);
    }
  } finally {
    if (buttonEl) {
      buttonEl.disabled = false;
      buttonEl.textContent = prevText;
    }
  }
}

function invitationExpiryBadge(item) {
  if (item.is_expired) {
    return '<span class="status-pill disabled">Kedaluwarsa (30 hari selesai)</span>';
  }
  const days = Number.isFinite(Number(item.days_remaining)) ? Number(item.days_remaining) : 30;
  if (days <= 7) {
    return `<span class="status-pill" style="background:#fef3c7;color:#92400e">Sisa ${days} hari · Segera arsipkan</span>`;
  }
  return `<span class="status-pill active">Masa Aktif: Sisa ${days} hari</span>`;
}

function renderWorkspaceCard(task) {
  const started = task.workspace_status === 'in_progress';
  const done = task.workspace_status === 'completed';
  const expired = Boolean(task.is_expired);
  const pubUrl = task.public_slug && !expired ? buildPublicInvitationUrl(task.template_slug, task.public_slug) : '';
  return `
    <article class="workspace-task">
      <div>
        <div class="workspace-badges">
          <span class="status-pill ${done ? 'active' : started ? 'active' : 'disabled'}">${done ? 'Selesai' : started ? 'Sedang dikerjakan' : 'Belum dimulai'}</span>
          ${task.is_published && !expired ? `<span class="status-pill active">Publik · ${task.view_count || 0} views</span>` : '<span class="status-pill disabled">Draft / Nonaktif</span>'}
          ${invitationExpiryBadge(task)}
          ${task.allow_client_edit ? '<span class="status-pill active">Edit Klien: Aktif</span>' : ''}
          <span class="status-pill" style="background:#f0f2f5;color:#475467">${task.guest_count || 0} tamu · ${task.rsvp_count || 0} RSVP</span>
        </div>
        <h3>${escapeHtml(task.company_name)}</h3>
        <p>ID klien: ${escapeHtml(task.client_code || '-')} · Template: ${escapeHtml(task.template_name)}</p>
        <small>Deadline: ${dateText(task.deadline)}${task.expires_at ? ` · Aktif s/d: ${dateText(task.expires_at)}` : ''}${task.public_slug ? ` · Slug: ${escapeHtml(task.public_slug)}` : ''}</small>
      </div>
      <div class="workspace-task-actions">
        <button class="table-action primary-action" data-start-workspace="${task.client_id}">${started || done ? 'Buka Design Studio' : 'Kerjakan di Studio'}</button>
        <button class="table-action ${task.allow_client_edit ? 'lime-action' : ''}" data-toggle-client-edit="${task.client_id}" data-next-allow="${task.allow_client_edit ? '0' : '1'}">${task.allow_client_edit ? 'Kunci Edit Klien' : 'Izinkan Klien Edit'}</button>
        ${task.is_published && pubUrl ? `<button class="table-action lime-action" data-copy-public-link="${escapeHtml(pubUrl)}">Salin Link WA</button>` : ''}
        ${!expired && task.template_slug ? `<button class="table-action" data-export-ws-html="${task.client_id}" title="Download 1 file HTML (aset dari server utama)">⬇ HTML</button>` : ''}
        ${!expired && task.template_slug ? `<button class="table-action" data-export-ws-zip="${task.client_id}" title="Download paket ZIP mandiri lengkap">📦 ZIP</button>` : ''}
        <button class="table-action" data-extend-ws-expiry="${task.client_id}" title="Perpanjang masa aktif +30 hari">+30 Hari</button>
        <button class="table-action" data-manage-guests="${task.client_id}">Tamu &amp; RSVP</button>
        ${started ? `<button class="table-action" data-complete-workspace="${task.client_id}">Tandai selesai</button>` : ''}
        ${done ? `<button class="table-action" data-reopen-workspace="${task.client_id}">Buka lagi</button>` : ''}
      </div>
    </article>
  `;
}

function renderClientWorkspace(tasks, completed = []) {
  state.workspaceTasks = tasks;
  state.workspaceCompleted = completed;
  $('#workspace-task-list').innerHTML = tasks.length
    ? tasks.map(renderWorkspaceCard).join('')
    : '<article class="panel workspace-empty"><h3>Semua tugas aktif selesai</h3><p class="muted">Buat klien baru di Manajemen Klien untuk memulai undangan baru.</p></article>';
  $('#workspace-completed-heading').classList.toggle('hidden', !completed.length);
  $('#workspace-completed-list').innerHTML = completed.map(renderWorkspaceCard).join('');
}

async function loadClientWorkspace() {
  const data = await api('/client-workspace');
  renderClientWorkspace(data.tasks || [], data.completed || []);
}

// =============================================================================
// PERSONALIZATION TEMPLATES, FONT STYLES & MESSAGE RENDERER
// =============================================================================
const GUEST_FONT_OPTIONS = [
  { label: 'Cormorant Garamond (Serif Elegan)', value: "'Cormorant Garamond', Georgia, serif" },
  { label: 'Great Vibes (Kaligrafi Mewah)', value: "'Great Vibes', cursive" },
  { label: 'Playfair Display (Klasik Editorial)', value: "'Playfair Display', Georgia, serif" },
  { label: 'Cinzel (Kerajaan / Adat)', value: "'Cinzel', Georgia, serif" },
  { label: 'Dancing Script (Romantis Halus)', value: "'Dancing Script', cursive" },
  { label: 'Marcellus (Tradisional Rapi)', value: "'Marcellus', Georgia, serif" },
  { label: 'Plus Jakarta Sans (Modern Bersih)', value: "'Plus Jakarta Sans', sans-serif" }
];

const MESSAGE_PRESETS = {
  formal_islami: `Assalamu’alaikum Warahmatullahi Wabarakatuh

Kepada Yth.
*{sapaan} {nama_tamu}*
di tempat

Dengan memohon rahmat dan ridho Allah SWT, tanpa mengurangi rasa hormat, perkenankan kami mengundang *{sapaan} {nama_tamu}* untuk menghadiri acara *{jenis_acara}* kami:

*{nama_mempelai}*

Hari / Tanggal : {tanggal_acara}
Waktu          : {waktu_acara}
Lokasi         : {lokasi_acara}
Alamat         : {alamat_acara}

Untuk informasi lengkap acara, petunjuk lokasi, serta konfirmasi kehadiran, silakan membuka tautan undangan digital khusus untuk Anda di bawah ini:
{link_undangan}

Merupakan suatu kehormatan dan kebahagiaan bagi kami apabila *{sapaan} {nama_tamu}* berkenan hadir serta memberikan doa restu.

Wassalamu’alaikum Warahmatullahi Wabarakatuh
Hormat kami,
*{nama_mempelai}*`,

  formal_umum: `Kepada Yth.
*{sapaan} {nama_tamu}*
di tempat

Dengan penuh rasa syukur dan kebahagiaan, kami bermaksud mengundang *{sapaan} {nama_tamu}* untuk hadir dan memberikan doa restu pada acara *{jenis_acara}* kami:

*{nama_mempelai}*

Hari / Tanggal : {tanggal_acara}
Waktu          : {waktu_acara}
Tempat         : {lokasi_acara}
Alamat         : {alamat_acara}
Kuota Undangan : {maks_tamu} orang

Detail acara, peta lokasi, dan formulir konfirmasi kehadiran (RSVP) dapat dibuka melalui tautan undangan khusus berikut:
{link_undangan}

Kehadiran dan doa restu *{sapaan} {nama_tamu}* sangat berarti bagi kami. Terima kasih.

Salam hangat,
*{nama_mempelai}*`,

  hangat_santai: `Halo *{sapaan} {nama_tamu}*!

Kabar bahagia nih — kami akan melangsungkan acara *{jenis_acara}* *{nama_mempelai}* dan pastinya belum lengkap tanpa kehadiran kamu!

Catat jadwalnya ya:
Tanggal : {tanggal_acara}
Waktu   : {waktu_acara}
Lokasi  : {lokasi_acara} ({alamat_acara})

Buka undangan digital personal untuk *{nama_tamu}* di sini ya (ada peta lokasi & kolom ucapan juga):
{link_undangan}

Ditunggu banget kehadirannya & mohon doanya ya!

Salam hangat,
*{nama_mempelai}*`,

  adat_keluarga: `Salam Sejahtera & Hormat Kami,

Kepada Yang Kami Hormati,
*{sapaan} {nama_tamu}* ({grup_tamu})
di tempat

Dengan memohon berkat Tuhan Yang Maha Esa serta restu keluarga besar, kami mengundang *{sapaan} {nama_tamu}* untuk berkenan menghadiri prosesi *{jenis_acara}* kami:

*{nama_mempelai}*

Hari / Tanggal : {tanggal_acara}
Pukul          : {waktu_acara}
Bertempat di   : {lokasi_acara}
Alamat Lengkap : {alamat_acara}

Tautan undangan digital khusus atas nama *{sapaan} {nama_tamu}*:
{link_undangan}

Besar harapan kami atas kehadiran serta doa restu *{sapaan} {nama_tamu}*. Atas perhatiannya kami haturkan terima kasih.

Hormat kami yang berbahagia,
*{nama_mempelai}*`
};

function defaultShareConfig(order = {}) {
  const existing = order.share_config || {};
  return {
    couple_names: existing.couple_names || order.invitation_title || order.company_name || 'Nama Mempelai',
    event_title: existing.event_title || 'Pernikahan',
    event_date: existing.event_date || (order.deadline ? dateText(order.deadline) : 'Sabtu, 20 Desember 2026'),
    event_time: existing.event_time || '09.00 WIB – Selesai',
    venue_name: existing.venue_name || 'Gedung Acara',
    venue_address: existing.venue_address || 'Alamat lokasi acara',
    guest_font_family: existing.guest_font_family || "'Cormorant Garamond', Georgia, serif",
    guest_font_style: existing.guest_font_style || 'classic_serif',
    message_preset: existing.message_preset || 'formal_islami',
    message_template: existing.message_template || MESSAGE_PRESETS.formal_islami
  };
}

function buildPersonalizedGuestMessage(config, guest, inviteUrl) {
  const tpl = config.message_template || MESSAGE_PRESETS[config.message_preset] || MESSAGE_PRESETS.formal_islami;
  const replacements = {
    '{sapaan}': guest.salutation || 'Bapak/Ibu/Saudara/i',
    '{nama_tamu}': guest.guest_name || 'Tamu Undangan',
    '{grup_tamu}': guest.guest_group || 'Umum',
    '{nama_mempelai}': config.couple_names || 'Mempelai',
    '{jenis_acara}': config.event_title || 'Pernikahan',
    '{tanggal_acara}': config.event_date || '-',
    '{waktu_acara}': config.event_time || '-',
    '{lokasi_acara}': config.venue_name || '-',
    '{alamat_acara}': config.venue_address || '-',
    '{link_undangan}': inviteUrl || '(Link aktif setelah undangan dipublikasikan)',
    '{maks_tamu}': String(guest.max_pax || 2)
  };
  let output = tpl;
  Object.entries(replacements).forEach(([token, value]) => {
    output = output.split(token).join(value);
  });
  return output;
}

function updateClientPersonalizationPreview() {
  const ctx = state.activeGuestContext;
  if (!ctx || ctx.mode !== 'client') return;
  const cfg = readClientShareForm();
  const sampleGuest = (ctx.guests && ctx.guests[0]) || {
    salutation: 'Bapak',
    guest_name: 'Budi Santoso',
    guest_group: 'Keluarga',
    max_pax: 2
  };
  const fullDisplay = `${sampleGuest.salutation} ${sampleGuest.guest_name}`.trim();
  const fontCard = $('#client-font-preview-name');
  if (fontCard) {
    fontCard.textContent = fullDisplay;
    fontCard.style.fontFamily = cfg.guest_font_family;
    fontCard.style.textTransform = cfg.guest_font_style === 'royal_caps' ? 'uppercase' : 'none';
    fontCard.style.letterSpacing = cfg.guest_font_style === 'royal_caps' ? '0.12em' : '0';
    fontCard.style.fontStyle = cfg.guest_font_style === 'classic_serif' ? 'italic' : 'normal';
    fontCard.style.fontSize = cfg.guest_font_style === 'romantic_script' ? '2rem' : '1.55rem';
  }
  const sampleUrl = ctx.publicSlug
    ? buildPublicInvitationUrl(ctx.templateSlug, ctx.publicSlug, fullDisplay)
    : `https://undangan.anda/?invitation=slug-undangan&to=${encodeURIComponent(fullDisplay)}`;
  const msgPreview = $('#client-msg-live-preview');
  if (msgPreview) msgPreview.textContent = buildPersonalizedGuestMessage(cfg, sampleGuest, sampleUrl);
}

function readClientShareForm() {
  return {
    couple_names: $('#cp-couple-names')?.value.trim() || '',
    event_title: $('#cp-event-title')?.value.trim() || 'Pernikahan',
    event_date: $('#cp-event-date')?.value.trim() || '',
    event_time: $('#cp-event-time')?.value.trim() || '',
    venue_name: $('#cp-venue-name')?.value.trim() || '',
    venue_address: $('#cp-venue-address')?.value.trim() || '',
    guest_font_family: $('#cp-guest-font')?.value || "'Cormorant Garamond', Georgia, serif",
    guest_font_style: $('#cp-guest-font-style')?.value || 'classic_serif',
    message_preset: $('#cp-msg-preset')?.value || 'formal_islami',
    message_template: $('#cp-msg-template')?.value || MESSAGE_PRESETS.formal_islami,
    hide_photos: Boolean($('#cp-hide-photos')?.checked)
  };
}

function fillClientShareForm(cfg) {
  if (!$('#cp-couple-names')) return;
  $('#cp-couple-names').value = cfg.couple_names || '';
  $('#cp-event-title').value = cfg.event_title || 'Pernikahan';
  $('#cp-event-date').value = cfg.event_date || '';
  $('#cp-event-time').value = cfg.event_time || '';
  $('#cp-venue-name').value = cfg.venue_name || '';
  $('#cp-venue-address').value = cfg.venue_address || '';
  $('#cp-guest-font').value = cfg.guest_font_family || "'Cormorant Garamond', Georgia, serif";
  $('#cp-guest-font-style').value = cfg.guest_font_style || 'classic_serif';
  $('#cp-msg-preset').value = cfg.message_preset || 'formal_islami';
  $('#cp-msg-template').value = cfg.message_template || MESSAGE_PRESETS.formal_islami;
  if ($('#cp-hide-photos')) $('#cp-hide-photos').checked = Boolean(cfg.hide_photos);
  updateClientPersonalizationPreview();
}

function switchClientPortalPanelTab(tabName) {
  document.querySelectorAll('#client-portal-tabs [data-cp-tab]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.cpTab === tabName);
  });
  ['personalize', 'guests', 'rsvps', 'checkin'].forEach((id) => {
    const el = $(`#cp-tab-${id}`);
    if (el) el.classList.toggle('hidden', id !== tabName);
  });
  if (tabName !== 'checkin') stopQrCameraScanner();
}

let activeQrStream = null;
let activeQrRaf = null;

function stopQrCameraScanner() {
  if (activeQrRaf) { cancelAnimationFrame(activeQrRaf); activeQrRaf = null; }
  if (activeQrStream) {
    activeQrStream.getTracks().forEach((t) => t.stop());
    activeQrStream = null;
  }
  const box = $('#cp-qr-video-box');
  if (box) box.classList.add('hidden');
  const btn = $('#cp-checkin-cam-btn');
  if (btn) btn.textContent = 'Scan Kamera QR';
}

function renderClientCheckinTab() {
  const ctx = state.activeGuestContext;
  if (!ctx || ctx.mode !== 'client') return;
  const guests = ctx.guests || [];
  const checkedIn = guests.filter((g) => Boolean(g.checked_in_at));
  const totalPax = checkedIn.reduce((sum, g) => sum + Number(g.checked_in_pax || g.max_pax || 1), 0);
  const statsEl = $('#cp-checkin-stats');
  if (statsEl) {
    statsEl.innerHTML = `<span><strong>${checkedIn.length}</strong> / ${guests.length} tamu sudah hadir</span> · <span style="color:#14734c"><strong>${totalPax}</strong> total orang masuk</span>`;
  }
  const listEl = $('#cp-checkin-list');
  if (!listEl) return;
  const q = ($('#cp-checkin-search')?.value || '').trim().toLowerCase();
  const filtered = guests.filter((g) => !q || `${g.salutation} ${g.guest_name} ${g.checkin_code || ''} ${g.guest_group}`.toLowerCase().includes(q));
  listEl.innerHTML = filtered.length ? filtered.map((g) => {
    const fullName = `${g.salutation || ''} ${g.guest_name}`.trim();
    const done = Boolean(g.checked_in_at);
    return `
      <div class="guest-row">
        <div>
          <strong>${escapeHtml(fullName)} ${g.checkin_code ? `<span class="checkin-code-pill">${escapeHtml(g.checkin_code)}</span>` : ''} <span class="status-pill ${done ? 'active' : 'disabled'}">${done ? `Hadir (${g.checked_in_pax || 1} org)` : 'Belum hadir'}</span></strong>
          <small>${escapeHtml(g.guest_group || 'Umum')} · Kuota ${g.max_pax || 2} org${done ? ` · Check-in ${dateText(g.checked_in_at, true)}` : ''}</small>
        </div>
        <div class="guest-row-actions">
          <button type="button" class="table-action ${done ? '' : 'wa-action'}" data-cp-checkin-guest="${g.id}" data-undo="${done ? '1' : '0'}" data-pax="${g.max_pax || 2}">${done ? 'Batalkan' : 'Check-in Hadir'}</button>
        </div>
      </div>
    `;
  }).join('') : '<p class="muted">Belum ada tamu terdaftar untuk check-in.</p>';
}

function renderClientPersonalizedGuestList() {
  const ctx = state.activeGuestContext;
  if (!ctx || ctx.mode !== 'client') return;
  const guests = ctx.guests || [];
  const cfg = ctx.shareConfig || defaultShareConfig({});
  const search = ($('#client-guest-search')?.value || '').trim().toLowerCase();
  const filtered = guests.filter((g) => !search || `${g.salutation} ${g.guest_name} ${g.guest_group} ${g.phone || ''}`.toLowerCase().includes(search));
  const sentCount = guests.filter((g) => g.sent_status === 'sent').length;

  const statsEl = $('#client-guest-stats');
  if (statsEl) {
    statsEl.innerHTML = `<span><strong>${guests.length}</strong> total tamu</span> · <span style="color:#14734c"><strong>${sentCount}</strong> terkirim</span> · <span><strong>${guests.length - sentCount}</strong> belum dikirim</span>`;
  }

  $('#client-guest-list').innerHTML = filtered.length ? filtered.map((g) => {
    const fullName = `${g.salutation || ''} ${g.guest_name}`.trim();
    const inviteUrl = ctx.publicSlug ? buildPublicInvitationUrl(ctx.templateSlug, ctx.publicSlug, fullName) : '';
    const msg = buildPersonalizedGuestMessage(cfg, g, inviteUrl);
    const isSent = g.sent_status === 'sent';
    return `
      <div class="guest-card-row" data-guest-card="${g.id}">
        <div class="guest-card-top">
          <div>
            <strong>${escapeHtml(fullName)} ${g.checkin_code ? `<span class="checkin-code-pill">${escapeHtml(g.checkin_code)}</span>` : ''} <span class="status-pill ${isSent ? 'active' : 'disabled'}">${isSent ? 'Terkirim' : 'Belum dikirim'}</span></strong>
            <small style="display:block;color:#667085;margin-top:.2rem">${escapeHtml(g.guest_group)} · Kuota ${g.max_pax} org${g.phone ? ` · WA: ${escapeHtml(g.phone)}` : ' · Belum ada no. HP'}${g.checked_in_at ? ` · Hadir (${g.checked_in_pax || 1} org)` : ''}${g.notes ? ` · ${escapeHtml(g.notes)}` : ''}</small>
          </div>
          <div class="guest-row-actions">
            ${g.phone ? `<button type="button" class="table-action wa-action" data-send-wa-guest="${g.id}">Kirim WhatsApp</button>` : ''}
            <button type="button" class="table-action lime-action" data-copy-guest-msg="${g.id}">Salin Pesan</button>
            ${inviteUrl ? `<button type="button" class="table-action" data-copy-guest-link="${escapeHtml(inviteUrl)}" data-guest-label="${escapeHtml(fullName)}">Salin Link</button>` : ''}
            <button type="button" class="table-action" data-toggle-guest-preview="${g.id}">Lihat Pesan</button>
            <button type="button" class="table-action" data-toggle-sent-guest="${g.id}" data-next-sent="${isSent ? 'pending' : 'sent'}">${isSent ? 'Tandai Belum' : 'Tandai Terkirim'}</button>
            <button type="button" class="table-action danger-action" data-delete-guest="${g.id}">Hapus</button>
          </div>
        </div>
        <div class="guest-card-msg hidden" id="guest-msg-preview-${g.id}">${escapeHtml(msg)}</div>
      </div>
    `;
  }).join('') : '<p class="muted">Belum ada data tamu yang tersimpan. Isi form di atas untuk menambahkan tamu pertama Anda.</p>';
}

async function openGuestRsvpPanel(clientId, mode = 'seller', initialTab = 'guests') {
  const list = mode === 'seller' ? [...state.workspaceTasks, ...state.workspaceCompleted] : (state.clientPortal?.orders || []);
  const item = list.find((entry) => Number(entry.client_id || entry.id) === Number(clientId));
  if (!item) return;

  const endpoint = mode === 'seller' ? `/client-workspace/${clientId}/guests` : `/client-portal/orders/${clientId}/guests`;
  const data = await api(endpoint);
  const shareConfig = defaultShareConfig({ ...item, share_config: data.shareConfig || item.share_config });

  state.activeGuestContext = {
    clientId: Number(clientId),
    mode,
    name: item.company_name,
    templateSlug: item.template_slug,
    publicSlug: item.public_slug,
    isPublished: Boolean(item.is_published),
    shareConfig,
    guests: data.guests || [],
    rsvps: data.rsvps || []
  };

  const panel = mode === 'seller' ? $('#guest-rsvp-panel') : $('#client-guest-rsvp-panel');
  const titleEl = mode === 'seller' ? $('#guest-rsvp-title') : $('#client-guest-rsvp-title');
  const metaEl = mode === 'seller' ? $('#guest-rsvp-meta') : $('#client-guest-rsvp-meta');
  const rsvpBox = mode === 'seller' ? $('#rsvp-list') : $('#client-rsvp-list');

  titleEl.textContent = mode === 'client' ? `Personalisasi & Daftar Tamu · ${item.company_name}` : `Tamu & RSVP · ${item.company_name}`;
  metaEl.textContent = item.is_published && item.public_slug
    ? `Link aktif: ?invitation=${item.public_slug}`
    : 'Publikasikan undangan di Design Studio agar link tamu dapat dibuka publik.';

  if (mode === 'client') {
    fillClientShareForm(shareConfig);
    renderClientPersonalizedGuestList();
    renderClientCheckinTab();
    switchClientPortalPanelTab(initialTab);
  } else {
    const presetSel = $('#seller-wa-preset');
    if (presetSel && shareConfig?.message_preset) presetSel.value = shareConfig.message_preset;
    const copyStatus = $('#seller-copy-status');
    if (copyStatus) copyStatus.textContent = '';
    renderSellerGuestList();
  }

  rsvpBox.innerHTML = (data.rsvps || []).length ? data.rsvps.map((r) => `
    <div class="guest-row">
      <div>
        <strong>${escapeHtml(r.guest_name)} <span class="status-pill ${r.attendance === 'hadir' ? 'active' : 'disabled'}">${escapeHtml(statusText(r.attendance))} (${r.guest_count})</span></strong>
        <small>${escapeHtml(r.message || 'Tanpa ucapan.')} · ${dateText(r.created_at, true)}</small>
      </div>
      ${mode === 'seller' ? `<button type="button" class="table-action danger-action" data-delete-rsvp="${r.id}">Hapus</button>` : ''}
    </div>
  `).join('') : '<p class="muted">Belum ada konfirmasi RSVP masuk.</p>';

  panel.classList.remove('hidden');
  panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function normalizeWaPhone(raw) {
  let digits = String(raw || '').replace(/[^\d]/g, '');
  if (!digits) return '';
  if (digits.startsWith('0')) digits = `62${digits.slice(1)}`;
  else if (digits.startsWith('8')) digits = `62${digits}`;
  return digits;
}

function getSellerShareConfig(ctx) {
  const preset = $('#seller-wa-preset')?.value || ctx?.shareConfig?.message_preset || 'formal_islami';
  const base = ctx?.shareConfig || {};
  return {
    ...base,
    message_preset: preset,
    message_template: MESSAGE_PRESETS[preset] || base.message_template || MESSAGE_PRESETS.formal_islami
  };
}

function renderSellerGuestList() {
  const ctx = state.activeGuestContext;
  const listEl = $('#guest-list');
  if (!ctx || ctx.mode !== 'seller' || !listEl) return;
  const q = ($('#seller-guest-search')?.value || '').trim().toLowerCase();
  const guests = (ctx.guests || []).filter((g) => {
    if (!q) return true;
    const hay = `${g.salutation || ''} ${g.guest_name || ''} ${g.guest_group || ''} ${g.phone || ''}`.toLowerCase();
    return hay.includes(q);
  });
  listEl.innerHTML = guests.length ? guests.map((g) => {
    const fullName = `${g.salutation || ''} ${g.guest_name}`.trim();
    const inviteUrl = ctx.publicSlug ? buildPublicInvitationUrl(ctx.templateSlug, ctx.publicSlug, fullName) : '';
    const done = Boolean(g.checked_in_at);
    return `
      <div class="guest-row">
        <div>
          <strong>${escapeHtml(fullName)} ${g.checkin_code ? `<span class="checkin-code-pill">${escapeHtml(g.checkin_code)}</span>` : ''} ${done ? `<span class="status-pill active">Hadir (${g.checked_in_pax || 1})</span>` : ''}</strong>
          <small>${escapeHtml(g.guest_group)} · Maks ${g.max_pax} org${g.phone ? ` · ${escapeHtml(g.phone)}` : ''}</small>
        </div>
        <div class="guest-row-actions">
          <button type="button" class="table-action ${done ? '' : 'wa-action'}" data-seller-checkin-guest="${g.id}" data-undo="${done ? '1' : '0'}" data-pax="${g.max_pax || 2}">${done ? 'Batal Hadir' : 'Check-in'}</button>
          ${inviteUrl ? `<button type="button" class="table-action lime-action" data-copy-guest-link="${escapeHtml(inviteUrl)}" data-guest-label="${escapeHtml(fullName)}">Salin Link</button>` : ''}
          ${inviteUrl ? `<button type="button" class="table-action" data-seller-copy-msg="${g.id}">Salin Pesan WA</button>` : ''}
          ${inviteUrl ? `<button type="button" class="table-action wa-action" data-seller-send-wa="${g.id}">Kirim WA ↗</button>` : ''}
          <button type="button" class="table-action danger-action" data-delete-guest="${g.id}">Hapus</button>
        </div>
      </div>
    `;
  }).join('') : `<p class="muted">${q ? 'Tidak ada tamu yang cocok dengan pencarian.' : 'Belum ada tamu terdaftar.'}</p>`;
}

// =============================================================================
// UPLOADS, INVOICE DESIGN, CLIENTS & INVOICES
// =============================================================================
function setWorkspaceUploadType(type) {
  const isImage = type === 'image';
  workspaceUploadType = type;
  $('#workspace-upload-title').textContent = isImage ? 'Upload gambar' : 'Upload musik';
  $('#workspace-upload-description').textContent = isImage ? 'Pilih gambar untuk kebutuhan undangan klien.' : 'Pilih musik untuk kebutuhan undangan klien.';
  $('#workspace-file-label').childNodes[0].nodeValue = isImage ? 'Pilih gambar' : 'Pilih musik';
  $('#workspace-file-input').accept = isImage ? 'image/*' : 'audio/*';
  $('#workspace-file-input').value = '';
  $('#workspace-file-status').textContent = 'Belum ada file yang dipilih.';
  $('#workspace-upload-error').textContent = '';
  renderWorkspaceUploadClientOptions();
  loadWorkspaceUploads().catch(showError);
  showView('workspace-upload');
}

function renderWorkspaceUploadClientOptions() {
  $('#workspace-upload-client').innerHTML = `<option value="">Pilih klien</option>${state.clients.map((c) => `<option value="${c.id}">${escapeHtml(c.company_name)}${c.client_code ? ` (${escapeHtml(c.client_code)})` : ''}</option>`).join('')}`;
}

function formatFileSize(bytes) {
  return bytes < 1024 * 1024 ? `${Math.ceil(bytes / 1024)} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function renderWorkspaceUploads() {
  const uploads = state.workspaceUploads.filter((u) => u.file_type === workspaceUploadType);
  $('#workspace-upload-list-caption').textContent = uploads.length ? `${uploads.length} file` : 'Belum ada file';
  $('#workspace-upload-list').innerHTML = uploads.length
    ? uploads.map((u) => `<article class="workspace-upload-item"><div><strong>${escapeHtml(u.original_name)}</strong><small>${escapeHtml(u.client_name)}${u.client_code ? ` · ${escapeHtml(u.client_code)}` : ''} · ${formatFileSize(Number(u.byte_size))} · ${dateText(u.created_at, true)}</small></div><div style="display:flex;gap:.45rem"><button class="table-action" data-download-workspace-upload="${u.id}">Unduh</button><button class="table-action danger-action" data-delete-workspace-upload="${u.id}">Hapus</button></div></article>`).join('')
    : '<p class="muted">Belum ada file untuk jenis ini.</p>';
}

async function loadWorkspaceUploads() {
  const data = await api('/workspace-uploads');
  state.workspaceUploads = data.uploads;
  renderWorkspaceUploads();
}

async function downloadWorkspaceUpload(uploadId) {
  const response = await fetch(`${API_URL}/workspace-uploads/${uploadId}/download`, { headers: { Authorization: `Bearer ${state.token}` } });
  if (!response.ok) throw new Error('File tidak dapat diunduh.');
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = '';
  link.click();
  URL.revokeObjectURL(url);
}

function renderInvoiceDesignPreview() {
  const businessName = $('#invoice-design-business').value || 'Nama bisnis';
  const primary = $('#invoice-design-primary').value || '#1f2937';
  const accent = $('#invoice-design-accent').value || '#d4a24c';
  const footer = $('#invoice-design-footer').value || 'Terima kasih atas kepercayaan Anda.';
  $('#invoice-design-preview').innerHTML = `<div class="invoice-design-sheet"><header style="background:${escapeHtml(primary)}"><strong>${escapeHtml(businessName)}</strong><span style="color:${escapeHtml(accent)}">INVOICE</span></header><div><small>DITAGIHKAN KEPADA</small><h3>Nama klien</h3><p>Layanan undangan digital</p><hr /><strong>Total &nbsp; Rp1.000.000</strong><footer>${escapeHtml(footer)}</footer></div></div>`;
}

function renderInvoiceDesign(design) {
  state.invoiceDesign = design;
  $('#invoice-design-business').value = design.business_name || '';
  $('#invoice-design-primary').value = design.primary_color || '#1f2937';
  $('#invoice-design-accent').value = design.accent_color || '#d4a24c';
  $('#invoice-design-footer').value = design.footer_note || '';
  $('#invoice-design-error').textContent = '';
  renderInvoiceDesignPreview();
}

async function loadInvoiceDesign() {
  const data = await api('/invoice-design');
  renderInvoiceDesign(data.design);
}

function renderClients() {
  $('#client-total').textContent = `${state.clients.length} klien`;
  $('#clients-table').innerHTML = state.clients.map((c) => `
    <tr>
      <td><strong>${escapeHtml(c.company_name)}</strong><small>${escapeHtml(c.client_code || '-')} · ${escapeHtml(c.template_name || c.project_name || 'Belum ada template')}${c.portal_email ? ` · Portal: ${escapeHtml(c.portal_email)}` : ''}</small></td>
      <td>${money(c.revenue, c.currency)}<small>${money(c.paid_total, c.currency)} dibayar · ${c.payment_method === 'tempo' ? 'Tempo' : 'Cash'}</small></td>
      <td>${dateText(c.deadline)}</td>
      <td><span class="status-pill ${c.latest_invoice_status === 'paid' ? 'active' : 'disabled'}">${c.invoice_count ? statusText(c.latest_invoice_status) : 'Belum ada'}</span><small>${c.invoice_count} invoice</small></td>
      <td><span class="status-pill ${c.status === 'active' ? 'active' : 'disabled'}">${statusText(c.status)}</span>${c.is_published ? '<small style="color:#14734c">● Publik</small>' : ''}</td>
      <td>
        <button class="table-action primary-action" data-quick-studio="${c.id}">Studio</button>
        <button class="table-action" data-invoice-client="${c.id}">Invoice</button>
        ${can('clients.manage') ? ` <button class="table-action" data-edit-client="${c.id}">Edit</button>` : ''}
      </td>
    </tr>
  `).join('') || '<tr><td colspan="6" class="muted">Belum ada klien.</td></tr>';
}

function renderSellerTopups() {
  if (!$('#seller-topup-list')) return;
  $('#seller-topup-list').innerHTML = state.sellerTopups.length
    ? state.sellerTopups.map((t) => `<li><div><strong>${escapeHtml(t.company_name)} · ${money(t.amount)}</strong><small>${escapeHtml(t.note || 'Tanpa catatan')} · ${dateText(t.created_at, true)}</small></div><div class="seller-topup-actions"><span class="status-pill ${t.status === 'approved' ? 'active' : t.status === 'rejected' ? 'disabled' : ''}">${t.status === 'pending' ? 'Diproses' : t.status === 'approved' ? 'Disetujui' : 'Ditolak'}</span>${t.status === 'pending' && can('clients.manage') ? `<button class="table-action" data-approve-topup="${t.id}">Setujui</button><button class="table-action danger-action" data-reject-topup="${t.id}">Tolak</button>` : ''}</div></li>`).join('')
    : '<li class="muted">Belum ada permintaan top up.</li>';
}

function renderStorefrontOrders() {
  const el = $('#seller-storefront-orders-list');
  if (!el) return;
  const orders = state.storefrontOrders || [];
  el.innerHTML = orders.length ? orders.map((o) => {
    const isNew = o.status === 'new';
    const statusLabel = o.status === 'converted' ? 'Jadi Klien' : o.status === 'rejected' ? 'Ditolak' : 'Baru Masuk';
    return `
      <div class="sf-order-row">
        <div>
          <strong>#ORD-${o.id} · ${escapeHtml(o.couple_names)} <span class="status-pill ${o.status === 'converted' ? 'active' : o.status === 'rejected' ? 'disabled' : ''}">${statusLabel}</span></strong>
          <small style="display:block;color:#667085;margin-top:.25rem">Pemesan: ${escapeHtml(o.buyer_name)} · WA: ${escapeHtml(o.buyer_phone)} · Template: ${escapeHtml(o.template_name || '-')} (${money(o.quoted_price || 0)})</small>
          <small style="display:block;color:#8791a1;margin-top:.15rem">Acara: ${dateText(o.event_date)} · Masuk: ${dateText(o.created_at, true)}${o.notes ? ` · Catatan: ${escapeHtml(o.notes)}` : ''}</small>
        </div>
        <div class="seller-topup-actions">
          ${o.buyer_phone ? `<a class="table-action wa-action template-preview-link" href="https://wa.me/${encodeURIComponent(o.buyer_phone)}" target="_blank" rel="noopener">Chat WA</a>` : ''}
          ${isNew && can('clients.manage') ? `<button type="button" class="table-action primary-action" data-convert-sf-order="${o.id}">Terima &amp; Buat Klien</button><button type="button" class="table-action danger-action" data-reject-sf-order="${o.id}">Tolak</button>` : ''}
        </div>
      </div>
    `;
  }).join('') : '<p class="muted" style="margin:1rem 0 0">Belum ada pesanan masuk dari etalase publik.</p>';
}

function renderCheckoutTransactions() {
  const el = $('#seller-checkout-tx-list');
  if (!el) return;
  const list = state.checkoutTransactions || [];
  el.innerHTML = list.length ? list.map((tx) => {
    const canConfirm = ['pending', 'awaiting_verification'].includes(tx.status);
    const pillClass = tx.status === 'paid' ? 'active' : tx.status === 'cancelled' ? 'disabled' : '';
    const statusLabel = ({
      pending: 'Menunggu Bayar',
      awaiting_verification: 'Ada Bukti Transfer',
      paid: 'Lunas · Aktif',
      expired: 'Kedaluwarsa',
      cancelled: 'Dibatalkan'
    })[tx.status] || tx.status;
    return `
      <div class="sf-order-row">
        <div>
          <strong>${escapeHtml(tx.order_ref)} · ${escapeHtml(tx.couple_names)} <span class="status-pill ${pillClass}">${statusLabel}</span></strong>
          <small style="display:block;color:#667085;margin-top:.25rem">
            ${escapeHtml(tx.template_name)} · Paket: <strong>${tx.package_tier === 'self_edit' ? 'Bebas Edit Sendiri' : 'Terima Beres'}</strong> · Total: <strong>${money(tx.total_amount)}</strong>${tx.unique_code ? ` (kode +${tx.unique_code})` : ''} · ${escapeHtml(tx.payment_method.toUpperCase())}
          </small>
          <small style="display:block;color:#8791a1;margin-top:.15rem">
            Pembeli: ${escapeHtml(tx.buyer_name)} (${escapeHtml(tx.client_email || '-')}) · WA: ${escapeHtml(tx.buyer_phone)} · ${dateText(tx.created_at, true)}
          </small>
        </div>
        <div class="seller-topup-actions">
          ${tx.has_proof ? `<button type="button" class="table-action" data-view-tx-proof="${tx.id}">Lihat Bukti</button>` : ''}
          ${canConfirm && can('clients.manage') ? `<button type="button" class="table-action wa-action" data-confirm-tx="${tx.id}">Konfirmasi Lunas &amp; Aktifkan</button><button type="button" class="table-action danger-action" data-cancel-tx="${tx.id}">Batalkan</button>` : ''}
        </div>
      </div>
    `;
  }).join('') : '<p class="muted" style="margin:1rem 0 0">Belum ada transaksi checkout dari website etalase Anda.</p>';
}

async function loadSellerData() {
  const wo = isMitraWo();
  syncPartnerTierVisibility();
  const [overview, clients, templates, topups, sfOrders, checkoutTx, myPlatformRev] = await Promise.all([
    api('/seller/overview'),
    api('/clients'),
    api('/client-templates'),
    api('/client-topups'),
    wo ? Promise.resolve({ orders: [] }) : api('/seller/storefront-orders').catch(() => ({ orders: [] })),
    wo ? Promise.resolve({ transactions: [] }) : api('/seller/checkout-transactions').catch(() => ({ transactions: [] })),
    api('/seller/platform-review').catch(() => ({ review: null, seller: null }))
  ]);
  renderSellerOverview(overview);
  if ($('#spr-name')) {
    const rev = myPlatformRev?.review;
    const sel = myPlatformRev?.seller;
    $('#spr-rating').value = String(rev?.rating || 5);
    $('#spr-name').value = rev?.author_name || state.profile?.name || '';
    $('#spr-role').value = rev?.author_role || (sel?.seller_name ? `${wo ? 'Mitra WO' : 'Owner'} · ${sel.seller_name}` : '');
    $('#spr-comment').value = rev?.comment || '';
  }
  state.clients = clients.clients;
  state.clientTemplates = templates.templates;
  state.sellerTopups = topups.topups;
  state.storefrontOrders = sfOrders.orders || [];
  state.checkoutTransactions = checkoutTx.transactions || [];
  renderClients();
  renderSellerTopups();
  if (!wo) {
    renderStorefrontOrders();
    renderCheckoutTransactions();
  }
  $('#add-client-button').classList.toggle('hidden', !can('clients.manage'));
}

function renderClientTemplateOptions(selected = '') {
  $('#client-template').innerHTML = `<option value="">Pilih template</option>${state.clientTemplates.map((t) => `<option value="${t.id}" data-price="${Number(t.selling_price || 0)}" ${Number(selected) === t.id ? 'selected' : ''}>${escapeHtml(t.name)}${t.selling_price ? ` — ${money(t.selling_price)}` : ''}</option>`).join('')}`;
}

function updateClientPaymentDueDate() {
  const isTempo = $('#client-payment-method').value === 'tempo';
  $('#client-payment-due-field').classList.toggle('hidden', !isTempo);
  $('#client-payment-due').required = isTempo;
  if (!isTempo) $('#client-payment-due').value = '';
}

function openClientForm(client = null) {
  $('#client-form').reset();
  $('#editing-client-id').value = client?.id || '';
  $('#client-form-title').textContent = client ? `Edit ${client.company_name}` : 'Tambah klien';
  $('#client-name').value = client?.company_name || '';
  $('#client-code').value = client?.client_code || '';
  $('#client-payment-method').value = client?.payment_method || 'cash';
  $('#client-payment-due').value = dateInputValue(client?.payment_due_date);
  $('#client-deadline').value = dateInputValue(client?.deadline);
  $('#client-revenue').value = client?.revenue ?? '';
  $('#client-status').value = client?.status || 'active';
  $('#client-portal-email').value = client?.portal_email || '';
  $('#client-portal-email').disabled = Boolean(client?.portal_email);
  $('#client-portal-password').value = '';
  renderClientTemplateOptions(client?.template_id);
  updateClientPaymentDueDate();
  $('#client-form-error').textContent = '';
  $('#client-form-panel').classList.remove('hidden');
}

function renderInvoices() {
  $('#invoice-list').innerHTML = state.invoices.length ? state.invoices.map((invoice) => {
    const isCash = invoice.payment_method === 'cash';
    const paymentNote = isCash ? 'Pembayaran cash · Lunas' : `Harus dibayar: ${dateText(invoice.due_date)}`;
    return `
      <div class="invoice-item">
        <div>
          <strong>${escapeHtml(invoice.invoice_number)} · ${money(invoice.amount, invoice.currency)}</strong>
          <p>${paymentNote}${invoice.notes ? ` · ${escapeHtml(invoice.notes)}` : ''}</p>
        </div>
        <div class="invoice-item-actions">
          <span class="status-pill ${invoice.status === 'paid' ? 'active' : 'disabled'}">${statusText(invoice.status)}</span>
          <button class="table-action" data-download-invoice="${invoice.id}">Unduh PDF</button>
          ${invoice.status === 'draft' && can('invoices.manage') ? `<button class="table-action" data-send-invoice="${invoice.id}">Tandai terkirim</button>` : ''}
          ${invoice.status !== 'paid' && can('invoices.manage') ? `<button class="table-action lime-action" data-mark-invoice-paid="${invoice.id}">Tandai lunas</button>` : ''}
        </div>
      </div>
    `;
  }).join('') : '<p class="muted">Belum ada invoice.</p>';
}

async function openInvoices(clientId) {
  const data = await api(`/clients/${clientId}/invoices`);
  state.invoices = data.invoices.map((invoice) => ({ ...invoice, payment_method: data.client.payment_method }));
  $('#invoice-client-name').textContent = `Invoice · ${data.client.company_name}`;
  $('#invoice-client-project').textContent = data.client.payment_method === 'cash'
    ? 'Pembayaran cash akan langsung tercatat lunas.'
    : `Tempo · jatuh tempo ${dateText(data.client.payment_due_date)}`;
  $('#invoice-form').reset();
  $('#invoice-client-id').value = clientId;
  $('#invoice-amount').value = data.client.revenue;
  $('#invoice-due-date').value = data.client.payment_method === 'tempo' ? dateInputValue(data.client.payment_due_date) : '';
  $('#invoice-due-date').disabled = true;
  $('#invoice-form-error').textContent = '';
  renderInvoices();
  $('#invoice-panel').classList.remove('hidden');
}

async function downloadClientInvoice(invoiceId) {
  try {
    const response = await fetch(`${API_URL}/invoices/${invoiceId}/pdf`, { headers: { Authorization: `Bearer ${state.token}` } });
    if (!response.ok) throw new Error('PDF invoice tidak dapat dibuat.');
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `invoice-${invoiceId}.pdf`;
    link.click();
    URL.revokeObjectURL(url);
  } catch (error) { showError(error); }
}

// =============================================================================
// CLIENT PORTAL
// =============================================================================
function ensureClientPortalUI() {
  if ($('#client-nav')) return;
  $('#seller-nav').insertAdjacentHTML('afterend', '<nav id="client-nav" class="hidden"><a class="active" href="#client-overview" data-view="client-overview">Ringkasan</a><a href="#client-orders" data-view="client-orders">Undangan &amp; Pesanan</a><a href="#client-templates" data-view="client-templates">Browse template</a></nav>');
  $('.content').insertAdjacentHTML('beforeend', `
    <section id="client-overview-view" class="view-section hidden">
      <div class="section-heading"><div><p class="eyebrow">Client portal</p><h2>Ringkasan akun</h2><p class="muted">Pantau saldo, status undangan digital, dan ajukan top up untuk pesanan Anda.</p></div></div>
      <div class="stats">
        <article><p>Saldo tersedia</p><strong id="client-balance">—</strong><span>Saldo dari semua pesanan</span></article>
        <article><p>Pesanan aktif</p><strong id="client-order-count">—</strong><span>Terhubung ke akun ini</span></article>
        <article><p>Top up diproses</p><strong id="client-topup-count">—</strong><span>Menunggu konfirmasi</span></article>
      </div>
      <div class="panels client-portal-panels">
        <article class="panel client-topup-panel">
          <div class="panel-title"><div><h2>Top up saldo</h2><span>Permintaan akan diproses oleh seller Anda.</span></div></div>
          <form id="client-topup-form" class="invoice-form">
            <label>Pesanan<select id="client-topup-order" required></select></label>
            <label>Nominal (IDR)<input id="client-topup-amount" type="number" min="1000" step="1000" required /></label>
            <label>Catatan<textarea id="client-topup-note" rows="2" placeholder="Contoh: Top up tambahan layanan"></textarea></label>
            <p id="client-topup-error" class="form-error"></p>
            <button type="submit">Kirim permintaan <span>→</span></button>
          </form>
        </article>
        <article class="panel">
          <div class="panel-title"><div><h2>Riwayat top up</h2><span>12 terbaru</span></div></div>
          <ul id="client-topup-list" class="activity-list"></ul>
        </article>
      </div>
      <article id="client-review-panel" class="panel seller-topup-panel" style="margin-top:1.15rem">
        <div class="panel-title"><div><h2>Beri Review untuk Seller Anda</h2><span>Ulasan Anda akan tampil di landing page etalase seller.</span></div></div>
        <form id="client-seller-review-form" class="user-form" style="margin-top:1rem">
          <label>Pilih Seller<select id="csr-seller" required></select></label>
          <label>Rating
            <select id="csr-rating">
              <option value="5" selected>★★★★★ (5 — Sangat Memuaskan)</option>
              <option value="4">★★★★☆ (4 — Bagus)</option>
              <option value="3">★★★☆☆ (3 — Cukup)</option>
              <option value="2">★★☆☆☆ (2 — Kurang)</option>
              <option value="1">★☆☆☆☆ (1 — Tidak Puas)</option>
            </select>
          </label>
          <label>Nama Tampilan (mis. Nama Mempelai)<input id="csr-name" required maxlength="160" placeholder="Contoh: Raka &amp; Dinda" /></label>
          <label>Keterangan / Tema Acara<input id="csr-role" maxlength="160" placeholder="Contoh: Pengantin · Template Bali Agung" /></label>
          <label style="grid-column:1/-1">Ulasan Anda<textarea id="csr-comment" rows="3" required minlength="10" maxlength="1000" placeholder="Ceritakan pengalaman Anda memesan undangan digital di studio ini..."></textarea></label>
          <p id="csr-status" class="form-error" style="grid-column:1/-1;color:#14734c"></p>
          <div class="form-actions"><button type="submit">Kirim Review ke Etalase Seller <span>→</span></button></div>
        </form>
      </article>
    </section>

    <section id="client-orders-view" class="view-section hidden">
      <div class="section-heading"><div><p class="eyebrow">Client portal</p><h2>Undangan &amp; Pesanan Saya</h2><p class="muted">Buka link undangan publik, kelola daftar tamu untuk link personal, dan baca ucapan RSVP tamu.</p></div></div>
      <p id="client-copy-status" class="form-error" style="color:#14734c"></p>
      <div id="client-order-list" class="client-order-list"></div>
      <article id="client-guest-rsvp-panel" class="panel invoice-panel hidden">
        <div class="panel-title">
          <div><h2 id="client-guest-rsvp-title">Personalisasi &amp; Daftar Tamu</h2><span id="client-guest-rsvp-meta"></span></div>
          <button id="close-client-guest-rsvp" class="icon-button">×</button>
        </div>
        <div id="client-portal-tabs" class="portal-tabs">
          <button type="button" class="active" data-cp-tab="personalize">1. Template Pesan &amp; Font Tamu</button>
          <button type="button" data-cp-tab="guests">2. Data Tamu &amp; Kirim Undangan</button>
          <button type="button" data-cp-tab="rsvps">3. RSVP &amp; Ucapan Masuk</button>
          <button type="button" data-cp-tab="checkin">4. Check-in QR Buku Tamu</button>
        </div>

        <div id="cp-tab-personalize">
          <div class="guest-rsvp-grid" style="margin-top:0">
            <form id="client-share-config-form" class="user-form" style="margin-top:0">
              <label>Nama Mempelai / Tuan Rumah<input id="cp-couple-names" required placeholder="Contoh: Raka Pratama &amp; Dinda Ayu" /></label>
              <label>Jenis Acara<input id="cp-event-title" required placeholder="Contoh: Akad &amp; Resepsi Pernikahan" /></label>
              <label>Hari &amp; Tanggal Acara<input id="cp-event-date" required placeholder="Contoh: Sabtu, 20 Desember 2026" /></label>
              <label>Waktu Acara<input id="cp-event-time" required placeholder="Contoh: 09.00 WIB – Selesai" /></label>
              <label>Nama Lokasi / Gedung<input id="cp-venue-name" required placeholder="Contoh: Gedung Graha Saba Buana" /></label>
              <label>Alamat Lengkap Lokasi<input id="cp-venue-address" required placeholder="Contoh: Jl. Letjen Suprapto No. 80B, Surakarta" /></label>
              <label>Template Font Nama Tamu
                <select id="cp-guest-font">
                  ${GUEST_FONT_OPTIONS.map((f) => `<option value="${escapeHtml(f.value)}">${escapeHtml(f.label)}</option>`).join('')}
                </select>
              </label>
              <label>Gaya Tampilan Nama Tamu
                <select id="cp-guest-font-style">
                  <option value="classic_serif">Klasik Elegan (Italic Serif)</option>
                  <option value="romantic_script">Kaligrafi Romantis (Script Besar)</option>
                  <option value="royal_caps">Kapital Kerajaan (Uppercase Spasi)</option>
                  <option value="modern_clean">Modern Bersih (Bold)</option>
                </select>
              </label>
              <label style="grid-column:1/-1">Preset Format Pesan Pengantar
                <select id="cp-msg-preset">
                  <option value="formal_islami">Formal Islami (Lengkap &amp; Sopan)</option>
                  <option value="formal_umum">Formal Umum / Nasional</option>
                  <option value="hangat_santai">Hangat &amp; Santai (Sahabat / Teman)</option>
                  <option value="adat_keluarga">Adat / Keluarga Besar</option>
                  <option value="custom">Tulis Format Kustom Sendiri</option>
                </select>
              </label>
              <div style="grid-column:1/-1">
                <span style="font-size:.76rem;font-weight:700;display:block;margin-bottom:.25rem">Sisipkan Variabel Otomatis (berubah sesuai tiap tamu):</span>
                <div class="token-bar" id="cp-token-bar">
                  <button type="button" class="token-btn" data-insert-token="{sapaan}">+{sapaan}</button>
                  <button type="button" class="token-btn" data-insert-token="{nama_tamu}">+{nama_tamu}</button>
                  <button type="button" class="token-btn" data-insert-token="{grup_tamu}">+{grup_tamu}</button>
                  <button type="button" class="token-btn" data-insert-token="{nama_mempelai}">+{nama_mempelai}</button>
                  <button type="button" class="token-btn" data-insert-token="{jenis_acara}">+{jenis_acara}</button>
                  <button type="button" class="token-btn" data-insert-token="{tanggal_acara}">+{tanggal_acara}</button>
                  <button type="button" class="token-btn" data-insert-token="{waktu_acara}">+{waktu_acara}</button>
                  <button type="button" class="token-btn" data-insert-token="{lokasi_acara}">+{lokasi_acara}</button>
                  <button type="button" class="token-btn" data-insert-token="{alamat_acara}">+{alamat_acara}</button>
                  <button type="button" class="token-btn" data-insert-token="{link_undangan}">+{link_undangan}</button>
                  <button type="button" class="token-btn" data-insert-token="{maks_tamu}">+{maks_tamu}</button>
                </div>
                <textarea id="cp-msg-template" rows="11" style="width:100%;font-size:.8rem;line-height:1.55" required></textarea>
              </div>
              <label style="grid-column:1/-1;display:flex;align-items:flex-start;gap:.65rem;padding:.75rem .9rem;border:1px solid var(--border);border-radius:12px;background:rgba(16,185,129,.08);cursor:pointer;text-transform:none;letter-spacing:0">
                <input id="cp-hide-photos" type="checkbox" style="width:18px;height:18px;margin-top:2px;flex-shrink:0;accent-color:#0f766e" />
                <span style="font-size:.82rem;line-height:1.45;font-weight:500">
                  <strong style="display:block;font-size:.85rem">Mode Syar'i · Sembunyikan Foto Mempelai &amp; Galeri</strong>
                  <span class="muted" style="font-size:.76rem">Aktifkan jika ingin undangan tampil tanpa foto (diganti monogram kaligrafi). Nonaktifkan kapan saja untuk menampilkan kembali galeri foto.</span>
                </span>
              </label>
              <p id="cp-share-status" class="form-error" style="grid-column:1/-1;color:#14734c"></p>
              <div class="form-actions">
                <button type="submit">Simpan Personalisasi <span>→</span></button>
              </div>
            </form>

            <div>
              <h3 style="margin:0 0 .5rem;font-size:.92rem">Pratinjau Font Nama Tamu di Undangan</h3>
              <p class="muted" style="margin:0 0 .5rem;font-size:.76rem">Tampilan nama tamu saat membuka tautan undangan digital Anda:</p>
              <div class="font-preview-card">
                <small>Kepada Yth.</small>
                <strong id="client-font-preview-name">Bapak Budi Santoso</strong>
              </div>
              <h3 style="margin:1rem 0 .5rem;font-size:.92rem">Pratinjau Pesan Siap Kirim (Otomatis per Tamu)</h3>
              <div id="client-msg-live-preview" class="msg-preview-box"></div>
            </div>
          </div>
        </div>

        <div id="cp-tab-guests" class="hidden">
          <form id="client-guest-add-form" class="user-form" style="margin-top:0;margin-bottom:1.1rem">
            <label>Sapaan
              <select id="client-guest-salutation">
                <option value="Bapak">Bapak</option>
                <option value="Ibu">Ibu</option>
                <option value="Bapak/Ibu/Saudara/i" selected>Bapak/Ibu/Saudara/i</option>
                <option value="Saudara/i">Saudara/i</option>
                <option value="Kak">Kak</option>
                <option value="Mas">Mas</option>
                <option value="Mbak">Mbak</option>
                <option value="dr.">dr.</option>
                <option value="Prof.">Prof.</option>
              </select>
            </label>
            <label>Nama Lengkap Tamu<input id="client-guest-name" required placeholder="Contoh: Budi Santoso &amp; Keluarga" /></label>
            <label>Nomor Telepon / WhatsApp<input id="client-guest-phone" type="tel" placeholder="081234567890" /></label>
            <label>Grup / Kategori<input id="client-guest-group" value="Umum" placeholder="Keluarga / Kantor / Sahabat" /></label>
            <label>Kuota Orang<input id="client-guest-pax" type="number" min="1" max="20" value="2" /></label>
            <label>Catatan Singkat (opsional)<input id="client-guest-notes" maxlength="200" placeholder="Meja VIP / Rekan divisi" /></label>
            <div class="form-actions"><button type="submit">Simpan Data Tamu <span>+</span></button></div>
          </form>
          <div class="guest-stats-bar">
            <div id="client-guest-stats"></div>
            <div style="display:flex;gap:.45rem;flex-wrap:wrap;margin-left:auto;align-items:center">
              <button type="button" id="toggle-client-bulk-import" class="table-action">Import Massal (CSV / Teks)</button>
              <button type="button" id="export-client-guests-csv" class="table-action">Export Tamu (.csv)</button>
              <input id="client-guest-search" type="search" placeholder="Cari nama, grup, atau nomor telepon..." style="padding:.45rem .7rem;font-size:.78rem" />
            </div>
          </div>
          <div id="client-bulk-import-box" class="bulk-import-box hidden">
            <div class="bulk-import-head">
              <strong style="font-size:.82rem">Import Daftar Tamu Massal (Tempel Daftar atau Upload CSV)</strong>
              <input type="file" id="client-bulk-file" accept=".csv,.txt" style="padding:.35rem;font-size:.74rem;max-width:240px" />
            </div>
            <textarea id="client-bulk-text" rows="5" placeholder="Satu tamu per baris. Contoh:&#10;Budi Santoso&#10;Siti Rahma, 081234567890, Keluarga&#10;Bapak, Hendra Wijaya, 081298765432, VIP, 2, Meja Depan"></textarea>
            <div class="bulk-import-actions">
              <span id="client-bulk-count" class="muted" style="margin:0;font-size:.76rem">0 tamu siap diimpor</span>
              <button type="button" id="client-bulk-submit" class="table-action primary-action" style="margin-left:auto">Impor Semua Tamu</button>
            </div>
          </div>
          <div id="client-guest-list"></div>
        </div>

        <div id="cp-tab-rsvps" class="hidden">
          <div class="panel-subbar">
            <h3 style="margin:0;font-size:.95rem">Ucapan &amp; Konfirmasi Kehadiran Tamu</h3>
            <button type="button" id="export-client-rsvps-csv" class="table-action">Export RSVP (.csv)</button>
          </div>
          <div id="client-rsvp-list"></div>
        </div>

        <div id="cp-tab-checkin" class="hidden">
          <div class="guest-stats-bar">
            <div id="cp-checkin-stats"></div>
            <input id="cp-checkin-search" type="search" placeholder="Cari nama atau kode CHK-..." style="margin-left:auto;padding:.45rem .7rem;font-size:.78rem" />
          </div>
          <div class="checkin-bar">
            <label style="gap:.3rem;font-size:.74rem">Kode QR Check-in<input id="cp-checkin-code" placeholder="Contoh: CHK-1-A1B2C3" style="padding:.58rem .75rem" /></label>
            <label style="gap:.3rem;font-size:.74rem">Jumlah<input id="cp-checkin-pax" type="number" min="1" max="20" value="2" style="padding:.58rem .7rem" /></label>
            <button type="button" id="cp-checkin-submit" class="table-action wa-action" style="padding:.62rem .95rem">Check-in</button>
            <button type="button" id="cp-checkin-cam-btn" class="table-action primary-action" style="padding:.62rem .95rem">Scan Kamera QR</button>
          </div>
          <div id="cp-qr-video-box" class="qr-video-box hidden"><video id="cp-qr-video" playsinline muted></video></div>
          <p id="cp-checkin-status" class="form-error" style="color:#14734c"></p>
          <div id="cp-checkin-list"></div>
        </div>
      </article>
    </section>

    <section id="client-templates-view" class="view-section hidden">
      <div class="section-heading"><div><p class="eyebrow">Client portal</p><h2>Browse template</h2><p class="muted">Katalog template resmi yang ditawarkan oleh seller Anda.</p></div></div>
      <div class="template-toolbar">
        <input id="cp-tpl-search" type="search" placeholder="Cari tema undangan..." />
        <select id="cp-tpl-event-filter">
          <option value="">Semua Jenis Undangan</option>
          <option value="pernikahan">Undangan Pernikahan</option>
          <option value="aqiqah">Undangan Aqiqah</option>
          <option value="ulang_tahun">Undangan Ulang Tahun</option>
        </select>
        <select id="cp-tpl-cat-filter">
          <option value="">Semua Kategori Gaya</option>
          <option>Adat</option><option>Classic</option><option>Luxury</option><option>Game 2D</option><option>Game 3D</option><option>Religion</option>
        </select>
        <span id="cp-tpl-count" class="muted"></span>
      </div>
      <div id="client-template-catalog" class="template-grid"></div>
    </section>
  `);

  const clientActions = $('#client-form .form-actions');
  clientActions.insertAdjacentHTML('beforebegin', '<label id="client-portal-email-field">Email akses dashboard client<input id="client-portal-email" type="email" placeholder="client@email.com" /><small>Opsional. Isi bersama password untuk membuat akun client.</small></label><label id="client-portal-password-field">Password dashboard client<input id="client-portal-password" type="password" minlength="8" placeholder="Minimal 8 karakter" /><small>Opsional. Isi jika ingin membuat/mereset password client.</small></label>');
  $('#clients-view').insertAdjacentHTML('beforeend', '<article id="seller-checkout-tx-panel" class="panel seller-topup-panel"><div class="panel-title"><div><h2>Transaksi Checkout &amp; Verifikasi Pembayaran</h2><span>Konfirmasi lunas untuk otomatis mengaktifkan undangan &amp; akun klien.</span></div></div><div id="seller-checkout-tx-list"></div></article><article id="seller-storefront-orders-panel" class="panel seller-topup-panel"><div class="panel-title"><div><h2>Pesanan masuk dari Etalase</h2><span>Lead yang dikirim calon pembeli dari halaman etalase publik Anda.</span></div></div><div id="seller-storefront-orders-list"></div></article><article id="seller-topup-panel" class="panel seller-topup-panel"><div class="panel-title"><div><h2>Permintaan top up client</h2><span>Setujui setelah pembayaran diterima.</span></div></div><ul id="seller-topup-list" class="activity-list"></ul></article>');
}

function clientShareText(order) {
  const pubUrl = order.is_published && order.public_slug && !order.is_expired ? `\nLink Undangan: ${buildPublicInvitationUrl(order.template_slug, order.public_slug)}` : '';
  return `Halo, berikut detail pesanan saya.\n\nKlien: ${order.company_name}\nKode: ${order.client_code}\nSeller: ${order.seller_name || '-'}\nTemplate: ${order.template_name || '-'}\nStatus: ${order.is_expired ? 'Kedaluwarsa (30 hari selesai)' : statusText(order.status)}\nDeadline: ${dateText(order.deadline)}\nNilai pesanan: ${money(order.revenue, order.currency)}\nSaldo: ${money(order.balance, order.currency)}${pubUrl}\n\nTerima kasih.`;
}

function renderClientPortal() {
  const data = state.clientPortal || { balance: 0, orders: [], topups: [] };
  const orders = data.orders || [];
  const topups = data.topups || [];
  $('#client-balance').textContent = money(data.balance);
  $('#client-order-count').textContent = orders.length;
  $('#client-topup-count').textContent = topups.filter((t) => t.status === 'pending').length;
  $('#client-topup-order').innerHTML = orders.length
    ? orders.map((o) => `<option value="${o.id}">${escapeHtml(o.company_name)} · ${escapeHtml(o.client_code)}</option>`).join('')
    : '<option value="">Belum ada pesanan</option>';
  $('#client-topup-form button').disabled = !orders.length;
  $('#client-topup-list').innerHTML = topups.length
    ? topups.map((t) => `<li><div><strong>${money(t.amount)}</strong><small>${escapeHtml(t.note || 'Tanpa catatan')} · ${dateText(t.created_at, true)}</small></div><span class="status-pill ${t.status === 'approved' ? 'active' : t.status === 'rejected' ? 'disabled' : ''}">${escapeHtml(t.status === 'pending' ? 'Diproses' : t.status === 'approved' ? 'Disetujui' : 'Ditolak')}</span></li>`).join('')
    : '<li class="muted">Belum ada permintaan top up.</li>';

  $('#client-order-list').innerHTML = orders.length ? orders.map((order) => {
    const expired = Boolean(order.is_expired);
    const pubUrl = order.is_published && order.public_slug && !expired ? buildPublicInvitationUrl(order.template_slug, order.public_slug) : '';
    const canExport = !expired && Boolean(order.template_slug);
    const expirySummary = expired
      ? `Berakhir${order.expires_at ? ` (${dateText(order.expires_at)})` : ''}`
      : `Sisa ${order.days_remaining ?? 30} hari${order.expires_at ? ` · s/d ${dateText(order.expires_at)}` : ''}`;
    const backupNotice = expired
      ? `<p class="client-expiry-note is-expired">Masa aktif 30 hari undangan ini telah selesai. Link publik dan fitur unduh sudah dinonaktifkan otomatis untuk menjaga performa server. Hubungi seller bila ingin memperpanjang masa aktif.</p>`
      : (canExport
        ? `<p class="client-expiry-note">Undangan aktif selama <strong>30 hari</strong>${order.expires_at ? ` (s/d ${dateText(order.expires_at)})` : ''}. Selama masa aktif, Anda bisa mengunduh arsip: <strong>HTML 1 File</strong> (ringan, aset otomatis mengambil dari server utama) atau <strong>ZIP Lengkap</strong> (mandiri, siap upload ke Netlify/cPanel).</p>`
        : '');
    return `
      <article class="panel client-order-card">
        <div style="min-width:0;flex:1">
          <div class="workspace-badges" style="margin-bottom:.45rem">
            ${invitationExpiryBadge(order)}
          </div>
          <p class="eyebrow">${escapeHtml(order.seller_name || 'Seller')}</p>
          <h3>${escapeHtml(order.company_name)}</h3>
          <p>${escapeHtml(order.client_code)} · ${escapeHtml(order.template_name || 'Template belum dipilih')}</p>
          <dl>
            <div><dt>Masa Aktif (30 Hari)</dt><dd>${escapeHtml(expirySummary)}</dd></div>
            <div><dt>Deadline</dt><dd>${dateText(order.deadline)}</dd></div>
            <div><dt>Nilai pesanan</dt><dd>${money(order.revenue, order.currency)}</dd></div>
            <div><dt>Views / RSVP</dt><dd>${order.view_count || 0} views · ${order.rsvp_count || 0} RSVP</dd></div>
            <div><dt>Saldo</dt><dd>${money(order.balance, order.currency)}</dd></div>
          </dl>
          ${backupNotice}
        </div>
        <div class="client-order-actions">
          <span class="status-pill ${order.is_published && !expired ? 'active' : 'disabled'}">${expired ? 'Kedaluwarsa' : (order.is_published ? 'Undangan Publik' : statusText(order.status))}</span>
          <div style="display:flex;gap:.45rem;flex-wrap:wrap;justify-content:flex-end">
            ${pubUrl ? `<a class="table-action lime-action template-preview-link" href="${escapeHtml(pubUrl)}" target="_blank" rel="noopener">Buka Undangan ↗</a>` : ''}
            ${order.allow_client_edit && order.template_slug && !expired ? `<a class="table-action primary-action template-preview-link" href="templates/${encodeURIComponent(order.template_slug)}/index.html?edit=1&amp;clientId=${order.id}&amp;portal=client">Edit Desain</a>` : ''}
            ${canExport ? `<button class="table-action" data-client-export-html="${order.id}" title="Download 1 file HTML ringan yang mereferensikan aset dari server utama Asakisah">⬇ Download HTML (1 File)</button>` : ''}
            ${canExport ? `<button class="table-action" data-client-export-zip="${order.id}" title="Download arsip ZIP lengkap mandiri termasuk seluruh aset template dan foto Anda">📦 Download ZIP Lengkap</button>` : ''}
            ${!expired ? `<button class="table-action primary-action" data-client-personalize="${order.id}">Personalisasi &amp; Font</button>` : ''}
            <button class="table-action" data-client-manage-guests="${order.id}">Tamu (${order.guest_count || 0}) &amp; Kirim</button>
            <button class="secondary-button" style="padding:.45rem .7rem;font-size:.74rem" data-share-client-order="${order.id}">Bagikan teks</button>
          </div>
        </div>
      </article>
    `;
  }).join('') : '<article class="panel workspace-empty"><h3>Belum ada pesanan</h3><p class="muted">Pesanan akan muncul setelah seller menghubungkan akun ini.</p></article>';
}

function fillClientReviewFormForSeller(sellerId) {
  const { sellers, reviews } = state.clientReviewState || { sellers: [], reviews: [] };
  const s = sellers.find((x) => Number(x.seller_id) === Number(sellerId)) || sellers[0];
  if (!s) return;
  const rev = reviews.find((r) => Number(r.seller_id) === Number(s.seller_id));
  $('#csr-rating').value = String(rev?.rating || 5);
  $('#csr-name').value = rev?.author_name || s.company_name || state.profile?.name || '';
  $('#csr-role').value = rev?.author_role || (s.template_name ? `Klien · ${s.template_name}` : 'Klien Terverifikasi');
  $('#csr-comment').value = rev?.comment || '';
}

function renderClientReviewPanel() {
  const select = $('#csr-seller');
  if (!select) return;
  const { sellers } = state.clientReviewState || { sellers: [] };
  select.innerHTML = sellers.length
    ? sellers.map((s) => `<option value="${s.seller_id}">${escapeHtml(s.seller_name)} (${escapeHtml(s.seller_domain)})</option>`).join('')
    : '<option value="">Belum terhubung ke seller</option>';
  const btn = $('#client-seller-review-form button[type="submit"]');
  if (btn) btn.disabled = !sellers.length;
  if (sellers.length) fillClientReviewFormForSeller(select.value);
}

async function loadClientPortal() {
  const [data, revData] = await Promise.all([
    api('/client-portal/overview'),
    api('/client-portal/reviews').catch(() => ({ sellers: [], reviews: [] }))
  ]);
  state.clientPortal = data;
  state.clientReviewState = { sellers: revData.sellers || [], reviews: revData.reviews || [] };
  renderClientPortal();
  renderClientReviewPanel();
}

function renderClientPortalTemplates() {
  const all = state.portalTemplates || [];
  const search = ($('#cp-tpl-search')?.value || '').trim().toLowerCase();
  const eventType = $('#cp-tpl-event-filter')?.value || '';
  const category = $('#cp-tpl-cat-filter')?.value || '';
  const list = all.filter((t) =>
    (!eventType || (t.event_type || 'pernikahan') === eventType)
    && (!category || t.category === category)
    && (!search || `${t.name} ${t.slug} ${t.category || ''} ${eventTypeLabel(t.event_type)} ${t.description || ''}`.toLowerCase().includes(search))
  );
  if ($('#cp-tpl-count')) $('#cp-tpl-count').textContent = `${list.length} dari ${all.length} template`;
  $('#client-template-catalog').innerHTML = list.length ? list.map((t) => `
    <article class="template-card">
      <a class="template-preview-link" href="templates/${encodeURIComponent(t.slug)}/index.html" target="_blank" rel="noopener">
        ${templatePreviewHtml(t, t.name, money(t.selling_price || 0))}
      </a>
      <div class="template-card-body">
        <div>
          <div style="display:flex;gap:.35rem;flex-wrap:wrap;margin-bottom:.35rem">
            <span class="status-pill active" style="font-size:.64rem">${escapeHtml(eventTypeLabel(t.event_type))}</span>
            <span class="status-pill" style="background:#f3efe6;color:#5b4d3c;font-size:.64rem">${escapeHtml(t.category || 'Classic')}</span>
          </div>
          <h3>${escapeHtml(t.name)}</h3>
          <p>${escapeHtml(t.description || 'Template undangan dari seller Anda.')}</p>
        </div>
        <div class="template-meta">
          <span>${escapeHtml(t.seller_name)} · ${money(t.selling_price || 0)}</span>
          ${t.has_files ? `<a class="table-action template-preview-link" href="templates/${encodeURIComponent(t.slug)}/index.html" target="_blank" rel="noopener">Lihat demo</a>` : ''}
        </div>
      </div>
    </article>
  `).join('') : '<article class="panel workspace-empty"><h3>Katalog belum tersedia</h3><p class="muted">Tidak ada template yang cocok dengan filter saat ini.</p></article>';
  observeDashboardLazyImages($('#client-template-catalog'));
}

async function loadClientPortalTemplates() {
  const data = await api('/client-portal/templates');
  state.portalTemplates = data.templates || [];
  renderClientPortalTemplates();
}

// =============================================================================
// AFFILIATOR DASHBOARD: REFERRAL CODE, CLICKS/LEADS, 30% COMMISSIONS & PAYOUTS
// =============================================================================
function ensureAffiliatePortalUI() {
  if ($('#affiliate-overview-view')) return;
  $('#client-nav').insertAdjacentHTML('afterend', `
    <nav id="affiliate-nav" class="hidden">
      <a class="active" href="#affiliate-overview" data-view="affiliate-overview">Ringkasan &amp; Referal</a>
      <a href="#affiliate-commissions" data-view="affiliate-commissions">Leads &amp; Komisi 30%</a>
      <a href="#affiliate-payouts" data-view="affiliate-payouts">Pencairan &amp; Rekening</a>
    </nav>
  `);

  $('#client-templates-view').insertAdjacentHTML('afterend', `
    <section id="affiliate-overview-view" class="view-section hidden">
      <div class="section-heading">
        <div>
          <p class="eyebrow">Affiliator Dashboard · Tanpa Landing Page</p>
          <h2>Ringkasan Saldo &amp; Link Referal</h2>
          <p class="muted">Bagikan kode atau link referal Anda ke Wedding Organizer &amp; calon Reseller. Leads baru mendapat <strong>diskon Rp 100.000</strong> pada pembayaran pertama dan Anda langsung mendapat <strong>komisi 30%</strong> (berlaku 1x per leads baru).</p>
        </div>
        <button type="button" class="accent-button" data-goto-view="affiliate-payouts">Tarik Komisi →</button>
      </div>

      <div class="stats">
        <article><p>Saldo Siap Tarik</p><strong id="aff-available-balance">Rp0</strong><span id="aff-pending-payout-note">Pending withdraw: Rp0</span></article>
        <article><p>Total Komisi Terkumpul</p><strong id="aff-total-earned">Rp0</strong><span id="aff-total-withdrawn-note">Sudah ditarik: Rp0</span></article>
        <article><p>Performa Leads</p><strong id="aff-leads-ratio">0 / 0</strong><span id="aff-clicks-note">0 klik · Konversi 0%</span></article>
      </div>

      <div class="panels" style="margin-bottom:1.25rem">
        <article class="panel">
          <div class="panel-title">
            <div><h2>Kode &amp; Link Referal Anda</h2><span>Tempel di bio IG, TikTok, atau kirim via WhatsApp</span></div>
            <span id="aff-status-pill" class="status-pill active">Aktif</span>
          </div>
          <div style="display:grid;gap:.85rem;margin-top:1rem">
            <div class="aff-code-card">
              <div>
                <small class="muted" style="display:block;font-size:.72rem;text-transform:uppercase;letter-spacing:.08em;margin-bottom:.2rem">Kode Referal Unik</small>
                <strong id="aff-code-display" style="font-size:1.5rem;letter-spacing:.08em;color:#1c1510">—</strong>
              </div>
              <button type="button" id="aff-copy-code-btn" class="accent-button">Salin Kode</button>
            </div>

            <label style="display:grid;gap:.3rem;font-size:.8rem;font-weight:700">Link Landing Page (Rekomendasi — Lengkap Info &amp; Demo)
              <div class="aff-link-row">
                <input id="aff-link-landing" readonly />
                <button type="button" id="aff-copy-landing-btn" class="secondary-button">Salin Link</button>
              </div>
            </label>

            <label style="display:grid;gap:.3rem;font-size:.8rem;font-weight:700">Link Daftar Langsung (Otomatis Terisi Kode Referal)
              <div class="aff-link-row">
                <input id="aff-link-register" readonly />
                <button type="button" id="aff-copy-register-btn" class="secondary-button">Salin Link</button>
              </div>
            </label>
            <small id="aff-copy-feedback" class="muted" style="margin:0;color:#14734c;font-weight:600;min-height:1em"></small>
          </div>
        </article>

        <article class="panel">
          <div class="panel-title"><div><h2>Simulasi Komisi 30% (1x Leads Baru)</h2><span>Setelah potongan diskon Rp 100.000</span></div></div>
          <div id="aff-commission-tiers" style="display:grid;gap:.65rem;margin-top:1rem"></div>
          <p class="muted" style="margin:.9rem 0 0;font-size:.78rem">Catatan: Komisi dihitung <strong>satu kali</strong> saat Mitra WO / Reseller baru yang memakai kode Anda menyelesaikan pembayaran langganan pertamanya (bukan repetitif pada perpanjangan bulan/tahun berikutnya).</p>
        </article>
      </div>

      <article class="panel" style="min-height:0">
        <div class="panel-title"><div><h2>Kit Promosi &amp; Pesan WhatsApp Siap Kirim</h2><span>Otomatis menyisipkan kode &amp; link referal Anda</span></div></div>
        <div style="display:grid;gap:.75rem;margin-top:1rem">
          <div style="display:flex;gap:.5rem;flex-wrap:wrap">
            <button type="button" class="table-action lime-action" data-aff-promo="wo">Template Prospek Wedding Organizer</button>
            <button type="button" class="table-action" data-aff-promo="reseller">Template Calon Reseller</button>
            <button type="button" class="table-action" data-aff-promo="story">Caption IG / TikTok / Threads</button>
          </div>
          <textarea id="aff-promo-text" rows="5" readonly style="width:100%;border:1px solid #dfd3be;border-radius:12px;padding:.8rem;font:inherit;font-size:.86rem;background:#faf8f4"></textarea>
          <div class="section-actions-group">
            <button type="button" id="aff-copy-promo-btn" class="secondary-button">Salin Teks Promosi</button>
            <a id="aff-share-wa-btn" class="accent-button template-preview-link" href="#" target="_blank" rel="noopener" style="padding:.75rem 1.05rem;border-radius:10px;font-weight:700">Kirim via WhatsApp ↗</a>
          </div>
        </div>
      </article>
    </section>

    <section id="affiliate-commissions-view" class="view-section hidden">
      <div class="section-heading">
        <div>
          <p class="eyebrow">Affiliator Dashboard · Tracking</p>
          <h2>Daftar Leads &amp; Riwayat Komisi 30%</h2>
          <p class="muted">Pantau setiap Mitra WO &amp; Reseller yang mendaftar lewat kode Anda beserta status pembayaran pertamanya.</p>
        </div>
      </div>

      <article class="panel table-panel" style="margin-bottom:1.25rem">
        <div class="panel-title"><div><h2>Leads Mendaftar Pakai Kode Anda</h2><span>Komisi otomatis masuk saldo saat leads menyelesaikan pembayaran pertama</span></div><span id="aff-leads-count">— leads</span></div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Partner / Usaha</th><th>Kategori</th><th>Tanggal Daftar</th><th>Status Konversi</th><th>Komisi Anda</th></tr></thead>
            <tbody id="aff-leads-table"></tbody>
          </table>
        </div>
      </article>

      <article class="panel table-panel">
        <div class="panel-title"><div><h2>Riwayat Komisi Masuk (30%)</h2><span>Rincian harga paket, potongan Rp 100.000, bayar neto, dan komisi 30%</span></div><span id="aff-comm-count">— transaksi</span></div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Tanggal</th><th>Partner Baru</th><th>Paket</th><th>Harga &amp; Potongan</th><th>Komisi 30%</th></tr></thead>
            <tbody id="aff-commissions-table"></tbody>
          </table>
        </div>
      </article>
    </section>

    <section id="affiliate-payouts-view" class="view-section hidden">
      <div class="section-heading">
        <div>
          <p class="eyebrow">Affiliator Dashboard · Withdraw</p>
          <h2>Pencairan Saldo &amp; Pengaturan Rekening</h2>
          <p class="muted">Minimal pencairan Rp 50.000. Pengajuan diverifikasi dan ditransfer ke Bank / E-Wallet Anda oleh tim Master Admin.</p>
        </div>
      </div>

      <div class="panels" style="margin-bottom:1.25rem">
        <article class="panel">
          <div class="panel-title"><div><h2>Ajukan Pencairan (Withdraw)</h2><span id="aff-wd-balance-label">Saldo siap tarik: Rp0</span></div></div>
          <form id="affiliate-payout-form" class="user-form" style="margin-top:1rem">
            <label>Nominal Penarikan (IDR · Min. Rp 50.000)
              <div class="mobile-stack-row">
                <input id="aff-wd-amount" type="number" min="50000" step="1000" required placeholder="50000" />
                <button type="button" id="aff-wd-max-btn" class="secondary-button" style="white-space:nowrap">Tarik Semua</button>
              </div>
            </label>
            <label>Bank / E-Wallet Tujuan
              <select id="aff-wd-bank" required>
                <option value="">Pilih Bank / E-Wallet</option>
                <option value="BCA">Bank BCA</option>
                <option value="Mandiri">Bank Mandiri</option>
                <option value="BRI">Bank BRI</option>
                <option value="BNI">Bank BNI</option>
                <option value="BSI">Bank Syariah Indonesia (BSI)</option>
                <option value="CIMB Niaga">CIMB Niaga</option>
                <option value="SeaBank">SeaBank</option>
                <option value="Bank Jago">Bank Jago</option>
                <option value="GoPay">GoPay</option>
                <option value="OVO">OVO</option>
                <option value="DANA">DANA</option>
                <option value="ShopeePay">ShopeePay</option>
              </select>
            </label>
            <label>Nomor Rekening / No. E-Wallet<input id="aff-wd-number" required maxlength="60" placeholder="Contoh: 1234567890" /></label>
            <label>Nama Pemilik Rekening<input id="aff-wd-holder" required maxlength="160" placeholder="Sesuai buku tabungan / e-wallet" /></label>
            <label style="grid-column:1/-1">Catatan (Opsional)<input id="aff-wd-note" maxlength="280" placeholder="Misal: Konfirmasi via WA jika sudah ditransfer" /></label>
            <p id="aff-wd-status" class="form-error"></p>
            <div class="form-actions"><button type="submit" id="aff-wd-submit">Ajukan Pencairan Saldo <span>→</span></button></div>
          </form>
        </article>

        <article class="panel">
          <div class="panel-title"><div><h2>Profil, Kode Referal &amp; Rekening Default</h2><span>Simpan rekening agar tidak perlu mengisi ulang</span></div></div>
          <form id="affiliate-profile-form" class="user-form" style="margin-top:1rem">
            <label>Nama Lengkap<input id="aff-prof-name" required maxlength="160" /></label>
            <label>No. WhatsApp<input id="aff-prof-wa" type="tel" maxlength="30" placeholder="081234567890" /></label>
            <label>Kode Referal Unik (4–20 karakter)<input id="aff-prof-code" required minlength="4" maxlength="20" style="text-transform:uppercase" /></label>
            <label>Bank / E-Wallet Default<input id="aff-prof-bank" maxlength="80" placeholder="BCA / Mandiri / GoPay / DANA" /></label>
            <label>No. Rekening Default<input id="aff-prof-number" maxlength="60" placeholder="1234567890" /></label>
            <label>Atas Nama Rekening<input id="aff-prof-holder" maxlength="160" placeholder="Nama pemilik rekening" /></label>
            <p id="aff-prof-status" class="form-error"></p>
            <div class="form-actions"><button type="submit">Simpan Profil &amp; Kode <span>→</span></button></div>
          </form>
        </article>
      </div>

      <article class="panel table-panel">
        <div class="panel-title"><div><h2>Riwayat Pengajuan Pencairan</h2><span>Pantau status verifikasi &amp; referensi transfer dari Master Admin</span></div><span id="aff-payout-count">— pengajuan</span></div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Referensi</th><th>Tujuan Transfer</th><th>Nominal</th><th>Status</th><th>Tanggal &amp; Bukti Ref</th></tr></thead>
            <tbody id="aff-payouts-table"></tbody>
          </table>
        </div>
      </article>
    </section>
  `);
}

function buildAffiliatePromoCopy(type, code, landingUrl) {
  if (type === 'wo') {
    return `Halo Kak! Untuk kebutuhan Wedding Organizer yang butuh undangan digital premium (220+ tema adat Nusantara, Modern, sampai Game 3D interaktif) buat semua klien mempelai tanpa ribet bikin landing page, bisa pakai Asakisah.id kategori *Mitra Wedding Organizer* (Rp 1.000.000/tahun, unlimited klien!).\n\nGunakan kode referal *${code}* saat daftar/bayar pertama untuk langsung dapat *potongan Rp 100.000* (jadi Rp 900.000 saja di tahun pertama):\n${landingUrl}`;
  }
  if (type === 'story') {
    return `Mau buka jasa undangan digital (220+ tema termasuk Game 3D RPG) lengkap dengan website etalase atas nama brand sendiri, atau gabung jadi Mitra Wedding Organizer?\n\nPakai kode referal ${code} di Asakisah.id untuk diskon Rp 100.000 di pembayaran pertama!\nCek demonya di sini: ${landingUrl}`;
  }
  return `Halo Kak! Mau mulai bisnis undangan digital white-label dengan 220+ template siap jual (termasuk undangan Game 3D & Adat Nusantara) + website etalase sendiri tanpa bagi hasil?\n\nDaftar Reseller Asakisah.id pakai kode referal *${code}* dan dapatkan *potongan Rp 100.000* langsung pada pembayaran langganan pertama (uji coba 14 hari gratis!):\n${landingUrl}`;
}

function getAffiliatePublicOrigin() {
  if (location.protocol === 'file:' || /^(localhost|127\.0\.0\.1)$/i.test(location.hostname)) {
    return location.origin && location.origin !== 'null' ? location.origin : 'https://asakisah.id';
  }
  return location.origin;
}

async function loadAffiliatePortal() {
  ensureAffiliatePortalUI();
  const data = await api('/affiliate/overview');
  state.affiliateData = data;
  state.affiliateProfile = data.profile;
  renderAffiliatePortal(data);
}

function renderAffiliatePortal(data) {
  const p = data?.profile || {};
  const s = data?.summary || {};
  const rules = data?.rules || {};
  const leads = data?.leads || [];
  const commissions = data?.commissions || [];
  const payouts = data?.payouts || [];

  const origin = getAffiliatePublicOrigin();
  const code = p.affiliate_code || '';
  const landingUrl = `${origin}/landing.html?ref=${encodeURIComponent(code)}`;
  const registerUrl = `${origin}/index.html?mode=register&ref=${encodeURIComponent(code)}`;

  $('#aff-available-balance').textContent = money(s.available_balance || 0);
  $('#aff-pending-payout-note').textContent = `Sedang diproses withdraw: ${money(s.pending_payout_amount || 0)}`;
  $('#aff-total-earned').textContent = money(s.total_earned || 0);
  $('#aff-total-withdrawn-note').textContent = `Total sudah dicairkan: ${money(s.total_withdrawn || 0)}`;
  $('#aff-leads-ratio').textContent = `${s.converted_leads || 0} bayar / ${s.total_leads || 0} leads`;
  $('#aff-clicks-note').textContent = `${s.total_clicks || 0} klik (${s.unique_clicks || 0} unik) · Konversi ${s.conversion_rate || 0}%`;

  const statusPill = $('#aff-status-pill');
  if (statusPill) {
    statusPill.className = `status-pill ${p.status === 'active' ? 'active' : 'disabled'}`;
    statusPill.textContent = p.status === 'active' ? 'Kode Aktif' : 'Ditangguhkan';
  }
  $('#aff-code-display').textContent = code || '—';
  $('#aff-link-landing').value = landingUrl;
  $('#aff-link-register').value = registerUrl;

  const tiers = rules.sample_commissions || [];
  $('#aff-commission-tiers').innerHTML = tiers.map((t) => `
    <div class="aff-sim-row">
      <div>
        <strong style="display:block;font-size:.86rem">${escapeHtml(t.label)}</strong>
        <small class="muted">${money(t.original_price)} − ${money(t.discount)} = <strong>${money(t.net_paid)}</strong></small>
      </div>
      <div class="aff-sim-val">
        <strong style="color:#14734c;font-size:.98rem">+ ${money(t.commission)}</strong>
        <small class="muted" style="display:block">Komisi 30%</small>
      </div>
    </div>
  `).join('');

  const promoArea = $('#aff-promo-text');
  if (promoArea) {
    const activePromoType = promoArea.dataset.promoType || 'wo';
    const text = buildAffiliatePromoCopy(activePromoType, code, landingUrl);
    promoArea.value = text;
    const waBtn = $('#aff-share-wa-btn');
    if (waBtn) waBtn.href = `https://wa.me/?text=${encodeURIComponent(text)}`;
  }

  $('#aff-leads-count').textContent = `${leads.length} leads`;
  $('#aff-leads-table').innerHTML = leads.length ? leads.map((l) => `
    <tr>
      <td><strong>${escapeHtml(l.seller_name)}</strong><small>${escapeHtml(l.seller_id)}</small></td>
      <td><span class="status-pill ${l.partner_type === 'mitra_wo' ? 'disabled' : 'active'}">${escapeHtml(partnerTypeLabel(l.partner_type))}</span></td>
      <td>${dateText(l.created_at, true)}</td>
      <td><span class="status-pill ${l.commission_amount ? 'active' : 'disabled'}">${l.commission_amount ? 'Sudah Bayar Pertama ✓' : 'Trial / Belum Bayar'}</span></td>
      <td>${l.commission_amount ? `<strong style="color:#14734c">+ ${money(l.commission_amount)}</strong><small>${escapeHtml(planLabel(l.paid_plan_code))}</small>` : '<span class="muted">Menunggu bayar pertama</span>'}</td>
    </tr>
  `).join('') : '<tr><td colspan="5" class="muted">Belum ada Mitra WO atau Reseller yang mendaftar dengan kode Anda. Mulai bagikan link referal Anda!</td></tr>';

  $('#aff-comm-count').textContent = `${commissions.length} komisi`;
  $('#aff-commissions-table').innerHTML = commissions.length ? commissions.map((c) => `
    <tr>
      <td>${dateText(c.created_at, true)}</td>
      <td><strong>${escapeHtml(c.seller_name)}</strong><small>${escapeHtml(partnerTypeLabel(c.partner_type))} · ${escapeHtml(c.seller_code)}</small></td>
      <td>${escapeHtml(planLabel(c.plan_code))}</td>
      <td><strong>${money(c.net_paid_amount)}</strong><small>Asli ${money(c.original_amount)} − Diskon ${money(c.discount_amount)}</small></td>
      <td><strong style="color:#14734c">+ ${money(c.commission_amount)}</strong><small>${Math.round(Number(c.commission_rate || 0.3) * 100)}%</small></td>
    </tr>
  `).join('') : '<tr><td colspan="5" class="muted">Belum ada komisi yang masuk.</td></tr>';

  $('#aff-wd-balance-label').textContent = `Saldo siap tarik: ${money(s.available_balance || 0)} (Min. ${money(rules.min_withdraw_amount || 50000)})`;
  if ($('#aff-wd-bank') && p.bank_name && !$('#aff-wd-bank').value) $('#aff-wd-bank').value = p.bank_name;
  if ($('#aff-wd-number') && p.bank_account_number && !$('#aff-wd-number').value) $('#aff-wd-number').value = p.bank_account_number;
  if ($('#aff-wd-holder') && p.bank_account_name && !$('#aff-wd-holder').value) $('#aff-wd-holder').value = p.bank_account_name;

  $('#aff-prof-name').value = p.full_name || '';
  $('#aff-prof-wa').value = p.whatsapp_number || '';
  $('#aff-prof-code').value = p.affiliate_code || '';
  $('#aff-prof-bank').value = p.bank_name || '';
  $('#aff-prof-number').value = p.bank_account_number || '';
  $('#aff-prof-holder').value = p.bank_account_name || '';

  $('#aff-payout-count').textContent = `${payouts.length} pengajuan`;
  $('#aff-payouts-table').innerHTML = payouts.length ? payouts.map((wd) => `
    <tr>
      <td><strong>${escapeHtml(wd.payout_ref)}</strong><small>${dateText(wd.created_at, true)}</small></td>
      <td><strong>${escapeHtml(wd.bank_name)} · ${escapeHtml(wd.bank_account_number)}</strong><small>a.n. ${escapeHtml(wd.bank_account_name)}</small></td>
      <td><strong>${money(wd.amount)}</strong></td>
      <td><span class="status-pill ${wd.status === 'paid' ? 'active' : 'disabled'}">${escapeHtml(wd.status === 'paid' ? 'Sudah Ditransfer' : wd.status === 'rejected' ? 'Ditolak (Saldo Kembali)' : 'Menunggu Transfer')}</span></td>
      <td>${wd.processed_at ? dateText(wd.processed_at, true) : '—'}${wd.transfer_reference ? `<small>Ref: ${escapeHtml(wd.transfer_reference)}</small>` : ''}${wd.admin_note ? `<small>${escapeHtml(wd.admin_note)}</small>` : ''}</td>
    </tr>
  `).join('') : '<tr><td colspan="5" class="muted">Belum ada riwayat pencairan komisi.</td></tr>';
}

// =============================================================================
// SESSION BOOT & EVENT LISTENERS
// =============================================================================
async function openDashboard() {
  try {
    const session = await api('/auth/me');
    state.profile = session.admin;
    state.sellerWorkspace = session.sellerWorkspace;
    state.affiliateProfile = session.affiliateProfile;
    $('#admin-name').textContent = state.profile.display_name || state.profile.email;
    document.querySelectorAll('[data-permission]').forEach((link) => {
      link.classList.toggle('hidden', !can(link.dataset.permission));
    });
    const initial = location.hash.includes('affiliate') && dashboardAccess('affiliate')
      ? 'affiliate'
      : location.hash.includes('client') && dashboardAccess('client')
        ? 'client'
        : location.hash.includes('seller') && dashboardAccess('seller')
          ? 'seller'
          : dashboardAccess('master')
            ? 'master'
            : dashboardAccess('seller')
              ? 'seller'
              : dashboardAccess('affiliate')
                ? 'affiliate'
                : 'client';
    if (!dashboardAccess(initial)) throw new Error('Akun ini belum memiliki akses dashboard.');
    $('#login-view').classList.add('hidden');
    $('#dashboard-view').classList.remove('hidden');
    await setDashboard(initial);
  } catch (error) {
    localStorage.removeItem('admin_dashboard_token');
    state.token = null;
    $('#dashboard-view').classList.add('hidden');
    $('#login-view').classList.remove('hidden');
    $('#login-error').textContent = error.message;
  }
}

ensureFinanceUI();
ensureMasterAffiliatesUI();
ensureMasterLeadsUI();
ensureTemplateUI();
ensureMasterAssetsAuditUI();
ensureSellerRevenueUI();
ensureSellerLockUI();
ensureInvoiceDesignUI();
ensureSellerWorkspaceUI();
ensureClientPortalUI();
ensureAffiliatePortalUI();

$('#back-to-sellers').addEventListener('click', () => showView('sellers'));

$('#auth-tab-login')?.addEventListener('click', () => {
  $('#auth-tab-login').classList.add('active');
  $('#auth-tab-register').classList.remove('active');
  $('#auth-login-pane').classList.remove('hidden');
  $('#auth-register-pane').classList.add('hidden');
  renderAdminGoogleButton();
});

$('#auth-tab-register')?.addEventListener('click', () => {
  $('#auth-tab-register').classList.add('active');
  $('#auth-tab-login').classList.remove('active');
  $('#auth-register-pane').classList.remove('hidden');
  $('#auth-login-pane').classList.add('hidden');
});

function syncIndexRegisterFormByPartner() {
  const pt = $('#reg-partner-type')?.value || 'reseller';
  const isWo = pt === 'mitra_wo';
  $('#reg-domain-wrap')?.classList.toggle('hidden', isWo);
  if ($('#reg-seller-domain')) $('#reg-seller-domain').required = !isWo;
  if ($('#reg-name-label')) {
    $('#reg-name-label').textContent = isWo ? 'Nama Wedding Organizer' : 'Nama Usaha / Brand';
  }
  if ($('#reg-seller-name')) {
    $('#reg-seller-name').placeholder = isWo ? 'Contoh: Mahar Wedding Organizer' : 'Contoh: Studio Undangan Nusantara';
  }
  if ($('#reg-submit-btn')) {
    $('#reg-submit-btn').innerHTML = isWo
      ? 'Daftar Mitra WO (Trial 14 Hari) <span>→</span>'
      : 'Daftar Reseller (Trial 14 Hari) <span>→</span>';
  }
}

let indexRefTimer = null;
async function validateIndexRegisterReferral() {
  const hint = $('#reg-referral-hint');
  const code = String($('#reg-referral-code')?.value || '').trim().toUpperCase();
  if (!hint) return;
  if (!code) {
    hint.style.color = '';
    hint.textContent = '';
    return;
  }
  try {
    const res = await fetch(`${API_URL}/public/referral/validate?code=${encodeURIComponent(code)}`);
    const info = await res.json();
    if (info?.valid) {
      hint.style.color = '#14734c';
      hint.textContent = `✓ ${info.message}`;
      localStorage.setItem('asakisah_ref_code', info.affiliate_code);
      localStorage.setItem('asakisah_ref_saved_at', String(Date.now()));
    } else {
      hint.style.color = '#b42318';
      hint.textContent = info?.message || 'Kode referal tidak ditemukan.';
    }
  } catch { /* ignore */ }
}

$('#reg-partner-type')?.addEventListener('change', syncIndexRegisterFormByPartner);
$('#reg-referral-code')?.addEventListener('input', () => {
  clearTimeout(indexRefTimer);
  indexRefTimer = setTimeout(validateIndexRegisterReferral, 380);
});

// Capture ?ref=KODE, ?mode=register, ?partner=mitra_wo|reseller on index.html (affiliator redirects to karir.html)
(() => {
  const params = new URLSearchParams(location.search);
  const p = params.get('partner');
  if (p === 'affiliator') {
    location.replace('karir.html#affiliator');
    return;
  }
  const incomingRef = String(params.get('ref') || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 32);
  if (incomingRef) {
    localStorage.setItem('asakisah_ref_code', incomingRef);
    localStorage.setItem('asakisah_ref_saved_at', String(Date.now()));
    fetch(`${API_URL}/public/referral/track-click`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: incomingRef, landingPath: '/index.html' })
    }).catch(() => {});
  }
  const savedRef = incomingRef || String(localStorage.getItem('asakisah_ref_code') || '').trim().toUpperCase();
  if (savedRef && $('#reg-referral-code')) {
    $('#reg-referral-code').value = savedRef;
    validateIndexRegisterReferral();
  }
  if (p && ['reseller', 'mitra_wo'].includes(p) && $('#reg-partner-type')) {
    $('#reg-partner-type').value = p;
  }
  syncIndexRegisterFormByPartner();
  if (params.get('mode') === 'register' || incomingRef || p) {
    $('#auth-tab-register')?.click();
  }
})();

$('#register-seller-form')?.addEventListener('submit', async (event) => {
  event.preventDefault();
  const btn = $('#register-seller-form button[type="submit"]');
  $('#register-error').textContent = '';
  btn.disabled = true;
  try {
    const partnerType = $('#reg-partner-type')?.value || 'reseller';
    const result = await api('/auth/register-seller', {
      method: 'POST',
      body: JSON.stringify({
        partnerType,
        sellerName: $('#reg-seller-name').value,
        fullName: $('#reg-seller-name').value,
        sellerDomain: partnerType === 'reseller' ? $('#reg-seller-domain').value : '',
        whatsappNumber: $('#reg-seller-wa').value,
        email: $('#reg-seller-email').value,
        password: $('#reg-seller-password').value,
        referralCode: $('#reg-referral-code')?.value || ''
      })
    });
    state.token = result.token;
    localStorage.setItem('admin_dashboard_token', state.token);
    event.target.reset();
    await openDashboard();
  } catch (error) {
    $('#register-error').textContent = error.message;
  } finally {
    btn.disabled = false;
  }
});

const closeChangePasswordModal = () => {
  $('#change-password-modal')?.classList.add('hidden');
  $('#change-password-form')?.reset();
  if ($('#cpw-status')) $('#cpw-status').textContent = '';
};
$('#open-change-password')?.addEventListener('click', () => $('#change-password-modal')?.classList.remove('hidden'));
$('#close-change-password')?.addEventListener('click', closeChangePasswordModal);
$('#cancel-change-password')?.addEventListener('click', closeChangePasswordModal);
$('#change-password-form')?.addEventListener('submit', async (event) => {
  event.preventDefault();
  const statusEl = $('#cpw-status');
  const nextPw = $('#cpw-new').value;
  if (nextPw !== $('#cpw-confirm').value) {
    statusEl.style.color = '#d03042';
    statusEl.textContent = 'Konfirmasi password baru tidak cocok.';
    return;
  }
  try {
    const res = await api('/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword: $('#cpw-current').value, newPassword: nextPw })
    });
    if (res?.token) {
      state.token = res.token;
      localStorage.setItem('admin_dashboard_token', res.token);
    }
    statusEl.style.color = '#14734c';
    statusEl.textContent = res.message || 'Password berhasil diperbarui.';
    setTimeout(closeChangePasswordModal, 1200);
  } catch (error) {
    statusEl.style.color = '#d03042';
    statusEl.textContent = error.message;
  }
});

const PORTAL_KEY_STORAGE = 'asakisah_portal_gate_key';
const PORTAL_INTENT_STORAGE = 'asakisah_portal_gate_intent';
let googleAdminState = { enabled: false, clientId: null, sdkLoaded: false, initialized: false, unlocked: false };

function captureHiddenPortalHash() {
  const rawHash = String(location.hash || '');
  const match = rawHash.match(/^#portal(?:=(.*))?$/i);
  if (!match) return;
  let key = '';
  if (match[1] !== undefined) {
    try {
      key = decodeURIComponent(match[1]).trim();
    } catch {
      key = String(match[1]).trim();
    }
  }
  try {
    sessionStorage.setItem(PORTAL_INTENT_STORAGE, '1');
    if (key) sessionStorage.setItem(PORTAL_KEY_STORAGE, key);
    else sessionStorage.removeItem(PORTAL_KEY_STORAGE);
  } catch { /* ignore storage restrictions */ }
  // Immediately scrub the hidden portal hash from the address bar
  try {
    history.replaceState(null, '', `${location.pathname}${location.search}`);
  } catch { /* ignore */ }
}

function getHiddenPortalHeaders() {
  try {
    const intent = sessionStorage.getItem(PORTAL_INTENT_STORAGE);
    const key = sessionStorage.getItem(PORTAL_KEY_STORAGE) || '';
    if (intent !== '1' && !key) return {};
    const headers = { 'X-Admin-Portal-Intent': '1' };
    if (key) headers['X-Admin-Portal-Key'] = key;
    return headers;
  } catch {
    return {};
  }
}

function clearHiddenPortalSession() {
  googleAdminState.unlocked = false;
  googleAdminState.enabled = false;
  try {
    sessionStorage.removeItem(PORTAL_KEY_STORAGE);
    sessionStorage.removeItem(PORTAL_INTENT_STORAGE);
  } catch { /* ignore */ }
  const slot = $('#portal-ext-slot');
  if (slot) {
    slot.innerHTML = '';
    slot.classList.add('hidden');
  }
}

$('#login-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = $('#login-form button');
  button.disabled = true;
  try {
    const result = await api('/auth/login', {
      method: 'POST',
      headers: getHiddenPortalHeaders(),
      body: JSON.stringify({ email: $('#email').value, password: $('#password').value })
    });
    state.token = result.token;
    localStorage.setItem('admin_dashboard_token', state.token);
    await openDashboard();
  } catch (error) {
    $('#login-error').textContent = error.message;
  } finally {
    button.disabled = false;
  }
});

function renderAdminGoogleButton() {
  const wrap = $('#google-admin-btn-wrap');
  if (!wrap || !googleAdminState.initialized || !googleAdminState.unlocked || !window.google?.accounts?.id) return;
  const availableWidth = wrap.clientWidth || wrap.parentElement?.clientWidth || 320;
  const width = Math.max(240, Math.min(360, Math.floor(availableWidth)));
  wrap.innerHTML = '';
  window.google.accounts.id.renderButton(wrap, {
    type: 'standard',
    theme: 'outline',
    size: 'large',
    text: 'signin_with',
    shape: 'rectangular',
    logo_alignment: 'left',
    locale: 'id',
    width
  });
}

async function handleGoogleAdminCredential(response) {
  const errorEl = $('#login-error');
  const statusEl = $('#google-admin-status');
  const defaultNote = 'Akses khusus Administrator terdaftar.';
  if (errorEl) errorEl.textContent = '';
  if (!response?.credential) {
    if (errorEl) errorEl.textContent = 'Autentikasi Google dibatalkan atau tidak mengembalikan kredensial.';
    return;
  }
  if (statusEl) statusEl.textContent = 'Memverifikasi akun Google…';
  try {
    const result = await api('/auth/google', {
      method: 'POST',
      headers: getHiddenPortalHeaders(),
      body: JSON.stringify({ credential: response.credential })
    });
    state.token = result.token;
    localStorage.setItem('admin_dashboard_token', state.token);
    if (statusEl) statusEl.textContent = defaultNote;
    await openDashboard();
  } catch (error) {
    if (errorEl) errorEl.textContent = error.message || 'Gagal masuk dengan Google.';
    if (statusEl) statusEl.textContent = defaultNote;
  }
}

function loadGoogleGsiScript() {
  if (window.google?.accounts?.id) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const existing = document.querySelector('script[data-google-gsi="1"]');
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error('Gagal memuat SDK Google Sign-In.')), { once: true });
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.dataset.googleGsi = '1';
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Gagal memuat SDK Google Sign-In.'));
    document.head.appendChild(script);
  });
}

async function initAdminGoogleLogin() {
  captureHiddenPortalHash();
  const slot = $('#portal-ext-slot');
  const portalHeaders = getHiddenPortalHeaders();
  if (!slot || !Object.keys(portalHeaders).length) return;

  try {
    const res = await fetch(`${API_URL}/auth/google/config`, {
      cache: 'no-store',
      headers: portalHeaders
    });
    if (!res.ok) {
      clearHiddenPortalSession();
      return;
    }
    const cfg = await res.json();
    if (!cfg?.portalUnlocked) {
      clearHiddenPortalSession();
      return;
    }
    googleAdminState.unlocked = true;
    if (!cfg.enabled || !cfg.clientId) return;

    googleAdminState.enabled = true;
    googleAdminState.clientId = cfg.clientId;
    slot.innerHTML = `
      <div class="admin-google-auth">
        <div class="auth-divider"><span>Akses Terverifikasi</span></div>
        <div id="google-admin-btn-wrap" class="google-admin-btn-wrap"></div>
        <p id="google-admin-status" class="admin-google-note">Akses khusus Administrator terdaftar.</p>
      </div>
    `;
    slot.classList.remove('hidden');

    await loadGoogleGsiScript();
    if (!window.google?.accounts?.id) return;
    googleAdminState.sdkLoaded = true;
    window.google.accounts.id.initialize({
      client_id: cfg.clientId,
      callback: handleGoogleAdminCredential,
      auto_select: false,
      cancel_on_tap_outside: true,
      ux_mode: 'popup'
    });
    googleAdminState.initialized = true;
    renderAdminGoogleButton();
  } catch {
    clearHiddenPortalSession();
  }
}

document.querySelectorAll('[data-view]').forEach((link) => {
  link.addEventListener('click', (event) => {
    event.preventDefault();
    showView(link.dataset.view);
  });
});

// Master: Leads & Landing Page CRM
$('#copy-main-landing-link')?.addEventListener('click', () => {
  const url = new URL('landing.html', location.href).toString();
  copyText(url, null, 'Link Landing Page Utama untuk akuisisi seller berhasil disalin!');
});
$('#lead-search')?.addEventListener('input', renderMasterLeads);
$('#lead-status-filter')?.addEventListener('change', renderMasterLeads);
$('#master-leads-table')?.addEventListener('change', async (event) => {
  const leadId = Number(event.target.dataset.leadStatus);
  if (!leadId) return;
  try {
    await api(`/master/seller-leads/${leadId}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: event.target.value })
    });
    await loadMasterData();
  } catch (error) { showError(error); }
});
$('#master-leads-table')?.addEventListener('click', async (event) => {
  const convertId = Number(event.target.dataset.convertLead);
  const deleteId = Number(event.target.dataset.deleteLead);
  try {
    if (convertId && confirm('Konversi lead ini menjadi akun Seller aktif sekarang?')) {
      const res = await api(`/master/seller-leads/${convertId}/convert`, { method: 'POST', body: JSON.stringify({}) });
      await loadMasterData();
      const c = res.credentials || {};
      const credsText = `Akun Seller aktif!\nEmail: ${c.email}\nPassword: ${c.password}\nDomain Etalase: ${c.domain}\nLink Login: ${new URL('index.html', location.href).toString()}`;
      copyText(credsText, null, `${res.message}\n\n${credsText}\n\n(Kredensial sudah otomatis disalin ke clipboard!)`);
    }
    if (deleteId && confirm('Hapus lead ini?')) {
      await api(`/master/seller-leads/${deleteId}`, { method: 'DELETE' });
      await loadMasterData();
    }
  } catch (error) { showError(error); }
});

// Master: Platform Reviews Moderation
$('#master-platform-reviews-list')?.addEventListener('click', async (event) => {
  const id = Number(event.target.dataset.toggleMasterReview);
  if (!id) return;
  try {
    await api(`/master/platform-reviews/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ isPublished: event.target.dataset.nextPub === '1' })
    });
    await loadMasterData();
  } catch (error) { showError(error); }
});

// Seller: Review for Orvia Invitation + Client Review Moderation
document.addEventListener('submit', async (event) => {
  if (event.target.id === 'seller-platform-review-form') {
    event.preventDefault();
    const statusEl = $('#spr-status');
    try {
      const res = await api('/seller/platform-review', {
        method: 'PUT',
        body: JSON.stringify({
          rating: Number($('#spr-rating').value || 5),
          authorName: $('#spr-name').value,
          authorRole: $('#spr-role').value,
          comment: $('#spr-comment').value
        })
      });
      statusEl.style.color = '#14734c';
      statusEl.textContent = res.message;
    } catch (error) {
      statusEl.style.color = '#d03042';
      statusEl.textContent = error.message;
    }
  }
  if (event.target.id === 'client-seller-review-form') {
    event.preventDefault();
    const statusEl = $('#csr-status');
    try {
      const res = await api('/client-portal/reviews', {
        method: 'PUT',
        body: JSON.stringify({
          sellerId: Number($('#csr-seller').value),
          rating: Number($('#csr-rating').value || 5),
          authorName: $('#csr-name').value,
          authorRole: $('#csr-role').value,
          comment: $('#csr-comment').value
        })
      });
      statusEl.style.color = '#14734c';
      statusEl.textContent = res.message;
      await loadClientPortal();
    } catch (error) {
      statusEl.style.color = '#d03042';
      statusEl.textContent = error.message;
    }
  }
});

$('#csr-seller')?.addEventListener('change', (event) => fillClientReviewFormForSeller(event.target.value));

$('#seller-client-reviews-list')?.addEventListener('click', async (event) => {
  const id = Number(event.target.dataset.toggleSellerReview);
  if (!id) return;
  try {
    await api(`/seller/client-reviews/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ isPublished: event.target.dataset.nextPub === '1' })
    });
    await loadSellerCatalog();
  } catch (error) { showError(error); }
});

// Master: Templates
$('#add-template-button').addEventListener('click', () => openTemplateForm());
$('#close-template-form').addEventListener('click', () => $('#template-form-panel').classList.add('hidden'));
$('#cancel-template-form').addEventListener('click', () => $('#template-form-panel').classList.add('hidden'));
$('#template-search').addEventListener('input', renderInvitationTemplates);
$('#template-event-filter')?.addEventListener('change', renderInvitationTemplates);
$('#template-category-filter').addEventListener('change', renderInvitationTemplates);
$('#template-status-filter').addEventListener('change', renderInvitationTemplates);
$('#cp-tpl-search')?.addEventListener('input', renderClientPortalTemplates);
$('#cp-tpl-event-filter')?.addEventListener('change', renderClientPortalTemplates);
$('#cp-tpl-cat-filter')?.addEventListener('change', renderClientPortalTemplates);

$('#template-grid').addEventListener('click', async (event) => {
  const editMetaId = Number(event.target.dataset.editTemplateMeta);
  const deleteId = Number(event.target.dataset.deleteTemplate);
  if (editMetaId) {
    const template = state.templates.find((item) => item.id === editMetaId);
    if (template) openTemplateForm(template);
  }
  if (deleteId && confirm('Hapus template ini? Template tidak dapat dipulihkan.')) {
    try {
      await api(`/invitation-templates/${deleteId}`, { method: 'DELETE' });
      await loadMasterData();
    } catch (error) { showError(error); }
  }
});

$('#template-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const id = Number($('#editing-template-id').value);
  const body = {
    templateKey: $('#template-key').value,
    name: $('#template-name').value,
    slug: $('#template-slug').value,
    eventType: $('#template-event-type')?.value || 'pernikahan',
    category: $('#template-category').value,
    basePrice: Number($('#template-base-price').value || 0),
    description: $('#template-description').value,
    primaryColor: $('#template-primary').value,
    accentColor: $('#template-accent').value,
    fontPair: $('#template-font-pair').value,
    status: $('#template-status').value,
    isFeatured: $('#template-featured').checked
  };
  try {
    await api(id ? `/invitation-templates/${id}` : '/invitation-templates', {
      method: id ? 'PATCH' : 'POST',
      body: JSON.stringify(body)
    });
    $('#template-form-panel').classList.add('hidden');
    await loadMasterData();
  } catch (error) { $('#template-form-error').textContent = error.message; }
});

// Master: Users
$('#add-user-button').addEventListener('click', () => openUserForm());
$('#close-user-form').addEventListener('click', () => $('#user-form-panel').classList.add('hidden'));
$('#cancel-user-form').addEventListener('click', () => $('#user-form-panel').classList.add('hidden'));
$('#users-table').addEventListener('click', (event) => {
  const id = Number(event.target.dataset.editUser);
  if (id) openUserForm(state.users.find((u) => u.id === id));
});
$('#user-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const id = Number($('#editing-user-id').value);
  const password = $('#user-password').value;
  const body = { displayName: $('#user-display-name').value, roleId: Number($('#user-role').value), isActive: $('#user-active').checked };
  if (password) body.password = password;
  if (!id) { body.email = $('#user-email').value; body.password = password; }
  try {
    await api(id ? `/users/${id}` : '/users', { method: id ? 'PATCH' : 'POST', body: JSON.stringify(body) });
    $('#user-form-panel').classList.add('hidden');
    await loadMasterData();
  } catch (error) { $('#user-form-error').textContent = error.message; }
});

// Master: Sellers
$('#add-seller-button').addEventListener('click', () => openSellerForm());
$('#close-seller-form').addEventListener('click', () => $('#seller-form-panel').classList.add('hidden'));
$('#cancel-seller-form').addEventListener('click', () => $('#seller-form-panel').classList.add('hidden'));
$('#sellers-table').addEventListener('click', async (event) => {
  const editId = Number(event.target.dataset.editSeller);
  const deleteId = Number(event.target.dataset.deleteSeller);
  const generateId = Number(event.target.dataset.generateSellerInvoice);
  const openId = Number(event.target.dataset.openSeller);
  const confirmInvoiceId = Number(event.target.dataset.confirmSellerPayment);
  try {
    if (openId) showSellerDashboard(await api(`/sellers/${openId}/dashboard`));
    if (generateId) showSellerInvoice(await api(`/sellers/${generateId}/invoices/generate`, { method: 'POST' }));
    if (editId) openSellerForm(state.sellers.find((s) => s.id === editId));
    if (deleteId && confirm('Hapus seller ini? Akun login seller juga akan dinonaktifkan.')) {
      await api(`/sellers/${deleteId}`, { method: 'DELETE' });
      await loadMasterData();
    }
    if (confirmInvoiceId && confirm('Konfirmasi pembayaran invoice ini? Masa aktif seller akan diperpanjang otomatis.')) {
      const result = await api(`/seller-invoices/${confirmInvoiceId}/confirm-payment`, { method: 'POST' });
      alert(`Pembayaran dikonfirmasi. Expiry baru: ${dateText(result.seller.expiry_date)}.`);
      await loadMasterData();
    }
  } catch (error) { showError(error); }
});

$('#seller-partner-type')?.addEventListener('change', syncMasterSellerFormByPartnerType);

$('#seller-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const id = Number($('#editing-seller-id').value);
  const status = $('#seller-status').value;
  const body = {
    partnerType: $('#seller-partner-type')?.value || 'reseller',
    sellerId: $('#seller-code').value,
    sellerName: $('#seller-name').value,
    sellerEmail: $('#seller-email').value,
    sellerDomain: $('#seller-domain').value,
    registered: $('#seller-registered').value,
    expiryDate: $('#seller-expiry').value || null,
    billingAmount: Number($('#seller-billing-amount').value),
    revenueAmount: Number($('#seller-revenue-amount').value || 0),
    billingCycle: $('#seller-billing-cycle').value,
    billingCurrency: 'IDR',
    status,
    notes: $('#seller-notes').value,
    loginPassword: $('#seller-login-password').value,
    reactivateAccess: Boolean(id && status === 'active' && $('#seller-status').dataset.initialStatus !== 'active')
  };
  try {
    await api(id ? `/sellers/${id}` : '/sellers', { method: id ? 'PATCH' : 'POST', body: JSON.stringify(body) });
    $('#seller-form-panel').classList.add('hidden');
    await loadMasterData();
  } catch (error) { $('#seller-form-error').textContent = error.message; }
});

$('#close-seller-invoice').addEventListener('click', () => $('#seller-invoice-panel').classList.add('hidden'));
$('#copy-seller-email').addEventListener('click', () => copyText($('#seller-email-text').value, null, 'Teks email invoice disalin!'));
$('#download-seller-pdf').addEventListener('click', async (event) => {
  event.preventDefault();
  const invoiceId = Number(event.currentTarget.dataset.invoiceId);
  if (!invoiceId) return;
  try {
    const response = await fetch(`${API_URL}/seller-invoices/${invoiceId}/pdf`, { headers: { Authorization: `Bearer ${state.token}` } });
    if (!response.ok) throw new Error('PDF tidak dapat dibuat.');
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `invoice-${invoiceId}.pdf`;
    link.click();
    URL.revokeObjectURL(url);
  } catch (error) { showError(error); }
});

// Seller: Clients & Invoices
$('#add-client-button').addEventListener('click', () => openClientForm());
$('#close-client-form').addEventListener('click', () => $('#client-form-panel').classList.add('hidden'));
$('#cancel-client-form').addEventListener('click', () => $('#client-form-panel').classList.add('hidden'));
$('#client-payment-method').addEventListener('change', updateClientPaymentDueDate);
$('#client-template').addEventListener('change', (event) => {
  const opt = event.target.selectedOptions[0];
  const price = Number(opt?.dataset?.price || 0);
  if (price > 0 && !$('#client-revenue').value) $('#client-revenue').value = price;
});

$('#clients-table').addEventListener('click', async (event) => {
  const invoice = Number(event.target.dataset.invoiceClient);
  const edit = Number(event.target.dataset.editClient);
  const studio = Number(event.target.dataset.quickStudio);
  if (invoice) openInvoices(invoice).catch(showError);
  if (edit) openClientForm(state.clients.find((c) => c.id === edit));
  if (studio) {
    try {
      const result = await api(`/client-workspace/${studio}/start`, { method: 'POST' });
      window.location.assign(result.editorPath);
    } catch (error) { showError(error); }
  }
});

$('#client-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const id = Number($('#editing-client-id').value);
  const body = {
    clientName: $('#client-name').value,
    clientCode: $('#client-code').value,
    paymentMethod: $('#client-payment-method').value,
    paymentDueDate: $('#client-payment-due').value || null,
    deadline: $('#client-deadline').value,
    revenue: Number($('#client-revenue').value),
    templateId: Number($('#client-template').value),
    status: $('#client-status').value,
    portalEmail: $('#client-portal-email').value,
    portalPassword: $('#client-portal-password').value
  };
  try {
    await api(id ? `/clients/${id}` : '/clients', { method: id ? 'PATCH' : 'POST', body: JSON.stringify(body) });
    $('#client-form-panel').classList.add('hidden');
    await loadSellerData();
  } catch (error) { $('#client-form-error').textContent = error.message; }
});

$('#seller-checkout-tx-list')?.addEventListener('click', async (event) => {
  const proofId = Number(event.target.dataset.viewTxProof);
  const confirmId = Number(event.target.dataset.confirmTx);
  const cancelId = Number(event.target.dataset.cancelTx);
  try {
    if (proofId) {
      const data = await api(`/seller/checkout-transactions/${proofId}/proof`);
      const proof = String(data.proof || '').trim();
      const match = proof.match(/^data:(image\/(?:jpeg|jpg|png|webp|gif));base64,([A-Za-z0-9+/=\s]+)$/i);
      if (!match) {
        return showError(new Error('Format bukti pembayaran tidak valid atau bukan gambar yang diizinkan.'));
      }
      const mime = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
      const binary = atob(match[2].replace(/\s+/g, ''));
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
      const blobUrl = URL.createObjectURL(new Blob([bytes], { type: mime }));
      window.open(blobUrl, '_blank', 'noopener,noreferrer');
      setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
    }
    if (confirmId && confirm('Konfirmasi pembayaran ini LUNAS? Undangan & akses klien akan langsung aktif.')) {
      const res = await api(`/seller/checkout-transactions/${confirmId}/confirm`, { method: 'POST' });
      await loadSellerData();
      alert(res.message);
    }
    if (cancelId && confirm('Batalkan transaksi checkout ini?')) {
      const res = await api(`/seller/checkout-transactions/${cancelId}/cancel`, { method: 'POST' });
      await loadSellerData();
      alert(res.message);
    }
  } catch (error) { showError(error); }
});

$('#seller-storefront-orders-list')?.addEventListener('click', async (event) => {
  const convertId = Number(event.target.dataset.convertSfOrder);
  const rejectId = Number(event.target.dataset.rejectSfOrder);
  try {
    if (convertId) {
      const res = await api(`/seller/storefront-orders/${convertId}/convert`, { method: 'POST' });
      await loadSellerData();
      alert(res.message || 'Pesanan diterima dan dibuatkan klien!');
    }
    if (rejectId && confirm('Tolak pesanan etalase ini?')) {
      await api(`/seller/storefront-orders/${rejectId}`, { method: 'PATCH', body: JSON.stringify({ status: 'rejected' }) });
      await loadSellerData();
    }
  } catch (error) { showError(error); }
});

$('#seller-topup-list').addEventListener('click', async (event) => {
  const approveId = Number(event.target.dataset.approveTopup);
  const rejectId = Number(event.target.dataset.rejectTopup);
  const topupId = approveId || rejectId;
  if (!topupId) return;
  try {
    await api(`/client-topups/${topupId}`, { method: 'PATCH', body: JSON.stringify({ status: approveId ? 'approved' : 'rejected' }) });
    await loadSellerData();
  } catch (error) { showError(error); }
});

$('#close-invoice-panel').addEventListener('click', () => $('#invoice-panel').classList.add('hidden'));
$('#invoice-list').addEventListener('click', async (event) => {
  const downloadId = Number(event.target.dataset.downloadInvoice);
  const sendId = Number(event.target.dataset.sendInvoice);
  const paidId = Number(event.target.dataset.markInvoicePaid);
  if (downloadId) downloadClientInvoice(downloadId);
  if (sendId || paidId) {
    try {
      await api(`/invoices/${sendId || paidId}/status`, { method: 'PATCH', body: JSON.stringify({ status: paidId ? 'paid' : 'sent' }) });
      await openInvoices(Number($('#invoice-client-id').value));
      await loadSellerData();
    } catch (error) { showError(error); }
  }
});

$('#invoice-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const clientId = Number($('#invoice-client-id').value);
  try {
    await api(`/clients/${clientId}/invoices`, {
      method: 'POST',
      body: JSON.stringify({ amount: Number($('#invoice-amount').value), dueDate: $('#invoice-due-date').value || null, notes: $('#invoice-notes').value })
    });
    await openInvoices(clientId);
    await loadSellerData();
  } catch (error) { $('#invoice-form-error').textContent = error.message; }
});

// Seller: Catalog & Storefront
$('#copy-storefront-link').addEventListener('click', async () => {
  const id = state.sellerStorefront?.seller_domain || state.sellerStorefront?.seller_id;
  if (!id) return alert('Domain seller belum tersedia.');
  const info = await resolveStorefrontLink(id);
  $('#open-storefront-link').href = info.recommended_url;
  const msg = info.subdomain_ready
    ? `Link subdomain etalase berhasil disalin: ${info.recommended_url}`
    : `Subdomain belum aktif — link etalase (URL query) disalin: ${info.recommended_url}`;
  copyText(info.recommended_url, null, msg);
});

$('#storefront-profile-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  try {
    const paymentConfig = {
      qris_mode: $('#sf-qris-mode')?.value || 'pending_setup',
      qris_provider: $('#sf-qris-provider')?.value || 'custom_qris',
      qris_merchant_id: $('#sf-qris-merchant-id')?.value || '',
      qris_create_endpoint: $('#sf-qris-create-ep')?.value || '',
      qris_status_endpoint: $('#sf-qris-status-ep')?.value || '',
      bank_name: $('#sf-bank-name').value,
      bank_account_no: $('#sf-bank-no').value,
      bank_account_name: $('#sf-bank-owner').value
    };
    const apiKeyInput = ($('#sf-qris-api-key')?.value || '').trim();
    const webhookSecretInput = ($('#sf-qris-webhook-secret')?.value || '').trim();
    const staticPayloadInput = ($('#sf-qris-static-payload')?.value || '').trim();
    if (apiKeyInput) paymentConfig.qris_api_key = apiKeyInput;
    if (webhookSecretInput) paymentConfig.qris_webhook_secret = webhookSecretInput;
    if (staticPayloadInput) paymentConfig.qris_static_payload = staticPayloadInput;

    const data = await api('/seller/storefront-profile', {
      method: 'PATCH',
      body: JSON.stringify({
        heroTitle: $('#sf-hero-title').value,
        brandTagline: $('#sf-tagline').value,
        whatsappNumber: $('#sf-whatsapp').value,
        instagramHandle: $('#sf-instagram').value,
        officeAddress: $('#sf-address').value,
        brandColor: $('#sf-brand-color').value,
        accentColor: $('#sf-accent-color').value,
        aboutText: $('#sf-about').value,
        selfEditPriceDelta: Number($('#sf-selfedit-delta').value || 0),
        paymentConfig
      })
    });
    state.sellerStorefront = data.storefront;
    renderSellerCatalog();
    $('#sf-profile-status').textContent = 'Company profile, harga paket, dan setup pembayaran QRIS mitra berhasil disimpan!';
    setTimeout(() => { $('#sf-profile-status').textContent = ''; }, 3500);
  } catch (error) { showError(error); }
});

async function compressSellerAssetImage(file, {
  maxWidth = 256,
  maxHeight = 256,
  targetBytes = 45 * 1024,
  hardMaxBytes = 115 * 1024,
  fillBackground = null,
  qualities = [0.86, 0.78, 0.70, 0.62, 0.54],
  fallbackScaleSteps = [0.82, 0.68],
  defaultBaseName = 'asset'
} = {}) {
  if (!file?.type?.startsWith('image/')) {
    throw new Error('Pilih file gambar yang valid (PNG, JPG, atau WebP).');
  }
  if (file.type === 'image/svg+xml') {
    throw new Error('Gunakan gambar raster PNG, JPG, atau WebP (SVG tidak didukung).');
  }
  if (file.size > 15 * 1024 * 1024) {
    throw new Error('Ukuran file asli terlalu besar (maksimal 15 MB).');
  }

  const img = await new Promise((resolve, reject) => {
    const el = new Image();
    const objUrl = URL.createObjectURL(file);
    el.onload = () => { URL.revokeObjectURL(objUrl); resolve(el); };
    el.onerror = () => { URL.revokeObjectURL(objUrl); reject(new Error('File gambar tidak dapat dibaca.')); };
    el.src = objUrl;
  });

  const toBlob = (canvas, mime, q) => new Promise((resolve) => canvas.toBlob((b) => resolve(b || null), mime, q));
  const render = (limW, limH) => {
    const srcW = Math.max(1, img.naturalWidth || 1);
    const srcH = Math.max(1, img.naturalHeight || 1);
    const scale = Math.min(1, limW / srcW, limH / srcH);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(srcW * scale));
    canvas.height = Math.max(1, Math.round(srcH * scale));
    const ctx = canvas.getContext('2d');
    if (fillBackground) {
      ctx.fillStyle = fillBackground;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas;
  };
  const encode = async (canvas, q) => {
    const webp = await toBlob(canvas, 'image/webp', q);
    if (webp && webp.type === 'image/webp') return { blob: webp, mimeType: 'image/webp' };
    const fallbackMime = (!fillBackground && file.type === 'image/png') ? 'image/png' : 'image/jpeg';
    const fb = await toBlob(canvas, fallbackMime, q);
    if (!fb) throw new Error('Gambar gagal dikompresi oleh browser.');
    return { blob: fb, mimeType: fb.type || fallbackMime };
  };

  let canvas = render(maxWidth, maxHeight);
  let out = await encode(canvas, qualities[0]);
  for (let i = 1; i < qualities.length && out.blob.size > targetBytes; i += 1) {
    out = await encode(canvas, qualities[i]);
  }
  for (const factor of fallbackScaleSteps) {
    if (out.blob.size <= hardMaxBytes) break;
    canvas = render(Math.max(96, Math.round(maxWidth * factor)), Math.max(96, Math.round(maxHeight * factor)));
    out = await encode(canvas, qualities[qualities.length - 1]);
  }
  if (out.blob.size > hardMaxBytes) {
    throw new Error(`Ukuran gambar setelah kompresi (${formatUploadBytes(out.blob.size)}) masih melebihi batas ${formatUploadBytes(hardMaxBytes)}. Gunakan gambar yang lebih sederhana.`);
  }

  const contentBase64 = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || '').split(',')[1] || '');
    reader.onerror = () => reject(new Error('Gagal membaca hasil kompresi gambar.'));
    reader.readAsDataURL(out.blob);
  });

  const ext = out.mimeType === 'image/webp' ? '.webp' : out.mimeType === 'image/png' ? '.png' : '.jpg';
  const originalName = `${String(file.name || defaultBaseName).replace(/\.[^.]+$/, '')}${ext}`;
  return {
    contentBase64,
    mimeType: out.mimeType,
    originalName,
    originalBytes: file.size,
    compressedBytes: out.blob.size
  };
}

$('#sf-logo-file')?.addEventListener('change', async (event) => {
  const input = event.target;
  const file = input.files?.[0];
  const statusEl = $('#sf-logo-status');
  if (!file) return;
  try {
    if (statusEl) {
      statusEl.dataset.busy = '1';
      statusEl.style.color = '#8c5a12';
      statusEl.textContent = 'Mengompresi & mengunggah logo studio…';
    }
    const compressed = await compressSellerAssetImage(file, {
      maxWidth: 256,
      maxHeight: 256,
      targetBytes: 45 * 1024,
      hardMaxBytes: 115 * 1024,
      fillBackground: null,
      qualities: [0.86, 0.78, 0.70, 0.62, 0.54],
      fallbackScaleSteps: [0.75, 0.58],
      defaultBaseName: 'logo-studio'
    });
    const res = await api('/seller/assets/logo', {
      method: 'POST',
      body: JSON.stringify({
        originalName: compressed.originalName,
        contentBase64: compressed.contentBase64
      })
    });
    if (res?.storefront) state.sellerStorefront = res.storefront;
    renderSellerCatalog();
    if (statusEl) {
      delete statusEl.dataset.busy;
      statusEl.style.color = '#14734c';
      statusEl.textContent = `✓ Logo dikompresi (${formatUploadBytes(compressed.originalBytes)} → ${formatUploadBytes(compressed.compressedBytes)}) & tersimpan sebagai logo title!`;
    }
  } catch (error) {
    if (statusEl) {
      delete statusEl.dataset.busy;
      statusEl.style.color = '#b42318';
      statusEl.textContent = error.message || 'Gagal mengunggah logo.';
    }
  } finally {
    input.value = '';
  }
});

$('#sf-logo-delete')?.addEventListener('click', async () => {
  if (!confirm('Hapus logo studio saat ini? Etalase akan kembali memakai inisial nama studio.')) return;
  const statusEl = $('#sf-logo-status');
  try {
    const res = await api('/seller/assets/logo', { method: 'DELETE' });
    if (res?.storefront) state.sellerStorefront = res.storefront;
    renderSellerCatalog();
  } catch (error) {
    if (statusEl) {
      statusEl.style.color = '#b42318';
      statusEl.textContent = error.message || 'Gagal menghapus logo.';
    }
  }
});

$('#sf-qris-file')?.addEventListener('change', async (event) => {
  const input = event.target;
  const file = input.files?.[0];
  const statusEl = $('#sf-qris-status');
  if (!file) return;
  try {
    if (statusEl) {
      statusEl.dataset.busy = '1';
      statusEl.style.color = '#8c5a12';
      statusEl.textContent = 'Mengompresi & mengunggah QRIS manual…';
    }
    const compressed = await compressSellerAssetImage(file, {
      maxWidth: 900,
      maxHeight: 1200,
      targetBytes: 140 * 1024,
      hardMaxBytes: 240 * 1024,
      fillBackground: '#ffffff',
      qualities: [0.82, 0.74, 0.66, 0.58],
      fallbackScaleSteps: [0.82, 0.68],
      defaultBaseName: 'qris-manual'
    });
    const res = await api('/seller/assets/qris', {
      method: 'POST',
      body: JSON.stringify({
        originalName: compressed.originalName,
        contentBase64: compressed.contentBase64
      })
    });
    if (res?.storefront) state.sellerStorefront = res.storefront;
    renderSellerCatalog();
    if (statusEl) {
      delete statusEl.dataset.busy;
      statusEl.style.color = '#14734c';
      statusEl.textContent = `✓ QRIS manual dikompresi (${formatUploadBytes(compressed.originalBytes)} → ${formatUploadBytes(compressed.compressedBytes)}) & tersimpan!`;
    }
  } catch (error) {
    if (statusEl) {
      delete statusEl.dataset.busy;
      statusEl.style.color = '#b42318';
      statusEl.textContent = error.message || 'Gagal mengunggah gambar QRIS manual.';
    }
  } finally {
    input.value = '';
  }
});

$('#sf-qris-delete')?.addEventListener('click', async () => {
  if (!confirm('Hapus gambar QRIS manual saat ini?')) return;
  const statusEl = $('#sf-qris-status');
  try {
    const res = await api('/seller/assets/qris', { method: 'DELETE' });
    if (res?.storefront) state.sellerStorefront = res.storefront;
    renderSellerCatalog();
  } catch (error) {
    if (statusEl) {
      statusEl.style.color = '#b42318';
      statusEl.textContent = error.message || 'Gagal menghapus gambar QRIS.';
    }
  }
});

$('#seller-catalog-config-form')?.addEventListener('submit', async (event) => {
  event.preventDefault();
  const statusEl = $('#seller-cat-config-status');
  const enabledEventTypes = Array.from(document.querySelectorAll('#seller-catalog-config-form input[name="enabledEventTypes"]:checked')).map((el) => el.value);
  const enabledCategories = Array.from(document.querySelectorAll('#seller-catalog-config-form input[name="enabledCategories"]:checked')).map((el) => el.value);
  if (!enabledEventTypes.length) return alert('Pilih minimal 1 klasifikasi utama (jenis undangan).');
  if (!enabledCategories.length) return alert('Pilih minimal 1 kategori gaya.');
  try {
    const res = await api('/seller/catalog-config', {
      method: 'PATCH',
      body: JSON.stringify({
        enabled_event_types: enabledEventTypes,
        enabled_categories: enabledCategories
      })
    });
    state.sellerCatalogConfig = res.catalog_config;
    if (statusEl) {
      statusEl.style.color = '#14734c';
      statusEl.textContent = '✓ Pengaturan kategori etalase tersimpan!';
      setTimeout(() => { statusEl.textContent = ''; }, 3500);
    }
  } catch (error) { showError(error); }
});

let scSearchTimer = null;
$('#sc-search')?.addEventListener('input', () => {
  clearTimeout(scSearchTimer);
  scSearchTimer = setTimeout(() => renderSellerCatalogGrid(true), 180);
});
$('#sc-event-filter')?.addEventListener('change', () => renderSellerCatalogGrid(true));
$('#sc-cat-filter')?.addEventListener('change', () => renderSellerCatalogGrid(true));
$('#sc-status-filter')?.addEventListener('change', () => renderSellerCatalogGrid(true));
$('#sc-load-more-btn')?.addEventListener('click', appendMoreSellerCatalogCards);

$('#sc-bulk-select-all')?.addEventListener('change', (event) => {
  const checked = event.target.checked;
  state.sellerCatalogSelected = state.sellerCatalogSelected || new Set();
  for (const item of getFilteredSellerCatalog()) {
    if (checked) state.sellerCatalogSelected.add(Number(item.id));
    else state.sellerCatalogSelected.delete(Number(item.id));
  }
  renderSellerCatalogGrid(false);
});

$('#seller-catalog-grid').addEventListener('change', (event) => {
  const bulkId = Number(event.target.dataset.bulkTplId);
  if (!bulkId) return;
  state.sellerCatalogSelected = state.sellerCatalogSelected || new Set();
  if (event.target.checked) state.sellerCatalogSelected.add(bulkId);
  else state.sellerCatalogSelected.delete(bulkId);
  updateSellerBulkSelectedCount();
});

$('#sc-bulk-apply')?.addEventListener('click', async () => {
  const ids = Array.from(state.sellerCatalogSelected || []);
  if (!ids.length) return alert('Centang minimal 1 template terlebih dahulu.');
  const eventType = $('#sc-bulk-event')?.value || '';
  const category = $('#sc-bulk-cat')?.value || '';
  const statusChoice = $('#sc-bulk-status')?.value || '';
  const body = { templateIds: ids };
  if (eventType) body.eventType = eventType;
  if (category) body.category = category;
  if (statusChoice === 'enable') body.isEnabled = true;
  if (statusChoice === 'disable') body.isEnabled = false;
  if (!body.eventType && !body.category && body.isEnabled === undefined) {
    return alert('Pilih minimal 1 pengaturan (Jenis Undangan, Kategori Gaya, atau Status Jual) untuk diterapkan.');
  }
  try {
    const res = await api('/seller/catalog/bulk-categorize', {
      method: 'POST',
      body: JSON.stringify(body)
    });
    $('#sc-bulk-event').value = '';
    $('#sc-bulk-cat').value = '';
    $('#sc-bulk-status').value = '';
    await loadSellerCatalog();
    alert(res.message || `${ids.length} template berhasil diperbarui.`);
  } catch (error) { showError(error); }
});

$('#seller-catalog-grid').addEventListener('submit', async (event) => {
  const form = event.target.closest('[data-catalog-form]');
  if (!form) return;
  event.preventDefault();
  const templateId = Number(form.dataset.catalogForm);
  const fd = new FormData(form);
  try {
    await api(`/seller/catalog/${templateId}`, {
      method: 'PUT',
      body: JSON.stringify({
        isEnabled: form.querySelector('[name="isEnabled"]').checked,
        sellingPrice: Number(fd.get('sellingPrice') || 0),
        selfEditPrice: Number(fd.get('selfEditPrice') || 0),
        customName: String(fd.get('customName') || ''),
        customEventType: String(fd.get('customEventType') || ''),
        customCategory: String(fd.get('customCategory') || '')
      })
    });
    await loadSellerCatalog();
    alert('Pengaturan kategori & harga template tersimpan.');
  } catch (error) { showError(error); }
});

// Seller: Workspace, Guests & RSVPs
const handleWorkspaceClick = async (event) => {
  const btn = event.target.closest('button');
  if (!btn) return;
  const startId = Number(btn.dataset.startWorkspace);
  const completeId = Number(btn.dataset.completeWorkspace);
  const reopenId = Number(btn.dataset.reopenWorkspace);
  const toggleClientEditId = Number(btn.dataset.toggleClientEdit);
  const guestId = Number(btn.dataset.manageGuests);
  const copyUrl = btn.dataset.copyPublicLink;
  const exportHtmlId = Number(btn.dataset.exportWsHtml);
  const exportZipId = Number(btn.dataset.exportWsZip);
  const extendExpiryId = Number(btn.dataset.extendWsExpiry);
  try {
    if (copyUrl) return copyText(copyUrl, null, 'Link undangan publik (dengan preview WA) disalin!');
    if (exportHtmlId) {
      return await downloadInvitationArchive(
        `/client-workspace/${exportHtmlId}/export?format=html`,
        `undangan-${exportHtmlId}.html`,
        null,
        btn
      );
    }
    if (exportZipId) {
      return await downloadInvitationArchive(
        `/client-workspace/${exportZipId}/export?format=zip`,
        `undangan-${exportZipId}.zip`,
        null,
        btn
      );
    }
    if (extendExpiryId) {
      if (!confirm('Perpanjang masa aktif undangan ini selama +30 hari?')) return;
      const result = await api(`/client-workspace/${extendExpiryId}/extend-expiry`, {
        method: 'POST',
        body: JSON.stringify({ days: 30 })
      });
      await loadClientWorkspace();
      alert(result.message || 'Masa aktif undangan diperpanjang +30 hari.');
      return;
    }
    if (startId) {
      const result = await api(`/client-workspace/${startId}/start`, { method: 'POST' });
      window.location.assign(result.editorPath);
    }
    if (toggleClientEditId) {
      const allowClientEdit = btn.dataset.nextAllow === '1';
      const result = await api(`/client-workspace/${toggleClientEditId}`, {
        method: 'PATCH',
        body: JSON.stringify({ allowClientEdit })
      });
      await loadClientWorkspace();
      alert(result.message || 'Pengaturan edit mandiri klien diperbarui.');
    }
    if (completeId && confirm('Tandai pekerjaan undangan ini selesai?')) {
      await api(`/client-workspace/${completeId}`, { method: 'PATCH', body: JSON.stringify({ status: 'completed' }) });
      await loadClientWorkspace();
    }
    if (reopenId) {
      await api(`/client-workspace/${reopenId}`, { method: 'PATCH', body: JSON.stringify({ status: 'in_progress' }) });
      await loadClientWorkspace();
    }
    if (guestId) await openGuestRsvpPanel(guestId, 'seller');
  } catch (error) { showError(error); }
};

$('#workspace-task-list').addEventListener('click', handleWorkspaceClick);
$('#workspace-completed-list').addEventListener('click', handleWorkspaceClick);
$('#close-guest-rsvp').addEventListener('click', () => $('#guest-rsvp-panel').classList.add('hidden'));

$('#guest-add-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const ctx = state.activeGuestContext;
  if (!ctx) return;
  try {
    await api(`/client-workspace/${ctx.clientId}/guests`, {
      method: 'POST',
      body: JSON.stringify({
        guestName: $('#guest-name-input').value,
        guestGroup: $('#guest-group-input').value,
        phone: $('#guest-phone-input').value,
        maxPax: Number($('#guest-pax-input').value || 2)
      })
    });
    event.target.reset();
    $('#guest-group-input').value = 'Umum';
    $('#guest-pax-input').value = '2';
    await openGuestRsvpPanel(ctx.clientId, 'seller');
    await loadClientWorkspace();
  } catch (error) { showError(error); }
});

$('#seller-guest-search')?.addEventListener('input', () => renderSellerGuestList());

$('#copy-all-seller-links')?.addEventListener('click', async () => {
  const ctx = state.activeGuestContext;
  if (!ctx || ctx.mode !== 'seller') return;
  if (!ctx.publicSlug) {
    const statusEl = $('#seller-copy-status');
    if (statusEl) statusEl.textContent = 'Publikasikan undangan terlebih dahulu agar link tamu aktif.';
    return;
  }
  const lines = (ctx.guests || []).map((g, idx) => {
    const fullName = `${g.salutation || ''} ${g.guest_name}`.trim();
    const url = buildPublicInvitationUrl(ctx.templateSlug, ctx.publicSlug, fullName);
    return `${idx + 1}. ${fullName}\n${url}`;
  });
  if (!lines.length) {
    const statusEl = $('#seller-copy-status');
    if (statusEl) statusEl.textContent = 'Belum ada tamu untuk disalin.';
    return;
  }
  await copyText(lines.join('\n\n'), $('#seller-copy-status'), `${lines.length} link tamu personal berhasil disalin!`);
});

$('#guest-rsvp-panel').addEventListener('click', async (event) => {
  const ctx = state.activeGuestContext;
  if (!ctx) return;
  const copyUrl = event.target.dataset.copyGuestLink;
  const sellerCopyMsgId = Number(event.target.dataset.sellerCopyMsg);
  const sellerSendWaId = Number(event.target.dataset.sellerSendWa);
  const checkinGuestId = Number(event.target.dataset.sellerCheckinGuest);
  const delGuest = Number(event.target.dataset.deleteGuest);
  const delRsvp = Number(event.target.dataset.deleteRsvp);
  if (copyUrl) return copyText(copyUrl, $('#seller-copy-status'), `Link personal untuk ${event.target.dataset.guestLabel} disalin!`);
  if (sellerCopyMsgId) {
    const g = (ctx.guests || []).find((x) => Number(x.id) === sellerCopyMsgId);
    if (!g) return;
    const fullName = `${g.salutation || ''} ${g.guest_name}`.trim();
    const url = ctx.publicSlug ? buildPublicInvitationUrl(ctx.templateSlug, ctx.publicSlug, fullName) : '';
    const msg = buildPersonalizedGuestMessage(getSellerShareConfig(ctx), g, url);
    return copyText(msg, $('#seller-copy-status'), `Pesan WhatsApp untuk ${fullName} disalin!`);
  }
  if (sellerSendWaId) {
    const g = (ctx.guests || []).find((x) => Number(x.id) === sellerSendWaId);
    if (!g) return;
    const fullName = `${g.salutation || ''} ${g.guest_name}`.trim();
    const url = ctx.publicSlug ? buildPublicInvitationUrl(ctx.templateSlug, ctx.publicSlug, fullName) : '';
    const msg = buildPersonalizedGuestMessage(getSellerShareConfig(ctx), g, url);
    const phone = normalizeWaPhone(g.phone);
    const waUrl = phone
      ? `https://wa.me/${encodeURIComponent(phone)}?text=${encodeURIComponent(msg)}`
      : `https://wa.me/?text=${encodeURIComponent(msg)}`;
    window.open(waUrl, '_blank', 'noopener');
    const statusEl = $('#seller-copy-status');
    if (statusEl) statusEl.textContent = `Membuka WhatsApp untuk ${fullName}...`;
    return;
  }
  try {
    if (checkinGuestId) {
      const undo = event.target.dataset.undo === '1';
      const pax = Number(event.target.dataset.pax || 2);
      const res = await api(`/client-workspace/${ctx.clientId}/guests/checkin`, {
        method: 'POST',
        body: JSON.stringify({ guestId: checkinGuestId, pax, undo })
      });
      await openGuestRsvpPanel(ctx.clientId, 'seller');
      alert(res.message);
      return;
    }
    if (delGuest && confirm('Hapus tamu ini?')) {
      await api(`/client-workspace/${ctx.clientId}/guests/${delGuest}`, { method: 'DELETE' });
      await openGuestRsvpPanel(ctx.clientId, 'seller');
    }
    if (delRsvp && confirm('Hapus ucapan RSVP ini?')) {
      await api(`/client-workspace/${ctx.clientId}/rsvps/${delRsvp}`, { method: 'DELETE' });
      await openGuestRsvpPanel(ctx.clientId, 'seller');
    }
  } catch (error) { showError(error); }
});

// Seller: Invoice Design & Uploads
$('#invoice-design-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  try {
    const result = await api('/invoice-design', {
      method: 'PUT',
      body: JSON.stringify({
        businessName: $('#invoice-design-business').value,
        primaryColor: $('#invoice-design-primary').value,
        accentColor: $('#invoice-design-accent').value,
        footerNote: $('#invoice-design-footer').value
      })
    });
    renderInvoiceDesign(result.design);
    $('#invoice-design-error').textContent = 'Desain invoice tersimpan.';
  } catch (error) { $('#invoice-design-error').textContent = error.message; }
});
['#invoice-design-business', '#invoice-design-primary', '#invoice-design-accent', '#invoice-design-footer']
  .forEach((sel) => $(sel).addEventListener('input', renderInvoiceDesignPreview));

document.addEventListener('click', (event) => {
  const period = event.target.dataset.revenuePeriod;
  if (!period) return;
  sellerRevenuePeriod = period;
  renderSellerRevenueChart();
});

$('#seller-nav').addEventListener('click', (event) => {
  const workspaceToggle = event.target.closest('[data-workspace-toggle]');
  const uploadToggle = event.target.closest('[data-workspace-upload-toggle]');
  const uploadType = event.target.closest('[data-workspace-upload-type]')?.dataset.workspaceUploadType;
  if (workspaceToggle) {
    const hidden = $('#workspace-subnav').classList.toggle('hidden');
    workspaceToggle.setAttribute('aria-expanded', String(!hidden));
  }
  if (uploadToggle) {
    const hidden = $('#workspace-upload-types').classList.toggle('hidden');
    uploadToggle.setAttribute('aria-expanded', String(!hidden));
  }
  if (uploadType) setWorkspaceUploadType(uploadType);
});

$('#workspace-file-input').addEventListener('change', (event) => {
  const file = event.target.files?.[0];
  const validType = workspaceUploadType === 'image' ? file?.type.startsWith('image/') : file?.type.startsWith('audio/');
  $('#workspace-file-status').textContent = file ? `Dipilih: ${file.name}` : 'Belum ada file yang dipilih.';
  $('#workspace-upload-error').textContent = file && !validType ? 'Jenis file tidak sesuai dengan pilihan upload.' : '';
});

function formatUploadBytes(bytes) {
  const n = Number(bytes || 0);
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  if (n >= 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  return `${n} B`;
}

async function compressDashboardImageFile(file) {
  if (!file?.type?.startsWith('image/')) throw new Error('Pilih file gambar yang valid.');
  if (file.size > 25 * 1024 * 1024) throw new Error('Ukuran file foto asli terlalu besar (maks 25 MB).');

  const img = await new Promise((resolve, reject) => {
    const el = new Image();
    const objUrl = URL.createObjectURL(file);
    el.onload = () => { URL.revokeObjectURL(objUrl); resolve(el); };
    el.onerror = () => { URL.revokeObjectURL(objUrl); reject(new Error('File gambar tidak dapat dibaca.')); };
    el.src = objUrl;
  });

  const targetMaxBytes = 260 * 1024;
  let maxDim = 1400;
  const toBlob = (canvas, mime, q) => new Promise((resolve) => canvas.toBlob((b) => resolve(b || null), mime, q));
  const render = (limit) => {
    const scale = Math.min(1, limit / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas;
  };
  const encode = async (canvas, q) => {
    const webp = await toBlob(canvas, 'image/webp', q);
    if (webp && webp.type === 'image/webp') return { blob: webp, mimeType: 'image/webp' };
    const fallbackMime = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
    const fb = await toBlob(canvas, fallbackMime, q);
    if (!fb) throw new Error('Gambar tidak dapat dikompresi.');
    return { blob: fb, mimeType: fb.type || fallbackMime };
  };

  let canvas = render(maxDim);
  const qualities = [0.82, 0.72, 0.64, 0.56];
  let out = await encode(canvas, qualities[0]);
  for (let i = 1; i < qualities.length && out.blob.size > targetMaxBytes; i += 1) {
    out = await encode(canvas, qualities[i]);
  }
  if (out.blob.size > targetMaxBytes) {
    canvas = render(1080);
    out = await encode(canvas, 0.68);
  }
  const ext = out.mimeType === 'image/webp' ? '.webp' : out.mimeType === 'image/png' ? '.png' : '.jpg';
  const originalName = `${String(file.name || 'photo').replace(/\.[^.]+$/, '')}${ext}`;
  return {
    blob: out.blob,
    mimeType: out.mimeType,
    originalName,
    originalBytes: file.size,
    compressedBytes: out.blob.size
  };
}

$('#workspace-upload-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const file = $('#workspace-file-input').files?.[0];
  const isCorrectType = workspaceUploadType === 'image' ? file?.type.startsWith('image/') : file?.type.startsWith('audio/');
  const button = $('#workspace-upload-submit');
  try {
    if (!workspaceUploadType || !file || !isCorrectType) throw new Error('Pilih file dengan jenis yang sesuai.');
    button.disabled = true;

    let uploadBlob = file;
    let uploadName = file.name;
    let uploadMime = file.type;
    let statusSummary = 'File berhasil diunggah.';

    if (workspaceUploadType === 'image') {
      $('#workspace-file-status').textContent = 'Mengompresi foto otomatis…';
      const compressed = await compressDashboardImageFile(file);
      if (compressed.compressedBytes > 3 * 1024 * 1024) {
        throw new Error('Ukuran foto setelah kompresi masih melebihi 3 MB.');
      }
      uploadBlob = compressed.blob;
      uploadName = compressed.originalName;
      uploadMime = compressed.mimeType;
      statusSummary = `Foto dikompresi otomatis (${formatUploadBytes(compressed.originalBytes)} → ${formatUploadBytes(compressed.compressedBytes)}) dan berhasil diunggah.`;
    } else if (file.size > 3 * 1024 * 1024) {
      throw new Error('Ukuran file musik maksimum adalah 3 MB.');
    }

    const contentBase64 = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(',')[1]);
      reader.onerror = () => reject(new Error('File tidak dapat dibaca.'));
      reader.readAsDataURL(uploadBlob);
    });
    await api('/workspace-uploads', {
      method: 'POST',
      body: JSON.stringify({
        clientId: Number($('#workspace-upload-client').value),
        fileType: workspaceUploadType,
        originalName: uploadName,
        mimeType: uploadMime,
        contentBase64
      })
    });
    event.target.reset();
    $('#workspace-file-status').textContent = statusSummary;
    await loadWorkspaceUploads();
  } catch (error) { $('#workspace-upload-error').textContent = error.message; } finally { button.disabled = false; }
});

$('#workspace-upload-list').addEventListener('click', async (event) => {
  const downloadId = Number(event.target.dataset.downloadWorkspaceUpload);
  const deleteId = Number(event.target.dataset.deleteWorkspaceUpload);
  if (downloadId) downloadWorkspaceUpload(downloadId).catch(showError);
  if (deleteId && confirm('Hapus file ini dari server?')) {
    try {
      await api(`/workspace-uploads/${deleteId}`, { method: 'DELETE' });
      await loadWorkspaceUploads();
    } catch (error) { showError(error); }
  }
});

// Client Portal events
$('#client-topup-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  try {
    await api('/client-portal/topups', {
      method: 'POST',
      body: JSON.stringify({
        clientId: Number($('#client-topup-order').value),
        amount: Number($('#client-topup-amount').value),
        note: $('#client-topup-note').value
      })
    });
    event.target.reset();
    $('#client-topup-error').textContent = 'Permintaan top up dikirim.';
    await loadClientPortal();
  } catch (error) { $('#client-topup-error').textContent = error.message; }
});

$('#client-order-list').addEventListener('click', (event) => {
  const btn = event.target.closest('button');
  if (!btn) return;
  const shareId = Number(btn.dataset.shareClientOrder);
  const guestOrderId = Number(btn.dataset.clientManageGuests);
  const personalizeId = Number(btn.dataset.clientPersonalize);
  const exportHtmlId = Number(btn.dataset.clientExportHtml);
  const exportZipId = Number(btn.dataset.clientExportZip);
  if (exportHtmlId) {
    const order = state.clientPortal?.orders?.find((item) => item.id === exportHtmlId);
    const slug = (order?.public_slug || order?.client_code || `undangan-${exportHtmlId}`).toLowerCase().replace(/[^a-z0-9-]+/g, '-');
    downloadInvitationArchive(
      `/client-portal/orders/${exportHtmlId}/export?format=html`,
      `${slug}.html`,
      $('#client-copy-status'),
      btn
    );
    return;
  }
  if (exportZipId) {
    const order = state.clientPortal?.orders?.find((item) => item.id === exportZipId);
    const slug = (order?.public_slug || order?.client_code || `undangan-${exportZipId}`).toLowerCase().replace(/[^a-z0-9-]+/g, '-');
    downloadInvitationArchive(
      `/client-portal/orders/${exportZipId}/export?format=zip`,
      `${slug}.zip`,
      $('#client-copy-status'),
      btn
    );
    return;
  }
  if (shareId) {
    const order = state.clientPortal?.orders?.find((item) => item.id === shareId);
    if (order) copyText(clientShareText(order), $('#client-copy-status'), 'Teks pesanan berhasil disalin.');
  }
  if (personalizeId) openGuestRsvpPanel(personalizeId, 'client', 'personalize').catch(showError);
  if (guestOrderId) openGuestRsvpPanel(guestOrderId, 'client', 'guests').catch(showError);
});

$('#close-client-guest-rsvp').addEventListener('click', () => $('#client-guest-rsvp-panel').classList.add('hidden'));

$('#client-portal-tabs').addEventListener('click', (event) => {
  const tab = event.target.closest('[data-cp-tab]')?.dataset.cpTab;
  if (tab) switchClientPortalPanelTab(tab);
});

$('#cp-msg-preset').addEventListener('change', (event) => {
  const preset = event.target.value;
  if (MESSAGE_PRESETS[preset]) {
    $('#cp-msg-template').value = MESSAGE_PRESETS[preset];
  }
  updateClientPersonalizationPreview();
});

['#cp-couple-names', '#cp-event-title', '#cp-event-date', '#cp-event-time', '#cp-venue-name', '#cp-venue-address', '#cp-guest-font', '#cp-guest-font-style', '#cp-msg-template']
  .forEach((sel) => $(sel).addEventListener('input', updateClientPersonalizationPreview));

$('#cp-token-bar').addEventListener('click', (event) => {
  const token = event.target.closest('[data-insert-token]')?.dataset.insertToken;
  if (!token) return;
  const ta = $('#cp-msg-template');
  const start = ta.selectionStart ?? ta.value.length;
  const end = ta.selectionEnd ?? ta.value.length;
  ta.value = `${ta.value.slice(0, start)}${token}${ta.value.slice(end)}`;
  ta.focus();
  ta.setSelectionRange(start + token.length, start + token.length);
  $('#cp-msg-preset').value = 'custom';
  updateClientPersonalizationPreview();
});

$('#client-share-config-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const ctx = state.activeGuestContext;
  if (!ctx || ctx.mode !== 'client') return;
  try {
    const payload = readClientShareForm();
    const res = await api(`/client-portal/orders/${ctx.clientId}/share-config`, {
      method: 'PUT',
      body: JSON.stringify(payload)
    });
    ctx.shareConfig = res.shareConfig;
    if (res.publicSlug && !ctx.publicSlug) ctx.publicSlug = res.publicSlug;
    renderClientPersonalizedGuestList();
    $('#cp-share-status').textContent = 'Personalisasi pesan & font undangan tersimpan!';
    setTimeout(() => { if ($('#cp-share-status')) $('#cp-share-status').textContent = ''; }, 2600);
    await loadClientPortal();
  } catch (error) { showError(error); }
});

$('#client-guest-search').addEventListener('input', renderClientPersonalizedGuestList);

$('#client-guest-add-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const ctx = state.activeGuestContext;
  if (!ctx) return;
  try {
    await api(`/client-portal/orders/${ctx.clientId}/guests`, {
      method: 'POST',
      body: JSON.stringify({
        salutation: $('#client-guest-salutation').value,
        guestName: $('#client-guest-name').value,
        guestGroup: $('#client-guest-group').value,
        phone: $('#client-guest-phone').value,
        maxPax: Number($('#client-guest-pax').value || 2),
        notes: $('#client-guest-notes').value
      })
    });
    event.target.reset();
    $('#client-guest-salutation').value = 'Bapak/Ibu/Saudara/i';
    $('#client-guest-group').value = 'Umum';
    $('#client-guest-pax').value = '2';
    await openGuestRsvpPanel(ctx.clientId, 'client', 'guests');
    await loadClientPortal();
  } catch (error) { showError(error); }
});

$('#client-guest-rsvp-panel').addEventListener('click', async (event) => {
  const ctx = state.activeGuestContext;
  if (!ctx || ctx.mode !== 'client') return;

  const copyUrl = event.target.dataset.copyGuestLink;
  if (copyUrl) return copyText(copyUrl, $('#client-copy-status'), `Link undangan untuk ${event.target.dataset.guestLabel} disalin!`);

  const togglePreviewId = Number(event.target.dataset.toggleGuestPreview);
  if (togglePreviewId) {
    const box = $(`#guest-msg-preview-${togglePreviewId}`);
    if (box) box.classList.toggle('hidden');
    return;
  }

  const copyMsgId = Number(event.target.dataset.copyGuestMsg);
  if (copyMsgId) {
    const g = (ctx.guests || []).find((x) => Number(x.id) === copyMsgId);
    if (!g) return;
    const fullName = `${g.salutation || ''} ${g.guest_name}`.trim();
    const url = ctx.publicSlug ? buildPublicInvitationUrl(ctx.templateSlug, ctx.publicSlug, fullName) : '';
    const msg = buildPersonalizedGuestMessage(ctx.shareConfig, g, url);
    await copyText(msg, $('#client-copy-status'), `Pesan undangan personal untuk ${fullName} disalin!`);
    return;
  }

  const waGuestId = Number(event.target.dataset.sendWaGuest);
  if (waGuestId) {
    const g = (ctx.guests || []).find((x) => Number(x.id) === waGuestId);
    if (!g || !g.phone) return;
    const fullName = `${g.salutation || ''} ${g.guest_name}`.trim();
    const url = ctx.publicSlug ? buildPublicInvitationUrl(ctx.templateSlug, ctx.publicSlug, fullName) : '';
    const msg = buildPersonalizedGuestMessage(ctx.shareConfig, g, url);
    window.open(`https://wa.me/${encodeURIComponent(g.phone)}?text=${encodeURIComponent(msg)}`, '_blank', 'noopener');
    try {
      await api(`/client-portal/orders/${ctx.clientId}/guests/${waGuestId}`, {
        method: 'PATCH',
        body: JSON.stringify({ sentStatus: 'sent' })
      });
      await openGuestRsvpPanel(ctx.clientId, 'client', 'guests');
    } catch { /* ignore */ }
    return;
  }

  const toggleSentId = Number(event.target.dataset.toggleSentGuest);
  if (toggleSentId) {
    try {
      await api(`/client-portal/orders/${ctx.clientId}/guests/${toggleSentId}`, {
        method: 'PATCH',
        body: JSON.stringify({ sentStatus: event.target.dataset.nextSent })
      });
      await openGuestRsvpPanel(ctx.clientId, 'client', 'guests');
    } catch (error) { showError(error); }
    return;
  }

  const cpCheckinId = Number(event.target.dataset.cpCheckinGuest);
  if (cpCheckinId) {
    try {
      const undo = event.target.dataset.undo === '1';
      const pax = Number(event.target.dataset.pax || 2);
      const res = await api(`/client-portal/orders/${ctx.clientId}/guests/checkin`, {
        method: 'POST',
        body: JSON.stringify({ guestId: cpCheckinId, pax, undo })
      });
      if ($('#cp-checkin-status')) $('#cp-checkin-status').textContent = res.message;
      await openGuestRsvpPanel(ctx.clientId, 'client', 'checkin');
    } catch (error) { showError(error); }
    return;
  }

  const delGuest = Number(event.target.dataset.deleteGuest);
  if (delGuest && confirm('Hapus data tamu ini?')) {
    try {
      await api(`/client-portal/orders/${ctx.clientId}/guests/${delGuest}`, { method: 'DELETE' });
      await openGuestRsvpPanel(ctx.clientId, 'client', 'guests');
      await loadClientPortal();
    } catch (error) { showError(error); }
  }
});

$('#cp-checkin-search')?.addEventListener('input', renderClientCheckinTab);
$('#cp-checkin-submit')?.addEventListener('click', async () => {
  const ctx = state.activeGuestContext;
  if (!ctx || ctx.mode !== 'client') return;
  const code = ($('#cp-checkin-code')?.value || '').trim();
  if (!code) return alert('Masukkan atau scan kode QR check-in (contoh: CHK-...).');
  try {
    const res = await api(`/client-portal/orders/${ctx.clientId}/guests/checkin`, {
      method: 'POST',
      body: JSON.stringify({ code, pax: Number($('#cp-checkin-pax')?.value || 2) })
    });
    $('#cp-checkin-code').value = '';
    if ($('#cp-checkin-status')) $('#cp-checkin-status').textContent = res.message;
    await openGuestRsvpPanel(ctx.clientId, 'client', 'checkin');
  } catch (error) {
    if ($('#cp-checkin-status')) $('#cp-checkin-status').textContent = error.message;
  }
});

$('#cp-checkin-cam-btn')?.addEventListener('click', async () => {
  if (activeQrStream) {
    stopQrCameraScanner();
    return;
  }
  if (!('BarcodeDetector' in window) || !navigator.mediaDevices?.getUserMedia) {
    alert('Browser Anda belum mendukung scan QR kamera langsung. Gunakan Chrome/Edge/Android terbaru atau ketik kode CHK-... secara manual.');
    return;
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
    activeQrStream = stream;
    const video = $('#cp-qr-video');
    video.srcObject = stream;
    await video.play();
    $('#cp-qr-video-box').classList.remove('hidden');
    $('#cp-checkin-cam-btn').textContent = 'Tutup Kamera';
    const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
    const scanLoop = async () => {
      if (!activeQrStream) return;
      try {
        const codes = await detector.detect(video);
        if (codes.length && codes[0].rawValue) {
          $('#cp-checkin-code').value = codes[0].rawValue.trim();
          stopQrCameraScanner();
          $('#cp-checkin-submit').click();
          return;
        }
      } catch { /* ignore frame error */ }
      activeQrRaf = requestAnimationFrame(scanLoop);
    };
    activeQrRaf = requestAnimationFrame(scanLoop);
  } catch (error) {
    stopQrCameraScanner();
    alert(`Kamera tidak dapat dibuka: ${error.message}`);
  }
});

// Bulk Import & CSV Export (Client Portal & Seller Workspace)
function bindBulkAndCsvControls(prefix, mode) {
  const toggleBtn = $(`#toggle-${prefix}-bulk-import`);
  const box = $(`#${prefix}-bulk-import-box`);
  const fileInput = $(`#${prefix}-bulk-file`);
  const textarea = $(`#${prefix}-bulk-text`);
  const countEl = $(`#${prefix}-bulk-count`);
  const submitBtn = $(`#${prefix}-bulk-submit`);
  const exportGuestsBtn = $(`#export-${prefix}-guests-csv`);
  const exportRsvpsBtn = $(`#export-${prefix}-rsvps-csv`);

  const refreshCount = () => {
    const parsed = parseBulkGuestsText(textarea?.value || '');
    if (countEl) countEl.textContent = `${parsed.length} tamu siap diimpor`;
  };

  toggleBtn?.addEventListener('click', () => box?.classList.toggle('hidden'));
  textarea?.addEventListener('input', refreshCount);
  fileInput?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    textarea.value = await file.text();
    refreshCount();
  });

  submitBtn?.addEventListener('click', async () => {
    const ctx = state.activeGuestContext;
    if (!ctx || ctx.mode !== mode) return;
    const guests = parseBulkGuestsText(textarea.value);
    if (!guests.length) return alert('Masukkan minimal 1 nama tamu untuk diimpor.');
    try {
      submitBtn.disabled = true;
      const endpoint = mode === 'seller'
        ? `/client-workspace/${ctx.clientId}/guests/bulk`
        : `/client-portal/orders/${ctx.clientId}/guests/bulk`;
      const res = await api(endpoint, { method: 'POST', body: JSON.stringify({ guests }) });
      textarea.value = '';
      if (fileInput) fileInput.value = '';
      refreshCount();
      box?.classList.add('hidden');
      await openGuestRsvpPanel(ctx.clientId, mode, 'guests');
      if (mode === 'seller') await loadClientWorkspace();
      else await loadClientPortal();
      alert(`Impor selesai: ${res.insertedCount} tamu ditambahkan${res.skippedCount ? `, ${res.skippedCount} dilewati (duplikat/kosong)` : ''}.`);
    } catch (error) {
      showError(error);
    } finally {
      submitBtn.disabled = false;
    }
  });

  exportGuestsBtn?.addEventListener('click', () => {
    const ctx = state.activeGuestContext;
    if (!ctx) return;
    const list = ctx.guests || [];
    if (!list.length) return alert('Belum ada data tamu untuk diekspor.');
    const rows = list.map((g) => {
      const fullName = `${g.salutation || ''} ${g.guest_name}`.trim();
      const link = ctx.publicSlug ? buildPublicInvitationUrl(ctx.templateSlug, ctx.publicSlug, fullName) : '';
      return [g.salutation || '', g.guest_name, g.phone || '', g.guest_group || 'Umum', g.max_pax || 2, g.sent_status === 'sent' ? 'Terkirim' : 'Belum', link, g.notes || ''];
    });
    downloadCsvFile(`daftar-tamu-${ctx.clientId}.csv`, ['Sapaan', 'Nama Tamu', 'WhatsApp', 'Grup', 'Kuota', 'Status Kirim', 'Link Undangan', 'Catatan'], rows);
  });

  exportRsvpsBtn?.addEventListener('click', () => {
    const ctx = state.activeGuestContext;
    if (!ctx) return;
    const list = ctx.rsvps || [];
    if (!list.length) return alert('Belum ada data RSVP untuk diekspor.');
    const rows = list.map((r) => [r.guest_name, statusText(r.attendance), r.guest_count, r.message || '', dateText(r.created_at, true)]);
    downloadCsvFile(`rsvp-ucapan-${ctx.clientId}.csv`, ['Nama Tamu', 'Kehadiran', 'Jumlah Tamu', 'Ucapan', 'Waktu'], rows);
  });
}

bindBulkAndCsvControls('seller', 'seller');
bindBulkAndCsvControls('client', 'client');

// Roles, Permissions & QRIS Subscription Actions
document.addEventListener('click', async (event) => {
  const paySubBtn = event.target.closest('[data-pay-seller-sub]');
  if (paySubBtn) {
    const planCode = paySubBtn.dataset.paySellerSub;
    const origText = paySubBtn.textContent;
    paySubBtn.disabled = true;
    paySubBtn.textContent = 'Menyiapkan halaman pembayaran QRIS...';
    try {
      await startSellerSubscriptionQris(planCode);
    } finally {
      paySubBtn.disabled = false;
      paySubBtn.textContent = origText;
    }
    return;
  }

  const confirmSubBtn = event.target.closest('[data-confirm-sub-payment]');
  if (confirmSubBtn) {
    const paymentId = Number(confirmSubBtn.dataset.confirmSubPayment);
    if (paymentId && confirm('Konfirmasi pembayaran langganan QRIS partner ini LUNAS? Masa aktif akan langsung diperpanjang (dan komisi affiliator 30% otomatis dikreditkan jika ini pembayaran pertama leads baru).')) {
      try {
        const res = await api(`/master/subscription-payments/${paymentId}/confirm`, { method: 'POST' });
        await loadMasterData();
        alert(res.message || 'Langganan partner berhasil diaktifkan.');
      } catch (error) { showError(error); }
    }
    return;
  }

  const gotoViewBtn = event.target.closest('[data-goto-view]');
  if (gotoViewBtn) {
    showView(gotoViewBtn.dataset.gotoView);
    return;
  }

  const affPromoBtn = event.target.closest('[data-aff-promo]');
  if (affPromoBtn) {
    const type = affPromoBtn.dataset.affPromo || 'wo';
    const area = $('#aff-promo-text');
    const code = state.affiliateProfile?.affiliate_code || '';
    const landingUrl = $('#aff-link-landing')?.value || '';
    if (area) {
      area.dataset.promoType = type;
      const text = buildAffiliatePromoCopy(type, code, landingUrl);
      area.value = text;
      const waBtn = $('#aff-share-wa-btn');
      if (waBtn) waBtn.href = `https://wa.me/?text=${encodeURIComponent(text)}`;
    }
    document.querySelectorAll('[data-aff-promo]').forEach((b) => b.classList.toggle('lime-action', b === affPromoBtn));
    return;
  }

  const approvePayoutBtn = event.target.closest('[data-approve-payout]');
  if (approvePayoutBtn) {
    const payoutId = Number(approvePayoutBtn.dataset.approvePayout);
    const transferRef = prompt('Masukkan nomor referensi transfer bank / e-wallet (opsional):', '');
    if (transferRef === null) return;
    const adminNote = prompt('Catatan untuk affiliator (opsional):', 'Transfer komisi berhasil dikirim.');
    if (adminNote === null) return;
    try {
      const res = await api(`/master/affiliate-payouts/${payoutId}/approve`, {
        method: 'POST',
        body: JSON.stringify({ transferReference: transferRef, adminNote })
      });
      await loadMasterData();
      alert(res.message || 'Pencairan ditandai sudah ditransfer.');
    } catch (error) { showError(error); }
    return;
  }

  const rejectPayoutBtn = event.target.closest('[data-reject-payout]');
  if (rejectPayoutBtn) {
    const payoutId = Number(rejectPayoutBtn.dataset.rejectPayout);
    const reason = prompt('Alasan penolakan (saldo akan otomatis dikembalikan ke saldo affiliator):', 'Nomor rekening tidak sesuai.');
    if (reason === null) return;
    try {
      const res = await api(`/master/affiliate-payouts/${payoutId}/reject`, {
        method: 'POST',
        body: JSON.stringify({ adminNote: reason })
      });
      await loadMasterData();
      alert(res.message || 'Pengajuan pencairan ditolak dan saldo dikembalikan.');
    } catch (error) { showError(error); }
    return;
  }

  const toggleAffBtn = event.target.closest('[data-toggle-affiliate]');
  if (toggleAffBtn) {
    const affId = Number(toggleAffBtn.dataset.toggleAffiliate);
    const nextStatus = toggleAffBtn.dataset.nextStatus;
    if (confirm(`Ubah status affiliator ini menjadi ${nextStatus === 'active' ? 'Aktif' : 'Ditangguhkan'}?`)) {
      try {
        await api(`/master/affiliates/${affId}`, {
          method: 'PATCH',
          body: JSON.stringify({ status: nextStatus })
        });
        await loadMasterData();
      } catch (error) { showError(error); }
    }
    return;
  }

  const roleId = Number(event.target.dataset.manageRole);
  const permissionId = Number(event.target.dataset.deletePermission);
  const editPermissionId = Number(event.target.dataset.editPermission);
  if (roleId) {
    const role = state.roles.find((item) => item.id === roleId);
    if (role) openRoleEditor(role);
  }
  if (event.target.id === 'close-role-editor') $('#role-editor-panel').classList.add('hidden');
  if (permissionId && confirm('Hapus custom permission ini?')) {
    try { await api(`/permissions/${permissionId}`, { method: 'DELETE' }); await loadMasterData(); } catch (error) { showError(error); }
  }
  if (editPermissionId) {
    const permission = state.permissions.find((item) => item.id === editPermissionId);
    const label = prompt('Label permission', permission?.label || '');
    const area = prompt('Area permission', permission?.area || '');
    if (label && area) {
      try { await api(`/permissions/${editPermissionId}`, { method: 'PATCH', body: JSON.stringify({ label, area }) }); await loadMasterData(); } catch (error) { showError(error); }
    }
  }
});

document.addEventListener('submit', async (event) => {
  if (event.target.id === 'role-permission-form') {
    event.preventDefault();
    const roleId = Number($('#editing-role-id').value);
    const permissionKeys = [...document.querySelectorAll('#permission-checkboxes input:checked')].map((i) => i.value);
    try { await api(`/roles/${roleId}/permissions`, { method: 'PATCH', body: JSON.stringify({ permissionKeys }) }); await loadMasterData(); } catch (error) { showError(error); }
  }
  if (event.target.id === 'custom-permission-form') {
    event.preventDefault();
    try {
      await api('/permissions', {
        method: 'POST',
        body: JSON.stringify({
          permissionKey: $('#custom-permission-key').value,
          label: $('#custom-permission-label').value,
          area: $('#custom-permission-area').value
        })
      });
      event.target.reset();
      await loadMasterData();
    } catch (error) { showError(error); }
  }
});

$('#affiliate-nav')?.addEventListener('click', (event) => {
  const link = event.target.closest('a[data-view]');
  if (!link) return;
  event.preventDefault();
  showView(link.dataset.view);
});

$('#sub-referral-apply-btn')?.addEventListener('click', async () => {
  const code = String($('#sub-referral-input')?.value || '').trim().toUpperCase();
  const fb = $('#sub-ref-feedback');
  if (!code) {
    sellerSubMeta.appliedReferralCode = '';
    sellerSubMeta.appliedDiscount = 0;
    if (fb) { fb.style.color = '#667085'; fb.textContent = 'Kode referal dikosongkan.'; }
    renderSellerSubPlans();
    return;
  }
  try {
    const res = await fetch(`${API_URL}/public/referral/validate?code=${encodeURIComponent(code)}`);
    const info = await res.json();
    if (info?.valid) {
      sellerSubMeta.appliedReferralCode = info.affiliate_code;
      sellerSubMeta.appliedDiscount = Number(info.discount_amount || 100000);
      if (fb) { fb.style.color = '#14734c'; fb.textContent = `✓ ${info.message}`; }
      const badge = $('#sub-ref-badge');
      if (badge) { badge.className = 'status-pill active'; badge.textContent = `Aktif · -${money(sellerSubMeta.appliedDiscount)}`; }
    } else {
      sellerSubMeta.appliedReferralCode = '';
      sellerSubMeta.appliedDiscount = 0;
      if (fb) { fb.style.color = '#b42318'; fb.textContent = info?.message || 'Kode referal tidak ditemukan.'; }
    }
    renderSellerSubPlans();
  } catch (err) {
    if (fb) { fb.style.color = '#b42318'; fb.textContent = err.message || 'Gagal memeriksa kode referal.'; }
  }
});

$('#aff-copy-code-btn')?.addEventListener('click', () => {
  const code = state.affiliateProfile?.affiliate_code || '';
  if (!code) return;
  copyText(code, $('#aff-copy-feedback'), `Kode referal ${code} berhasil disalin!`);
});
$('#aff-copy-landing-btn')?.addEventListener('click', () => {
  const val = $('#aff-link-landing')?.value || '';
  if (!val) return;
  copyText(val, $('#aff-copy-feedback'), 'Link Landing Page referal berhasil disalin!');
});
$('#aff-copy-register-btn')?.addEventListener('click', () => {
  const val = $('#aff-link-register')?.value || '';
  if (!val) return;
  copyText(val, $('#aff-copy-feedback'), 'Link Daftar Langsung referal berhasil disalin!');
});
$('#aff-copy-promo-btn')?.addEventListener('click', () => {
  const val = $('#aff-promo-text')?.value || '';
  if (!val) return;
  copyText(val, $('#aff-copy-feedback'), 'Teks promosi WhatsApp berhasil disalin!');
});

$('#aff-wd-max-btn')?.addEventListener('click', () => {
  const avail = Math.floor(Number(state.affiliateData?.summary?.available_balance || 0));
  if ($('#aff-wd-amount')) $('#aff-wd-amount').value = avail > 0 ? String(avail) : '';
});

$('#affiliate-payout-form')?.addEventListener('submit', async (event) => {
  event.preventDefault();
  const statusEl = $('#aff-wd-status');
  const btn = $('#aff-wd-submit');
  if (statusEl) { statusEl.style.color = '#b42318'; statusEl.textContent = ''; }
  if (btn) btn.disabled = true;
  try {
    const res = await api('/affiliate/payouts', {
      method: 'POST',
      body: JSON.stringify({
        amount: Number($('#aff-wd-amount').value || 0),
        bankName: $('#aff-wd-bank').value,
        bankAccountNumber: $('#aff-wd-number').value,
        bankAccountName: $('#aff-wd-holder').value,
        note: $('#aff-wd-note').value
      })
    });
    if (statusEl) { statusEl.style.color = '#14734c'; statusEl.textContent = res.message || 'Pengajuan pencairan dikirim!'; }
    $('#aff-wd-amount').value = '';
    $('#aff-wd-note').value = '';
    await loadAffiliatePortal();
  } catch (error) {
    if (statusEl) { statusEl.style.color = '#b42318'; statusEl.textContent = error.message; }
  } finally {
    if (btn) btn.disabled = false;
  }
});

$('#affiliate-profile-form')?.addEventListener('submit', async (event) => {
  event.preventDefault();
  const statusEl = $('#aff-prof-status');
  if (statusEl) { statusEl.style.color = '#b42318'; statusEl.textContent = ''; }
  try {
    const res = await api('/affiliate/profile', {
      method: 'PATCH',
      body: JSON.stringify({
        fullName: $('#aff-prof-name').value,
        whatsappNumber: $('#aff-prof-wa').value,
        affiliateCode: $('#aff-prof-code').value,
        bankName: $('#aff-prof-bank').value,
        bankAccountNumber: $('#aff-prof-number').value,
        bankAccountName: $('#aff-prof-holder').value
      })
    });
    if (statusEl) { statusEl.style.color = '#14734c'; statusEl.textContent = res.message || 'Profil berhasil disimpan.'; }
    await loadAffiliatePortal();
  } catch (error) {
    if (statusEl) { statusEl.style.color = '#b42318'; statusEl.textContent = error.message; }
  }
});

$('#logout-button').addEventListener('click', async () => {
  try { await api('/auth/logout', { method: 'POST' }); } catch { /* ignore */ }
  window.google?.accounts?.id?.disableAutoSelect?.();
  clearHiddenPortalSession();
  localStorage.removeItem('admin_dashboard_token');
  state.token = null;
  state.sellerWorkspace = null;
  state.affiliateProfile = null;
  $('#dashboard-view').classList.add('hidden');
  $('#login-view').classList.remove('hidden');
  $('#login-form').reset();
});

window.addEventListener('hashchange', () => {
  if (!state.token && /^#portal(?:=|$)/i.test(location.hash || '')) {
    initAdminGoogleLogin();
  }
});

initAdminGoogleLogin();
if (state.token) openDashboard();
