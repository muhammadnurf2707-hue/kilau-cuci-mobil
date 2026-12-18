/**
 * KILAU CUCI MOBIL — APLIKASI KASIR UTAMA
 * Bahasa Indonesia | Rupiah | dd/mm/yyyy | Jam 24 Jam
 */
(function () {
  const cfg = window.APP_CONFIG || {};

  const VEHICLE_TYPES = [
    { key: 'motor', label: 'Motor', shortLabel: 'Motor' },
    { key: 'mobil_kecil', label: 'Mobil Kecil', shortLabel: 'Kecil' },
    { key: 'mobil_sedang', label: 'Mobil Sedang / SUV', shortLabel: 'SUV' },
    { key: 'mobil_besar', label: 'Mobil Besar / Minibus', shortLabel: 'Minibus' }
  ];

  const STATUS_META = {
    menunggu: { label: 'Menunggu', next: 'dicuci', nextLabel: 'Mulai Cuci' },
    dicuci: { label: 'Sedang Dicuci', next: 'selesai', nextLabel: 'Selesai' },
    selesai: { label: 'Selesai', next: 'diambil', nextLabel: 'Serahkan' },
    diambil: { label: 'Diambil', next: null, nextLabel: null }
  };

  const PAY_METHODS = [
    { key: 'tunai', label: 'Tunai' },
    { key: 'qris', label: 'QRIS' },
    { key: 'transfer', label: 'Transfer' }
  ];

  const PAGE_TITLES = {
    dashboard: 'Beranda',
    antrean: 'Antrean Cuci',
    'order-baru': 'Order Baru',
    layanan: 'Layanan & Harga',
    'belum-dibayar': 'Belum Dibayar',
    riwayat: 'Riwayat Order',
    peralatan: 'Peralatan & Stok',
    modal: 'Modal Awal'
  };

  const state = {
    session: null,
    currentPage: 'dashboard',
    loading: true,
    schemaError: '',
    realtimeStatus: 'connecting',
    lastSyncAt: null,

    layanan: [],
    orders: [],
    peralatan: [],
    modalAwal: [],
    rincianModal: [],

    // State per halaman
    mobileQueueTab: 'menunggu',
    orderForm: {
      plat_nomor: '',
      jenis_kendaraan: 'mobil_sedang',
      selectedServiceIds: [],
      nama_pelanggan: '',
      telepon: '',
      catatan: '',
      paymentChoice: 'tunai' // 'tunai' | 'qris' | 'transfer' | 'belum'
    },
    unpaidSearch: '',
    historyFilter: {
      search: '',
      startDate: '',
      endDate: '',
      status: 'all',
      payMethod: 'all',
      serviceId: 'all'
    },
    equipFilter: 'all'
  };

  let stopRealtimeFn = null;
  let refreshTimer = null;
  let clockTimer = null;

  // ===========================================================================
  // UTILITIES: FORMATTERS, ICONS, ESCAPING
  // ===========================================================================

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatRupiah(amount) {
    const n = Math.round(Number(amount) || 0);
    const sign = n < 0 ? '-' : '';
    const abs = Math.abs(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    return `${sign}Rp ${abs}`;
  }

  function formatNumberClean(num) {
    const n = Number(num) || 0;
    return Number.isInteger(n) ? String(n) : n.toFixed(1).replace('.', ',');
  }

  function getTodayISO(offsetDays = 0) {
    const now = new Date();
    now.setDate(now.getDate() + offsetDays);
    // Format YYYY-MM-DD in Asia/Jakarta or local
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: cfg.timezone || 'Asia/Jakarta',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).formatToParts(now);
    const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
    return `${map.year}-${map.month}-${map.day}`;
  }

  function toLocalDateISO(dateInput) {
    if (!dateInput) return '';
    if (/^\d{4}-\d{2}-\d{2}$/.test(String(dateInput))) return String(dateInput);
    const d = new Date(dateInput);
    if (Number.isNaN(d.getTime())) return '';
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: cfg.timezone || 'Asia/Jakarta',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).formatToParts(d);
    const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
    return `${map.year}-${map.month}-${map.day}`;
  }

  function formatDateDDMMYYYY(dateInput) {
    const iso = toLocalDateISO(dateInput);
    if (!iso) return '-';
    const [y, m, d] = iso.split('-');
    return `${d}/${m}/${y}`;
  }

  function formatTime24(dateInput) {
    if (!dateInput) return '-';
    const d = new Date(dateInput);
    if (Number.isNaN(d.getTime())) return '-';
    return new Intl.DateTimeFormat('id-ID', {
      timeZone: cfg.timezone || 'Asia/Jakarta',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    })
      .format(d)
      .replace('.', ':');
  }

  function formatDateTime(dateInput) {
    if (!dateInput) return '-';
    return `${formatDateDDMMYYYY(dateInput)} ${formatTime24(dateInput)}`;
  }

  function formatDurationSince(dateInput) {
    if (!dateInput) return '-';
    const diffMs = Math.max(0, Date.now() - new Date(dateInput).getTime());
    const mins = Math.floor(diffMs / 60000);
    if (mins < 1) return 'Baru saja';
    if (mins < 60) return `${mins} menit`;
    const hours = Math.floor(mins / 60);
    const remMins = mins % 60;
    if (hours < 24) return remMins > 0 ? `${hours} jam ${remMins} mnt` : `${hours} jam`;
    const days = Math.floor(hours / 24);
    const remHours = hours % 24;
    return remHours > 0 ? `${days} hari ${remHours} jam` : `${days} hari`;
  }

  function getVehicleMeta(typeKey) {
    return VEHICLE_TYPES.find((v) => v.key === typeKey) || VEHICLE_TYPES[1];
  }

  function getVehicleIconSvg(typeKey) {
    switch (typeKey) {
      case 'motor':
        return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <circle cx="5.5" cy="17.5" r="3"/><circle cx="18.5" cy="17.5" r="3"/>
          <path d="M8.5 17.5h5l3-7h-4l-2-3H8"/><path d="M15 7h3l1.5 3"/>
        </svg>`;
      case 'mobil_kecil':
        return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M5 11l2-4.5h10L19 11"/><rect x="3" y="11" width="18" height="6" rx="2"/>
          <circle cx="7" cy="17" r="2"/><circle cx="17" cy="17" r="2"/>
        </svg>`;
      case 'mobil_sedang':
        return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M4 11l2.5-5h10L20 11"/><rect x="2" y="11" width="20" height="6.5" rx="2"/>
          <circle cx="6.8" cy="17.5" r="2.2"/><circle cx="17.2" cy="17.5" r="2.2"/>
        </svg>`;
      case 'mobil_besar':
      default:
        return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M3 7a2 2 0 0 1 2-2h11l4 5v7a1 1 0 0 1-1 1h-1"/><path d="M3 7v11h2"/>
          <line x1="8" y1="18" x2="15" y2="18"/><line x1="3" y1="11" x2="20" y2="11"/>
          <circle cx="6.5" cy="18" r="2"/><circle cx="17.5" cy="18" r="2"/>
        </svg>`;
    }
  }

  function getServicePrice(service, vehicleType) {
    if (!service || !Array.isArray(service.harga_layanan)) return 0;
    const found = service.harga_layanan.find((h) => h.jenis_kendaraan === vehicleType);
    return found ? Number(found.harga) || 0 : 0;
  }

  function getOrderPaidDateISO(order) {
    if (order.status_bayar !== 'lunas') return '';
    return toLocalDateISO(order.waktu_dibayar || order.tanggal || order.created_at);
  }

  function getOrderServicesText(order) {
    const items = order.item_order || [];
    if (items.length === 0) return '-';
    return items.map((i) => i.nama_layanan).join(', ');
  }

  function getMethodLabel(method) {
    if (!method) return '-';
    const found = PAY_METHODS.find((m) => m.key === method);
    return found ? found.label : method.toUpperCase();
  }

  // ===========================================================================
  // UI FEEDBACK: TOAST, MODAL, THEME
  // ===========================================================================

  function showToast(message, type = 'success') {
    const container = document.getElementById('toast-container');
    if (!container) return;
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.textContent = message;
    container.appendChild(el);
    setTimeout(() => {
      el.remove();
    }, 3400);
  }

  function openModal({ title, bodyHtml, footerHtml = '' }) {
    const backdrop = document.getElementById('modal-backdrop');
    document.getElementById('modal-title').textContent = title;
    document.getElementById('modal-body').innerHTML = bodyHtml;
    document.getElementById('modal-footer').innerHTML = footerHtml;
    backdrop.classList.remove('hidden');
  }

  function closeModal() {
    document.getElementById('modal-backdrop').classList.add('hidden');
  }

  function confirmAction({ title, message, confirmText = 'Ya, Hapus', danger = true, onConfirm }) {
    openModal({
      title,
      bodyHtml: `<p style="margin:0;color:var(--text-sec)">${escapeHtml(message)}</p>`,
      footerHtml: `
        <button type="button" class="btn btn-outline" id="confirm-cancel-btn">Batal</button>
        <button type="button" class="btn ${danger ? 'btn-danger' : 'btn-primary'}" id="confirm-ok-btn">${escapeHtml(confirmText)}</button>
      `
    });
    document.getElementById('confirm-cancel-btn').onclick = closeModal;
    document.getElementById('confirm-ok-btn').onclick = async () => {
      const btn = document.getElementById('confirm-ok-btn');
      btn.disabled = true;
      try {
        await onConfirm();
        closeModal();
      } catch (err) {
        showToast(window.DB.formatError(err), 'error');
        btn.disabled = false;
      }
    };
  }

  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('kilau_theme', theme);
    const label = theme === 'dark' ? 'Mode Terang' : 'Mode Gelap';
    document.querySelectorAll('.theme-label').forEach((el) => {
      el.textContent = label;
    });
    if (state.currentPage === 'dashboard' && !state.loading) {
      renderDashboardChart();
    }
  }

  function toggleTheme() {
    const current = document.documentElement.getAttribute('data-theme') || 'light';
    applyTheme(current === 'dark' ? 'light' : 'dark');
  }

  function applyBrandConfig() {
    document.querySelectorAll('[data-brand-name]').forEach((el) => {
      el.textContent = cfg.businessName || 'Kilau Cuci Mobil';
    });
    document.querySelectorAll('[data-brand-tagline]').forEach((el) => {
      el.textContent = cfg.businessTagline || 'Sistem Kasir';
    });
    document.querySelectorAll('[data-brand-logo]').forEach((el) => {
      el.innerHTML = cfg.logoSvg || '';
    });
    document.title = `${cfg.businessName || 'Kilau Cuci Mobil'} — Sistem Kasir`;
  }

  // ===========================================================================
  // DATA LOADING & REALTIME SYNC
  // ===========================================================================

  function updateSyncBadge() {
    const desk = document.getElementById('sync-status-desktop');
    const mob = document.getElementById('mobile-sync-text');
    const timeStr = state.lastSyncAt ? formatTime24(state.lastSyncAt) : '-';

    let text = `Sinkronisasi (${timeStr})`;
    let offline = false;

    if (state.realtimeStatus === 'SUBSCRIBED') {
      text = `Live aktif • ${timeStr}`;
    } else if (state.realtimeStatus === 'CHANNEL_ERROR' || state.realtimeStatus === 'TIMED_OUT') {
      text = `Auto-refresh 15d • ${timeStr}`;
      offline = true;
    }

    if (desk) {
      desk.classList.toggle('offline', offline);
      const t = desk.querySelector('.sync-text');
      if (t) t.textContent = text;
    }
    if (mob) mob.textContent = text;
  }

  function updateNavBadges() {
    const activeQueueCount = state.orders.filter(
      (o) => o.status_pengerjaan === 'menunggu' || o.status_pengerjaan === 'dicuci'
    ).length;
    const unpaidCount = state.orders.filter((o) => o.status_bayar === 'belum').length;
    const equipWarnCount = state.peralatan.filter(
      (p) => Number(p.jumlah) <= Number(p.batas_stok_minimum) || p.kondisi !== 'baik'
    ).length;

    const setBadge = (id, count) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.textContent = String(count);
      el.classList.toggle('hidden', count <= 0);
    };

    setBadge('badge-antrean', activeQueueCount);
    setBadge('badge-unpaid', unpaidCount);
    setBadge('badge-peralatan', equipWarnCount);
    setBadge('sheet-badge-unpaid', unpaidCount);
    setBadge('sheet-badge-peralatan', equipWarnCount);

    const mobAntreanDot = document.getElementById('mobile-dot-antrean');
    if (mobAntreanDot) mobAntreanDot.classList.toggle('hidden', activeQueueCount <= 0);

    const mobMoreDot = document.getElementById('mobile-dot-more');
    if (mobMoreDot) mobMoreDot.classList.toggle('hidden', unpaidCount + equipWarnCount <= 0);
  }

  async function refreshData({ silent = false } = {}) {
    if (!state.session) return;
    if (!silent) {
      state.loading = true;
      renderCurrentPage();
    }
    try {
      const data = await window.DB.loadAllData();
      state.layanan = data.layanan;
      state.orders = data.orders;
      state.peralatan = data.peralatan;
      state.modalAwal = data.modalAwal;
      state.rincianModal = data.rincianModal;
      state.schemaError = '';
      state.lastSyncAt = new Date();
    } catch (err) {
      console.error('Gagal memuat data:', err);
      state.schemaError = window.DB.formatError(err);
      if (!silent) showToast(state.schemaError, 'error');
    } finally {
      state.loading = false;
      updateNavBadges();
      updateSyncBadge();
      renderSchemaBanner();
      renderCurrentPage();
    }
  }

  function renderSchemaBanner() {
    const banner = document.getElementById('schema-warning-banner');
    if (!banner) return;
    if (!state.schemaError) {
      banner.classList.add('hidden');
      banner.innerHTML = '';
      return;
    }
    banner.classList.remove('hidden');
    banner.innerHTML = `
      <span>⚠️ ${escapeHtml(state.schemaError)}</span>
      <button type="button" class="btn btn-sm btn-outline" id="retry-load-btn">Coba Lagi</button>
    `;
    document.getElementById('retry-load-btn').onclick = () => refreshData();
  }

  function startSync() {
    stopSync();
    try {
      stopRealtimeFn = window.DB.subscribeRealtime(
        () => refreshData({ silent: true }),
        (status) => {
          state.realtimeStatus = status;
          updateSyncBadge();
        }
      );
    } catch (e) {
      state.realtimeStatus = 'CHANNEL_ERROR';
      updateSyncBadge();
    }
    const interval = Number(cfg.refreshIntervalMs) || 15000;
    refreshTimer = setInterval(() => {
      if (state.session && !document.hidden) {
        refreshData({ silent: true });
      }
    }, interval);
  }

  function stopSync() {
    if (stopRealtimeFn) {
      stopRealtimeFn();
      stopRealtimeFn = null;
    }
    if (refreshTimer) {
      clearInterval(refreshTimer);
      refreshTimer = null;
    }
  }

  // ===========================================================================
  // NAVIGATION & ROUTING
  // ===========================================================================

  function navigateTo(pageKey) {
    if (!PAGE_TITLES[pageKey]) return;
    state.currentPage = pageKey;

    document.querySelectorAll('[data-nav]').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-nav') === pageKey);
    });

    const mobTitle = document.getElementById('mobile-page-title');
    if (mobTitle) mobTitle.textContent = PAGE_TITLES[pageKey];

    // Tutup sheet menu lainnya jika terbuka
    document.getElementById('more-sheet-backdrop').classList.add('hidden');

    renderCurrentPage();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function renderCurrentPage() {
    const container = document.getElementById('page-container');
    if (!container) return;

    if (state.loading) {
      container.innerHTML = renderSkeleton();
      return;
    }

    switch (state.currentPage) {
      case 'dashboard':
        renderDashboard(container);
        break;
      case 'antrean':
        renderAntrean(container);
        break;
      case 'order-baru':
        renderOrderBaru(container);
        break;
      case 'layanan':
        renderLayanan(container);
        break;
      case 'belum-dibayar':
        renderBelumDibayar(container);
        break;
      case 'riwayat':
        renderRiwayat(container);
        break;
      case 'peralatan':
        renderPeralatan(container);
        break;
      case 'modal':
        renderModalAwal(container);
        break;
    }
  }

  function renderSkeleton() {
    return `
      <div class="skeleton-grid">
        <div class="skeleton-box"></div>
        <div class="skeleton-box"></div>
        <div class="skeleton-box"></div>
        <div class="skeleton-box"></div>
      </div>
      <div class="skeleton-box" style="height:260px;"></div>
    `;
  }

  // ===========================================================================
  // 1. DASHBOARD (BERANDA)
  // ===========================================================================

  function formatDeltaText(todayVal, yesterdayVal, isCurrency = false) {
    const diff = todayVal - yesterdayVal;
    if (diff === 0) {
      return `<span class="kpi-delta flat">• Sama seperti kemarin</span>`;
    }
    const cls = diff > 0 ? 'up' : 'down';
    const arrow = diff > 0 ? '▲' : '▼';
    const valStr = isCurrency ? formatRupiah(Math.abs(diff)) : `${Math.abs(diff)}`;
    const pct =
      yesterdayVal > 0 ? ` (${Math.round((Math.abs(diff) / yesterdayVal) * 100)}%)` : '';
    return `<span class="kpi-delta ${cls}">${arrow} ${diff > 0 ? '+' : '-'}${valStr}${pct} vs kemarin</span>`;
  }

  function renderDashboard(container) {
    const todayISO = getTodayISO(0);
    const yesterdayISO = getTodayISO(-1);

    const ordersToday = state.orders.filter((o) => o.tanggal === todayISO);
    const ordersYesterday = state.orders.filter((o) => o.tanggal === yesterdayISO);

    const queueActive = state.orders.filter(
      (o) => o.status_pengerjaan === 'menunggu' || o.status_pengerjaan === 'dicuci'
    );
    const waitingCount = queueActive.filter((o) => o.status_pengerjaan === 'menunggu').length;
    const washingCount = queueActive.filter((o) => o.status_pengerjaan === 'dicuci').length;
    const yesterdayUnfinished = ordersYesterday.filter((o) => o.status_pengerjaan !== 'diambil').length;

    const revToday = state.orders
      .filter((o) => o.status_bayar === 'lunas' && getOrderPaidDateISO(o) === todayISO)
      .reduce((sum, o) => sum + Number(o.total || 0), 0);

    const revYesterday = state.orders
      .filter((o) => o.status_bayar === 'lunas' && getOrderPaidDateISO(o) === yesterdayISO)
      .reduce((sum, o) => sum + Number(o.total || 0), 0);

    const unpaidAll = state.orders.filter((o) => o.status_bayar === 'belum');
    const unpaidNominal = unpaidAll.reduce((sum, o) => sum + Number(o.total || 0), 0);
    const unpaidYesterdayCount = ordersYesterday.filter((o) => o.status_bayar === 'belum').length;
    const unpaidTodayCount = ordersToday.filter((o) => o.status_bayar === 'belum').length;

    // Layanan terlaris hari ini
    const serviceCounter = {};
    ordersToday.forEach((ord) => {
      (ord.item_order || []).forEach((it) => {
        const key = it.nama_layanan || 'Layanan';
        serviceCounter[key] = (serviceCounter[key] || 0) + 1;
      });
    });
    const topServices = Object.entries(serviceCounter)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5);
    const maxServiceCount = topServices.length ? topServices[0][1] : 1;

    // 5 order terbaru
    const recentOrders = state.orders.slice(0, 5);

    container.innerHTML = `
      <section class="dashboard-hero">
        <div class="dashboard-hero-content">
          <h2 class="page-title">Ringkasan Kasir Hari Ini</h2>
          <p class="page-subtitle">
            ${formatDateDDMMYYYY(todayISO)} • Jam <span id="live-clock-24" class="num">${formatTime24(new Date())}</span> WIB
          </p>
        </div>
        <div style="position:relative;z-index:1;display:flex;gap:10px;flex-wrap:wrap;">
          <button type="button" class="btn btn-primary" data-dash-nav="order-baru">+ Order Baru</button>
          <button type="button" class="btn btn-outline" data-dash-nav="antrean">Buka Antrean</button>
        </div>
        <svg class="dashboard-hero-art" viewBox="0 0 240 140" fill="none" aria-hidden="true">
          <circle cx="170" cy="45" r="34" fill="#14B8C4" fill-opacity="0.16" stroke="#14B8C4" stroke-opacity="0.35"/>
          <circle cx="205" cy="92" r="24" fill="#1E6FE8" fill-opacity="0.14" stroke="#1E6FE8" stroke-opacity="0.3"/>
          <circle cx="130" cy="95" r="14" fill="#FFFFFF" fill-opacity="0.6" stroke="#14B8C4" stroke-opacity="0.4"/>
          <circle cx="188" cy="24" r="8" fill="#FFFFFF" fill-opacity="0.7"/>
        </svg>
      </section>

      <section class="kpi-grid">
        <article class="kpi-card">
          <div class="kpi-top">
            <span class="kpi-label">Kendaraan Hari Ini</span>
            <span class="kpi-icon">🚗</span>
          </div>
          <div class="kpi-value">${ordersToday.length}</div>
          <div class="kpi-sub">Kemarin: ${ordersYesterday.length} kendaraan</div>
          ${formatDeltaText(ordersToday.length, ordersYesterday.length, false)}
        </article>

        <article class="kpi-card">
          <div class="kpi-top">
            <span class="kpi-label">Dalam Antrean</span>
            <span class="kpi-icon accent">🫧</span>
          </div>
          <div class="kpi-value">${queueActive.length}</div>
          <div class="kpi-sub">${waitingCount} menunggu • ${washingCount} dicuci</div>
          <span class="kpi-delta flat">• Sisa kemarin belum diambil: ${yesterdayUnfinished}</span>
        </article>

        <article class="kpi-card">
          <div class="kpi-top">
            <span class="kpi-label">Pendapatan Hari Ini</span>
            <span class="kpi-icon success">💵</span>
          </div>
          <div class="kpi-value compact">${formatRupiah(revToday)}</div>
          <div class="kpi-sub">Kemarin: ${formatRupiah(revYesterday)}</div>
          ${formatDeltaText(revToday, revYesterday, true)}
        </article>

        <article class="kpi-card clickable" id="kpi-unpaid-card" role="button" tabindex="0" title="Ketuk untuk buka daftar Belum Dibayar">
          <div class="kpi-top">
            <span class="kpi-label">Belum Dibayar</span>
            <span class="kpi-icon danger">⚠️</span>
          </div>
          <div class="kpi-value compact text-danger">${formatRupiah(unpaidNominal)}</div>
          <div class="kpi-sub">${unpaidAll.length} order menunggu pelunasan →</div>
          ${formatDeltaText(unpaidTodayCount, unpaidYesterdayCount, false)}
        </article>
      </section>

      <section class="dash-grid">
        <div class="card">
          <div class="card-title-row">
            <h3 class="card-title">Pendapatan 7 Hari Terakhir (Lunas)</h3>
            <span class="pill pill-neutral" id="rev-7d-compare"></span>
          </div>
          <div class="chart-box">
            <canvas id="revenue-7d-chart"></canvas>
          </div>
        </div>

        <div class="card">
          <div class="card-title-row">
            <h3 class="card-title">Layanan Terlaris Hari Ini</h3>
            <span class="text-sec" style="font-size:12px;">${ordersToday.length} order</span>
          </div>
          ${
            topServices.length === 0
              ? `<div class="empty-state" style="padding:26px 10px;">
                   <div class="empty-state-icon">🫧</div>
                   <h4>Belum ada transaksi hari ini</h4>
                   <p>Order baru yang masuk akan langsung muncul di sini.</p>
                 </div>`
              : `<div class="top-services-list">
                   ${topServices
                     .map(
                       ([name, count]) => `
                       <div class="top-service-row">
                         <div class="top-service-meta">
                           <span>${escapeHtml(name)}</span>
                           <span class="num">${count}x</span>
                         </div>
                         <div class="progress-track">
                           <div class="progress-fill" style="width:${Math.round((count / maxServiceCount) * 100)}%"></div>
                         </div>
                       </div>
                     `
                     )
                     .join('')}
                 </div>`
          }
        </div>
      </section>

      <section class="card">
        <div class="card-title-row">
          <h3 class="card-title">5 Order Terbaru</h3>
          <button type="button" class="btn btn-ghost btn-sm" id="dash-see-history">Lihat Semua →</button>
        </div>
        ${
          recentOrders.length === 0
            ? `<div class="empty-state">
                 <div class="empty-state-icon">🧽</div>
                 <h4>Belum ada order</h4>
                 <p>Klik tombol Order Baru untuk mencatat kendaraan pertama.</p>
               </div>`
            : `<div class="table-wrap" style="border:none;">
                 <table class="data-table">
                   <thead>
                     <tr>
                       <th>Antrean</th>
                       <th>Plat & Kendaraan</th>
                       <th>Layanan</th>
                       <th>Status</th>
                       <th>Bayar</th>
                       <th>Total</th>
                     </tr>
                   </thead>
                   <tbody>
                     ${recentOrders
                       .map((ord) => {
                         const vMeta = getVehicleMeta(ord.jenis_kendaraan);
                         const st = STATUS_META[ord.status_pengerjaan] || STATUS_META.menunggu;
                         return `
                           <tr class="clickable-row" data-open-order="${ord.id}">
                             <td><span class="queue-circle sm ${ord.status_pengerjaan} num">#${ord.nomor_antrean}</span></td>
                             <td>
                               <div style="display:flex;flex-direction:column;gap:4px;align-items:flex-start;">
                                 <span class="plate-box">${escapeHtml(ord.plat_nomor)}</span>
                                 <span class="vehicle-chip">${getVehicleIconSvg(ord.jenis_kendaraan)} ${vMeta.shortLabel}</span>
                               </div>
                             </td>
                             <td>
                               <div>${escapeHtml(getOrderServicesText(ord))}</div>
                               <div class="text-muted" style="font-size:12px;">${formatDateDDMMYYYY(ord.tanggal)} ${formatTime24(ord.created_at)}</div>
                             </td>
                             <td><span class="pill pill-${ord.status_pengerjaan}">${st.label}</span></td>
                             <td>
                               <span class="pill pill-${ord.status_bayar}">
                                 ${ord.status_bayar === 'lunas' ? `Lunas • ${getMethodLabel(ord.metode_bayar)}` : 'Belum Dibayar'}
                               </span>
                             </td>
                             <td class="num" style="font-weight:700;">${formatRupiah(ord.total)}</td>
                           </tr>
                         `;
                       })
                       .join('')}
                   </tbody>
                 </table>
               </div>`
        }
      </section>
    `;

    document.querySelectorAll('[data-dash-nav]').forEach((btn) => {
      btn.onclick = () => navigateTo(btn.getAttribute('data-dash-nav'));
    });

    const unpaidCard = document.getElementById('kpi-unpaid-card');
    if (unpaidCard) {
      unpaidCard.onclick = () => navigateTo('belum-dibayar');
      unpaidCard.onkeydown = (e) => {
        if (e.key === 'Enter' || e.key === ' ') navigateTo('belum-dibayar');
      };
    }

    const seeHist = document.getElementById('dash-see-history');
    if (seeHist) seeHist.onclick = () => navigateTo('riwayat');

    container.querySelectorAll('[data-open-order]').forEach((row) => {
      row.onclick = () => {
        const ord = state.orders.find((o) => o.id === row.getAttribute('data-open-order'));
        if (ord) openOrderDetailModal(ord);
      };
    });

    renderDashboardChart();
  }

  function renderDashboardChart() {
    const canvas = document.getElementById('revenue-7d-chart');
    if (!canvas) return;

    const labels = [];
    const values = [];
    let thisWeekTotal = 0;
    let prevWeekTotal = 0;

    for (let i = 6; i >= 0; i--) {
      const iso = getTodayISO(-i);
      const [, m, d] = iso.split('-');
      labels.push(i === 0 ? `Hari Ini` : `${d}/${m}`);
      const dayRev = state.orders
        .filter((o) => o.status_bayar === 'lunas' && getOrderPaidDateISO(o) === iso)
        .reduce((sum, o) => sum + Number(o.total || 0), 0);
      values.push(dayRev);
      thisWeekTotal += dayRev;
    }

    for (let i = 13; i >= 7; i--) {
      const iso = getTodayISO(-i);
      prevWeekTotal += state.orders
        .filter((o) => o.status_bayar === 'lunas' && getOrderPaidDateISO(o) === iso)
        .reduce((sum, o) => sum + Number(o.total || 0), 0);
    }

    const badge = document.getElementById('rev-7d-compare');
    if (badge) {
      const diff = thisWeekTotal - prevWeekTotal;
      badge.textContent =
        prevWeekTotal === 0
          ? `Total 7h: ${formatRupiah(thisWeekTotal)}`
          : `7h: ${formatRupiah(thisWeekTotal)} (${diff >= 0 ? '+' : ''}${formatRupiah(diff)} vs 7h lalu)`;
    }

    window.Charts.renderRevenueChart(canvas, labels, values);
  }

  // ===========================================================================
  // 2. ANTREAN (BOARD 4 KOLOM / TAB MOBILE)
  // ===========================================================================

  function renderAntrean(container) {
    const todayISO = getTodayISO(0);
    const queueOrders = state.orders
      .filter((o) => o.tanggal === todayISO || o.status_pengerjaan !== 'diambil')
      .sort((a, b) => a.nomor_antrean - b.nomor_antrean);

    const cols = ['menunggu', 'dicuci', 'selesai', 'diambil'];

    container.innerHTML = `
      <div class="page-header">
        <div>
          <h2 class="page-title">Papan Antrean</h2>
          <p class="page-subtitle">Ketuk tombol di kartu untuk memindahkan status pengerjaan</p>
        </div>
        <button type="button" class="btn btn-primary" id="antrean-new-btn">+ Order Baru</button>
      </div>

      <div class="queue-tabs-mobile" id="queue-tabs-mobile">
        ${cols
          .map((stKey) => {
            const count = queueOrders.filter((o) => o.status_pengerjaan === stKey).length;
            const active = state.mobileQueueTab === stKey ? 'active' : '';
            return `
              <button type="button" class="queue-tab-btn ${active}" data-qtab="${stKey}">
                <span class="col-dot ${stKey}"></span>
                <span>${STATUS_META[stKey].label}</span>
                <span class="num">(${count})</span>
              </button>
            `;
          })
          .join('')}
      </div>

      <div class="queue-board" id="queue-board">
        ${cols
          .map((stKey) => {
            const items = queueOrders.filter((o) => o.status_pengerjaan === stKey);
            const mobActive = state.mobileQueueTab === stKey ? 'mobile-active' : '';
            return `
              <section class="queue-col ${mobActive}" data-qcol="${stKey}">
                <div class="queue-col-header">
                  <div class="queue-col-title">
                    <span class="col-dot ${stKey}"></span>
                    <span>${STATUS_META[stKey].label}</span>
                  </div>
                  <span class="pill pill-neutral num">${items.length}</span>
                </div>
                <div class="queue-cards">
                  ${
                    items.length === 0
                      ? `<div class="empty-state" style="padding:26px 8px;">
                           <div class="empty-state-icon">${stKey === 'menunggu' ? '☕' : '🫧'}</div>
                           <h4>Belum ada antrean</h4>
                           <p>${stKey === 'menunggu' ? 'Belum ada antrean, santai dulu.' : 'Belum ada kendaraan di tahap ini.'}</p>
                         </div>`
                      : items.map((ord) => renderQueueCard(ord)).join('')
                  }
                </div>
              </section>
            `;
          })
          .join('')}
      </div>
    `;

    document.getElementById('antrean-new-btn').onclick = () => navigateTo('order-baru');

    container.querySelectorAll('[data-qtab]').forEach((tab) => {
      tab.onclick = () => {
        state.mobileQueueTab = tab.getAttribute('data-qtab');
        renderAntrean(container);
      };
    });

    // Swipe antar tab di HP
    const board = document.getElementById('queue-board');
    if (board) {
      let touchStartX = 0;
      board.addEventListener(
        'touchstart',
        (e) => {
          touchStartX = e.changedTouches[0].screenX;
        },
        { passive: true }
      );
      board.addEventListener(
        'touchend',
        (e) => {
          const dx = e.changedTouches[0].screenX - touchStartX;
          if (Math.abs(dx) < 55 || window.innerWidth >= 900) return;
          const idx = cols.indexOf(state.mobileQueueTab);
          if (dx < 0 && idx < cols.length - 1) {
            state.mobileQueueTab = cols[idx + 1];
            renderAntrean(container);
          } else if (dx > 0 && idx > 0) {
            state.mobileQueueTab = cols[idx - 1];
            renderAntrean(container);
          }
        },
        { passive: true }
      );
    }

    container.querySelectorAll('[data-move-order]').forEach((btn) => {
      btn.onclick = async () => {
        const orderId = btn.getAttribute('data-move-order');
        const nextStatus = btn.getAttribute('data-next-status');
        btn.disabled = true;
        try {
          await window.DB.updateOrderStatus(orderId, nextStatus);
          showToast(`Status diubah ke ${STATUS_META[nextStatus].label}`, 'success');
          await refreshData({ silent: true });
        } catch (err) {
          showToast(window.DB.formatError(err), 'error');
          btn.disabled = false;
        }
      };
    });

    container.querySelectorAll('[data-pay-order]').forEach((btn) => {
      btn.onclick = () => {
        const ord = state.orders.find((o) => o.id === btn.getAttribute('data-pay-order'));
        if (ord) openMarkPaidModal(ord);
      };
    });

    container.querySelectorAll('[data-detail-order]').forEach((btn) => {
      btn.onclick = () => {
        const ord = state.orders.find((o) => o.id === btn.getAttribute('data-detail-order'));
        if (ord) openOrderDetailModal(ord);
      };
    });
  }

  function renderQueueCard(ord) {
    const vMeta = getVehicleMeta(ord.jenis_kendaraan);
    const st = STATUS_META[ord.status_pengerjaan] || STATUS_META.menunggu;
    const isUnpaid = ord.status_bayar === 'belum';

    return `
      <article class="queue-card ${isUnpaid ? 'is-unpaid' : ''}">
        <div class="queue-card-top">
          <div class="queue-circle ${ord.status_pengerjaan} num">${ord.nomor_antrean}</div>
          <div class="queue-card-info">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;">
              <span class="plate-box">${escapeHtml(ord.plat_nomor)}</span>
              <span class="pill pill-${ord.status_bayar}">
                ${isUnpaid ? 'Belum Dibayar' : `Lunas • ${getMethodLabel(ord.metode_bayar)}`}
              </span>
            </div>
            <div class="vehicle-chip" style="margin-top:6px;">
              ${getVehicleIconSvg(ord.jenis_kendaraan)}
              <span>${vMeta.shortLabel}</span>
              ${ord.nama_pelanggan ? `<span>• ${escapeHtml(ord.nama_pelanggan)}</span>` : ''}
            </div>
          </div>
        </div>

        <div class="queue-services-text">${escapeHtml(getOrderServicesText(ord))}</div>
        ${ord.catatan ? `<div class="text-sec" style="font-size:12px;">📝 ${escapeHtml(ord.catatan)}</div>` : ''}

        <div class="queue-meta-row">
          <span>⏱️ ${formatDurationSince(ord.created_at)}</span>
          <strong class="num">${formatRupiah(ord.total)}</strong>
        </div>

        <div class="queue-actions">
          ${
            st.next
              ? `<button type="button" class="btn btn-primary btn-sm" data-move-order="${ord.id}" data-next-status="${st.next}">${st.nextLabel}</button>`
              : ''
          }
          ${
            isUnpaid
              ? `<button type="button" class="btn btn-danger-outline btn-sm" data-pay-order="${ord.id}">Lunasi</button>`
              : ''
          }
          <button type="button" class="btn btn-outline btn-sm" style="flex:0 0 auto;" data-detail-order="${ord.id}" title="Detail & Struk">Struk</button>
        </div>
      </article>
    `;
  }

  // ===========================================================================
  // 3. ORDER BARU (FORM CEPAT 3 LANGKAH + STICKY BOTTOM BAR)
  // ===========================================================================

  function renderOrderBaru(container) {
    const f = state.orderForm;
    const activeServices = state.layanan.filter((l) => l.aktif);

    // Hitung total berdasarkan jenis kendaraan aktif saat ini
    const selectedServices = activeServices.filter((s) => f.selectedServiceIds.includes(s.id));
    const totalPrice = selectedServices.reduce(
      (sum, s) => sum + getServicePrice(s, f.jenis_kendaraan),
      0
    );

    container.innerHTML = `
      <div class="page-header">
        <div>
          <h2 class="page-title">Order Baru</h2>
          <p class="page-subtitle">Isi plat, pilih kendaraan & layanan, lalu simpan</p>
        </div>
        <button type="button" class="btn btn-outline btn-sm" id="reset-order-form-btn">Reset Form</button>
      </div>

      <div class="order-flow">
        <!-- LANGKAH A: PLAT & KENDARAAN -->
        <section class="step-card">
          <div class="step-head">
            <span class="step-num">1</span>
            <h3 class="step-title">Plat Nomor & Jenis Kendaraan</h3>
          </div>

          <div class="plate-input-row">
            <input
              type="text"
              id="order-plat-input"
              class="input-control input-plate"
              placeholder="Contoh: B 1234 KCM"
              value="${escapeHtml(f.plat_nomor)}"
              maxlength="16"
              autocomplete="off"
            />
            <div class="plate-box lg" id="order-plate-preview">
              ${escapeHtml(f.plat_nomor.trim().toUpperCase() || 'B ---- ---')}
            </div>
          </div>

          <div class="vehicle-grid">
            ${VEHICLE_TYPES.map((vt) => {
              const active = f.jenis_kendaraan === vt.key ? 'active' : '';
              return `
                <button type="button" class="vehicle-btn ${active}" data-vehicle="${vt.key}">
                  ${getVehicleIconSvg(vt.key)}
                  <span>${vt.label}</span>
                </button>
              `;
            }).join('')}
          </div>
        </section>

        <!-- LANGKAH B: PILIH LAYANAN -->
        <section class="step-card">
          <div class="step-head">
            <span class="step-num">2</span>
            <h3 class="step-title">Pilih Layanan (Boleh Lebih Dari Satu)</h3>
          </div>

          ${
            activeServices.length === 0
              ? `<div class="empty-state">
                   <h4>Belum ada layanan aktif</h4>
                   <p>Tambahkan atau aktifkan layanan di menu Layanan.</p>
                 </div>`
              : `<div class="service-select-grid">
                   ${activeServices
                     .map((srv) => {
                       const isSelected = f.selectedServiceIds.includes(srv.id);
                       const price = getServicePrice(srv, f.jenis_kendaraan);
                       return `
                         <button type="button" class="service-tap-card ${isSelected ? 'selected' : ''}" data-service-id="${srv.id}">
                           <div class="service-tap-top">
                             <span class="service-tap-name">${escapeHtml(srv.nama)}</span>
                             <span class="service-tap-check">${isSelected ? '✓' : ''}</span>
                           </div>
                           <div class="service-tap-bottom">
                             <span class="service-tap-price num">${formatRupiah(price)}</span>
                             <span class="service-tap-dur">${srv.durasi_menit} mnt</span>
                           </div>
                         </button>
                       `;
                     })
                     .join('')}
                 </div>`
          }
        </section>

        <!-- LANGKAH C: PELANGGAN & PEMBAYARAN -->
        <section class="step-card">
          <div class="step-head">
            <span class="step-num">3</span>
            <h3 class="step-title">Pelanggan (Opsional) & Pembayaran</h3>
          </div>

          <div class="form-row">
            <div class="form-group">
              <label for="order-nama-input">Nama Pelanggan (Opsional)</label>
              <input type="text" id="order-nama-input" class="input-control" placeholder="Contoh: Pak Budi" value="${escapeHtml(f.nama_pelanggan)}" />
            </div>
            <div class="form-group">
              <label for="order-telp-input">No. HP / WhatsApp (Opsional)</label>
              <input type="tel" id="order-telp-input" class="input-control" placeholder="0812..." value="${escapeHtml(f.telepon)}" />
            </div>
          </div>

          <div class="form-group">
            <label for="order-catatan-input">Catatan Tambahan (Opsional)</label>
            <input type="text" id="order-catatan-input" class="input-control" placeholder="Misal: fokus velg, jangan semprot ruang mesin" value="${escapeHtml(f.catatan)}" />
          </div>

          <div class="form-group" style="margin-bottom:0;">
            <label>Status & Metode Pembayaran</label>
            <div class="pay-method-grid">
              ${PAY_METHODS.map((pm) => {
                const active = f.paymentChoice === pm.key ? 'active' : '';
                return `<button type="button" class="pay-btn ${active}" data-pay-choice="${pm.key}">${pm.label}</button>`;
              }).join('')}
              <button type="button" class="pay-btn later ${f.paymentChoice === 'belum' ? 'active' : ''}" data-pay-choice="belum">
                Bayar Nanti
              </button>
            </div>
          </div>
        </section>
      </div>

      <!-- BILAH TETAP DI BAWAH LAYAR -->
      <div class="sticky-order-bar">
        <div>
          <div class="sticky-total-label">Total (${selectedServices.length} layanan • ${f.paymentChoice === 'belum' ? 'Bayar Nanti' : 'Lunas ' + getMethodLabel(f.paymentChoice)})</div>
          <div class="sticky-total-val num">${formatRupiah(totalPrice)}</div>
        </div>
        <button type="button" class="btn btn-primary btn-lg" id="submit-order-btn">
          Simpan Order
        </button>
      </div>
    `;

    const platInput = document.getElementById('order-plat-input');
    const platePreview = document.getElementById('order-plate-preview');
    platInput.oninput = (e) => {
      f.plat_nomor = e.target.value.toUpperCase();
      e.target.value = f.plat_nomor;
      platePreview.textContent = f.plat_nomor.trim() || 'B ---- ---';
    };

    document.getElementById('order-nama-input').oninput = (e) => {
      f.nama_pelanggan = e.target.value;
    };
    document.getElementById('order-telp-input').oninput = (e) => {
      f.telepon = e.target.value;
    };
    document.getElementById('order-catatan-input').oninput = (e) => {
      f.catatan = e.target.value;
    };

    container.querySelectorAll('[data-vehicle]').forEach((btn) => {
      btn.onclick = () => {
        f.jenis_kendaraan = btn.getAttribute('data-vehicle');
        renderOrderBaru(container);
      };
    });

    container.querySelectorAll('[data-service-id]').forEach((btn) => {
      btn.onclick = () => {
        const sid = btn.getAttribute('data-service-id');
        if (f.selectedServiceIds.includes(sid)) {
          f.selectedServiceIds = f.selectedServiceIds.filter((x) => x !== sid);
        } else {
          f.selectedServiceIds = [...f.selectedServiceIds, sid];
        }
        renderOrderBaru(container);
      };
    });

    container.querySelectorAll('[data-pay-choice]').forEach((btn) => {
      btn.onclick = () => {
        f.paymentChoice = btn.getAttribute('data-pay-choice');
        renderOrderBaru(container);
      };
    });

    document.getElementById('reset-order-form-btn').onclick = () => {
      resetOrderForm();
      renderOrderBaru(container);
    };

    document.getElementById('submit-order-btn').onclick = submitNewOrder;
  }

  function resetOrderForm() {
    state.orderForm = {
      plat_nomor: '',
      jenis_kendaraan: 'mobil_sedang',
      selectedServiceIds: [],
      nama_pelanggan: '',
      telepon: '',
      catatan: '',
      paymentChoice: 'tunai'
    };
  }

  async function submitNewOrder() {
    const f = state.orderForm;
    const platClean = f.plat_nomor.trim().toUpperCase();
    if (!platClean) {
      showToast('Plat nomor kendaraan wajib diisi.', 'error');
      document.getElementById('order-plat-input')?.focus();
      return;
    }

    const activeServices = state.layanan.filter((l) => l.aktif);
    const chosenServices = activeServices.filter((s) => f.selectedServiceIds.includes(s.id));
    if (chosenServices.length === 0) {
      showToast('Pilih minimal satu layanan cuci.', 'error');
      return;
    }

    const btn = document.getElementById('submit-order-btn');
    btn.disabled = true;
    btn.textContent = 'Menyimpan...';

    const isPaid = f.paymentChoice !== 'belum';
    const orderPayload = {
      tanggal: getTodayISO(0),
      plat_nomor: platClean,
      jenis_kendaraan: f.jenis_kendaraan,
      nama_pelanggan: f.nama_pelanggan.trim() || null,
      telepon: f.telepon.trim() || null,
      status_pengerjaan: 'menunggu',
      status_bayar: isPaid ? 'lunas' : 'belum',
      metode_bayar: isPaid ? f.paymentChoice : null,
      waktu_dibayar: isPaid ? new Date().toISOString() : null,
      catatan: f.catatan.trim() || ''
    };

    const items = chosenServices.map((s) => ({
      layanan_id: s.id,
      nama_layanan: s.nama,
      harga: getServicePrice(s, f.jenis_kendaraan)
    }));

    try {
      const createdOrder = await window.DB.createOrder(orderPayload, items);
      resetOrderForm();
      showToast(`Order #${createdOrder.nomor_antrean} berhasil disimpan!`, 'success');
      await refreshData({ silent: true });
      openOrderSuccessModal(createdOrder);
    } catch (err) {
      showToast(window.DB.formatError(err), 'error');
      btn.disabled = false;
      btn.textContent = 'Simpan Order';
    }
  }

  function openOrderSuccessModal(order) {
    const vMeta = getVehicleMeta(order.jenis_kendaraan);
    openModal({
      title: 'Order Berhasil Dicatat!',
      bodyHtml: `
        <div style="text-align:center;padding:8px 0;">
          <div class="text-sec" style="font-size:13px;font-weight:700;margin-bottom:8px;">NOMOR ANTREAN</div>
          <div class="queue-circle xl ${order.status_pengerjaan} num">${order.nomor_antrean}</div>
          <div style="margin:10px 0;">
            <span class="plate-box lg">${escapeHtml(order.plat_nomor)}</span>
          </div>
          <div class="text-sec" style="font-size:14px;margin-bottom:10px;">
            ${vMeta.label} • ${escapeHtml(getOrderServicesText(order))}
          </div>
          <div style="font-size:24px;font-weight:800;color:var(--primary);" class="num">
            ${formatRupiah(order.total)}
          </div>
          <div style="margin-top:8px;">
            <span class="pill pill-${order.status_bayar}">
              ${order.status_bayar === 'lunas' ? `Lunas (${getMethodLabel(order.metode_bayar)})` : 'Belum Dibayar'}
            </span>
          </div>
        </div>
      `,
      footerHtml: `
        <button type="button" class="btn btn-outline" id="succ-print-btn">🖨️ Cetak Struk</button>
        <button type="button" class="btn btn-outline" id="succ-queue-btn">Lihat Antrean</button>
        <button type="button" class="btn btn-primary" id="succ-new-btn">Order Baru Lagi</button>
      `
    });

    document.getElementById('succ-print-btn').onclick = () => printOrderReceipt(order);
    document.getElementById('succ-queue-btn').onclick = () => {
      closeModal();
      navigateTo('antrean');
    };
    document.getElementById('succ-new-btn').onclick = () => {
      closeModal();
      renderCurrentPage();
    };
  }

  // ===========================================================================
  // 4. LAYANAN & HARGA
  // ===========================================================================

  function renderLayanan(container) {
    container.innerHTML = `
      <div class="page-header">
        <div>
          <h2 class="page-title">Layanan & Daftar Harga</h2>
          <p class="page-subtitle">Atur harga per jenis kendaraan, durasi, dan status aktif layanan</p>
        </div>
        <button type="button" class="btn btn-primary" id="add-service-btn">+ Tambah Layanan</button>
      </div>

      ${
        state.layanan.length === 0
          ? `<div class="card empty-state">
               <div class="empty-state-icon">✨</div>
               <h4>Belum ada layanan</h4>
               <p>Tambahkan layanan cuci pertama Anda sekarang.</p>
             </div>`
          : `<div class="table-wrap">
               <table class="data-table">
                 <thead>
                   <tr>
                     <th>Layanan</th>
                     <th>Durasi</th>
                     <th>Motor</th>
                     <th>Mobil Kecil</th>
                     <th>Mobil Sedang/SUV</th>
                     <th>Mobil Besar</th>
                     <th>Status</th>
                     <th>Aksi</th>
                   </tr>
                 </thead>
                 <tbody>
                   ${state.layanan
                     .map(
                       (srv) => `
                       <tr>
                         <td>
                           <strong>${escapeHtml(srv.nama)}</strong>
                           ${srv.deskripsi ? `<div class="text-sec" style="font-size:12px;max-width:240px;">${escapeHtml(srv.deskripsi)}</div>` : ''}
                         </td>
                         <td class="num">${srv.durasi_menit} mnt</td>
                         <td class="num">${formatRupiah(getServicePrice(srv, 'motor'))}</td>
                         <td class="num">${formatRupiah(getServicePrice(srv, 'mobil_kecil'))}</td>
                         <td class="num">${formatRupiah(getServicePrice(srv, 'mobil_sedang'))}</td>
                         <td class="num">${formatRupiah(getServicePrice(srv, 'mobil_besar'))}</td>
                         <td>
                           <button type="button" class="pill ${srv.aktif ? 'pill-selesai' : 'pill-neutral'}" style="border:none;cursor:pointer;" data-toggle-srv="${srv.id}" data-aktif="${srv.aktif}">
                             ${srv.aktif ? 'Aktif' : 'Nonaktif'}
                           </button>
                         </td>
                         <td>
                           <button type="button" class="btn btn-outline btn-sm" data-edit-srv="${srv.id}">Ubah</button>
                         </td>
                       </tr>
                     `
                     )
                     .join('')}
                 </tbody>
               </table>
             </div>`
      }
    `;

    document.getElementById('add-service-btn').onclick = () => openServiceModal(null);

    container.querySelectorAll('[data-edit-srv]').forEach((btn) => {
      btn.onclick = () => {
        const srv = state.layanan.find((s) => s.id === btn.getAttribute('data-edit-srv'));
        if (srv) openServiceModal(srv);
      };
    });

    container.querySelectorAll('[data-toggle-srv]').forEach((btn) => {
      btn.onclick = async () => {
        const id = btn.getAttribute('data-toggle-srv');
        const currentAktif = btn.getAttribute('data-aktif') === 'true';
        try {
          await window.DB.toggleServiceActive(id, !currentAktif);
          showToast(`Layanan ${!currentAktif ? 'diaktifkan' : 'dinonaktifkan'}.`, 'success');
          await refreshData({ silent: true });
        } catch (err) {
          showToast(window.DB.formatError(err), 'error');
        }
      };
    });
  }

  function openServiceModal(service) {
    const isEdit = Boolean(service);
    openModal({
      title: isEdit ? `Ubah Layanan: ${service.nama}` : 'Tambah Layanan Baru',
      bodyHtml: `
        <form id="service-form">
          <div class="form-group">
            <label for="srv-nama">Nama Layanan</label>
            <input type="text" id="srv-nama" class="input-control" required value="${escapeHtml(service?.nama || '')}" placeholder="Contoh: Cuci Salju Kilat" />
          </div>
          <div class="form-group">
            <label for="srv-desk">Deskripsi Singkat</label>
            <input type="text" id="srv-desk" class="input-control" value="${escapeHtml(service?.deskripsi || '')}" placeholder="Keterangan cakupan layanan" />
          </div>
          <div class="form-row">
            <div class="form-group">
              <label for="srv-durasi">Durasi (menit)</label>
              <input type="number" min="5" id="srv-durasi" class="input-control num" required value="${service?.durasi_menit || 30}" />
            </div>
            <div class="form-group">
              <label for="srv-aktif">Status Layanan</label>
              <select id="srv-aktif" class="select-control">
                <option value="true" ${service?.aktif !== false ? 'selected' : ''}>Aktif</option>
                <option value="false" ${service?.aktif === false ? 'selected' : ''}>Nonaktif</option>
              </select>
            </div>
          </div>
          <div class="form-row">
            ${VEHICLE_TYPES.map(
              (vt) => `
              <div class="form-group">
                <label for="srv-price-${vt.key}">Harga ${vt.shortLabel} (Rp)</label>
                <input type="number" min="0" step="1000" id="srv-price-${vt.key}" class="input-control num" required value="${service ? getServicePrice(service, vt.key) : 0}" />
              </div>
            `
            ).join('')}
          </div>
        </form>
      `,
      footerHtml: `
        <button type="button" class="btn btn-outline" id="srv-cancel-btn">Batal</button>
        <button type="button" class="btn btn-primary" id="srv-save-btn">Simpan Layanan</button>
      `
    });

    document.getElementById('srv-cancel-btn').onclick = closeModal;
    document.getElementById('srv-save-btn').onclick = async () => {
      const nama = document.getElementById('srv-nama').value.trim();
      if (!nama) {
        showToast('Nama layanan wajib diisi.', 'error');
        return;
      }
      const priceMap = {};
      VEHICLE_TYPES.forEach((vt) => {
        priceMap[vt.key] = Number(document.getElementById(`srv-price-${vt.key}`).value) || 0;
      });
      const btn = document.getElementById('srv-save-btn');
      btn.disabled = true;
      try {
        await window.DB.saveService(
          {
            id: service?.id,
            nama,
            deskripsi: document.getElementById('srv-desk').value.trim(),
            durasi_menit: Number(document.getElementById('srv-durasi').value) || 30,
            aktif: document.getElementById('srv-aktif').value === 'true'
          },
          priceMap
        );
        closeModal();
        showToast('Data layanan berhasil disimpan.', 'success');
        await refreshData({ silent: true });
      } catch (err) {
        showToast(window.DB.formatError(err), 'error');
        btn.disabled = false;
      }
    };
  }

  // ===========================================================================
  // 5. BELUM DIBAYAR
  // ===========================================================================

  function renderBelumDibayar(container) {
    const q = state.unpaidSearch.trim().toLowerCase();
    const unpaidOrders = state.orders
      .filter((o) => o.status_bayar === 'belum')
      .filter((o) => {
        if (!q) return true;
        return (
          (o.plat_nomor || '').toLowerCase().includes(q) ||
          (o.nama_pelanggan || '').toLowerCase().includes(q)
        );
      });

    const totalUnpaid = unpaidOrders.reduce((sum, o) => sum + Number(o.total || 0), 0);

    container.innerHTML = `
      <div class="page-header">
        <div>
          <h2 class="page-title">Order Belum Dibayar</h2>
          <p class="page-subtitle">Total tunggakan: <strong class="text-danger num">${formatRupiah(totalUnpaid)}</strong> (${unpaidOrders.length} order)</p>
        </div>
      </div>

      <div class="filter-bar">
        <input
          type="search"
          id="unpaid-search-input"
          class="input-control search-box"
          placeholder="Cari plat nomor atau nama pelanggan..."
          value="${escapeHtml(state.unpaidSearch)}"
        />
      </div>

      ${
        unpaidOrders.length === 0
          ? `<div class="card empty-state">
               <div class="empty-state-icon">🎉</div>
               <h4>Semua order sudah lunas!</h4>
               <p>Tidak ada tagihan yang menunggu pembayaran${q ? ' untuk pencarian ini' : ''}.</p>
             </div>`
          : `<div class="equip-grid">
               ${unpaidOrders
                 .map((ord) => {
                   const vMeta = getVehicleMeta(ord.jenis_kendaraan);
                   const st = STATUS_META[ord.status_pengerjaan] || STATUS_META.menunggu;
                   return `
                     <article class="equip-card has-danger">
                       <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;">
                         <div style="display:flex;align-items:center;gap:10px;">
                           <span class="queue-circle sm ${ord.status_pengerjaan} num">#${ord.nomor_antrean}</span>
                           <span class="plate-box">${escapeHtml(ord.plat_nomor)}</span>
                         </div>
                         <span class="pill pill-${ord.status_pengerjaan}">${st.label}</span>
                       </div>

                       <div>
                         <div style="font-weight:700;">${escapeHtml(getOrderServicesText(ord))}</div>
                         <div class="vehicle-chip" style="margin-top:4px;">
                           ${getVehicleIconSvg(ord.jenis_kendaraan)}
                           <span>${vMeta.shortLabel}</span>
                           ${ord.nama_pelanggan ? `<span>• ${escapeHtml(ord.nama_pelanggan)}</span>` : ''}
                           ${ord.telepon ? `<span>• ${escapeHtml(ord.telepon)}</span>` : ''}
                         </div>
                       </div>

                       <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;">
                         <span class="pill pill-belum">⏳ Tunggakan ${formatDurationSince(ord.created_at)}</span>
                         <strong class="num" style="font-size:20px;color:var(--status-unpaid);">${formatRupiah(ord.total)}</strong>
                       </div>

                       <div style="display:flex;gap:8px;">
                         <button type="button" class="btn btn-success" style="flex:1;" data-mark-paid="${ord.id}">Tandai Lunas</button>
                         <button type="button" class="btn btn-outline" data-unpaid-detail="${ord.id}">Struk</button>
                       </div>
                     </article>
                   `;
                 })
                 .join('')}
             </div>`
      }
    `;

    const searchEl = document.getElementById('unpaid-search-input');
    searchEl.oninput = (e) => {
      state.unpaidSearch = e.target.value;
      renderBelumDibayar(container);
      const nextInput = document.getElementById('unpaid-search-input');
      if (nextInput) {
        nextInput.focus();
        nextInput.setSelectionRange(nextInput.value.length, nextInput.value.length);
      }
    };

    container.querySelectorAll('[data-mark-paid]').forEach((btn) => {
      btn.onclick = () => {
        const ord = state.orders.find((o) => o.id === btn.getAttribute('data-mark-paid'));
        if (ord) openMarkPaidModal(ord);
      };
    });

    container.querySelectorAll('[data-unpaid-detail]').forEach((btn) => {
      btn.onclick = () => {
        const ord = state.orders.find((o) => o.id === btn.getAttribute('data-unpaid-detail'));
        if (ord) openOrderDetailModal(ord);
      };
    });
  }

  function openMarkPaidModal(order) {
    openModal({
      title: `Lunasi Order #${order.nomor_antrean} (${order.plat_nomor})`,
      bodyHtml: `
        <div style="margin-bottom:14px;">
          <div class="text-sec" style="font-size:13px;">Total Tagihan</div>
          <div style="font-size:28px;font-weight:800;color:var(--primary);" class="num">${formatRupiah(order.total)}</div>
          <div class="text-sec" style="font-size:13px;margin-top:4px;">${escapeHtml(getOrderServicesText(order))}</div>
        </div>
        <div class="text-sec" style="font-size:13px;font-weight:700;margin-bottom:8px;">Pilih Metode Pembayaran:</div>
        <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:10px;">
          ${PAY_METHODS.map(
            (pm) => `<button type="button" class="btn btn-primary btn-lg" data-confirm-pay="${pm.key}">${pm.label}</button>`
          ).join('')}
        </div>
      `
    });

    document.querySelectorAll('[data-confirm-pay]').forEach((btn) => {
      btn.onclick = async () => {
        const method = btn.getAttribute('data-confirm-pay');
        document.querySelectorAll('[data-confirm-pay]').forEach((b) => (b.disabled = true));
        try {
          await window.DB.markOrderPaid(order.id, method);
          closeModal();
          showToast(`Order ${order.plat_nomor} ditandai lunas (${getMethodLabel(method)}).`, 'success');
          await refreshData({ silent: true });
        } catch (err) {
          showToast(window.DB.formatError(err), 'error');
          document.querySelectorAll('[data-confirm-pay]').forEach((b) => (b.disabled = false));
        }
      };
    });
  }

  // ===========================================================================
  // 6. RIWAYAT ORDER & EKSPOR CSV
  // ===========================================================================

  function getFilteredHistoryOrders() {
    const f = state.historyFilter;
    const q = f.search.trim().toLowerCase();

    return state.orders.filter((ord) => {
      if (q) {
        const matchPlate = (ord.plat_nomor || '').toLowerCase().includes(q);
        const matchName = (ord.nama_pelanggan || '').toLowerCase().includes(q);
        if (!matchPlate && !matchName) return false;
      }
      if (f.startDate && ord.tanggal < f.startDate) return false;
      if (f.endDate && ord.tanggal > f.endDate) return false;
      if (f.status !== 'all' && ord.status_pengerjaan !== f.status) return false;
      if (f.payMethod === 'belum' && ord.status_bayar !== 'belum') return false;
      if (f.payMethod !== 'all' && f.payMethod !== 'belum' && ord.metode_bayar !== f.payMethod) return false;
      if (f.serviceId !== 'all') {
        const hasSrv = (ord.item_order || []).some((it) => it.layanan_id === f.serviceId);
        if (!hasSrv) return false;
      }
      return true;
    });
  }

  function renderRiwayat(container) {
    const f = state.historyFilter;
    const filtered = getFilteredHistoryOrders();
    const totalLunas = filtered
      .filter((o) => o.status_bayar === 'lunas')
      .reduce((sum, o) => sum + Number(o.total || 0), 0);

    // Perbandingan dengan hari sebelumnya jika tidak difilter khusus
    const todayISO = getTodayISO(0);
    const yesterdayISO = getTodayISO(-1);
    const revToday = state.orders
      .filter((o) => o.status_bayar === 'lunas' && o.tanggal === todayISO)
      .reduce((s, o) => s + Number(o.total || 0), 0);
    const revYesterday = state.orders
      .filter((o) => o.status_bayar === 'lunas' && o.tanggal === yesterdayISO)
      .reduce((s, o) => s + Number(o.total || 0), 0);

    container.innerHTML = `
      <div class="page-header">
        <div>
          <h2 class="page-title">Riwayat Order</h2>
          <p class="page-subtitle">Klik baris order untuk melihat detail dan cetak ulang struk</p>
        </div>
        <button type="button" class="btn btn-outline" id="export-csv-btn">⬇️ Ekspor CSV</button>
      </div>

      <div class="card" style="margin-bottom:16px;">
        <div class="filter-bar" style="margin-bottom:0;">
          <input type="search" id="hist-search" class="input-control search-box" placeholder="Cari plat atau nama..." value="${escapeHtml(f.search)}" />
          <input type="date" id="hist-start" class="input-control" style="width:auto;" value="${escapeHtml(f.startDate)}" title="Dari tanggal" />
          <input type="date" id="hist-end" class="input-control" style="width:auto;" value="${escapeHtml(f.endDate)}" title="Sampai tanggal" />
          <select id="hist-status" class="select-control" style="width:auto;">
            <option value="all">Semua Status</option>
            <option value="menunggu" ${f.status === 'menunggu' ? 'selected' : ''}>Menunggu</option>
            <option value="dicuci" ${f.status === 'dicuci' ? 'selected' : ''}>Sedang Dicuci</option>
            <option value="selesai" ${f.status === 'selesai' ? 'selected' : ''}>Selesai</option>
            <option value="diambil" ${f.status === 'diambil' ? 'selected' : ''}>Diambil</option>
          </select>
          <select id="hist-pay" class="select-control" style="width:auto;">
            <option value="all">Semua Bayar</option>
            <option value="tunai" ${f.payMethod === 'tunai' ? 'selected' : ''}>Tunai</option>
            <option value="qris" ${f.payMethod === 'qris' ? 'selected' : ''}>QRIS</option>
            <option value="transfer" ${f.payMethod === 'transfer' ? 'selected' : ''}>Transfer</option>
            <option value="belum" ${f.payMethod === 'belum' ? 'selected' : ''}>Belum Dibayar</option>
          </select>
          <select id="hist-service" class="select-control" style="width:auto;">
            <option value="all">Semua Layanan</option>
            ${state.layanan
              .map(
                (s) =>
                  `<option value="${s.id}" ${f.serviceId === s.id ? 'selected' : ''}>${escapeHtml(s.nama)}</option>`
              )
              .join('')}
          </select>
          <button type="button" class="btn btn-ghost btn-sm" id="hist-reset-btn">Reset</button>
        </div>
      </div>

      <div class="alert-banner" style="background:var(--primary-soft);border-color:var(--primary);color:var(--text-main);">
        <span>Menampilkan <strong class="num">${filtered.length}</strong> order • Total pendapatan lunas sesuai filter: <strong class="num text-success">${formatRupiah(totalLunas)}</strong></span>
        <span class="text-sec" style="font-size:12px;">Hari ini vs kemarin: ${formatRupiah(revToday)} / ${formatRupiah(revYesterday)}</span>
      </div>

      ${
        filtered.length === 0
          ? `<div class="card empty-state">
               <div class="empty-state-icon">🔎</div>
               <h4>Tidak ada data cocok</h4>
               <p>Coba ubah filter tanggal atau kata kunci pencarian.</p>
             </div>`
          : `<div class="table-wrap">
               <table class="data-table">
                 <thead>
                   <tr>
                     <th>Tanggal & Jam</th>
                     <th>Antrean</th>
                     <th>Plat & Kendaraan</th>
                     <th>Pelanggan</th>
                     <th>Layanan</th>
                     <th>Status</th>
                     <th>Pembayaran</th>
                     <th>Total</th>
                   </tr>
                 </thead>
                 <tbody>
                   ${filtered
                     .map((ord) => {
                       const vMeta = getVehicleMeta(ord.jenis_kendaraan);
                       const st = STATUS_META[ord.status_pengerjaan] || STATUS_META.menunggu;
                       return `
                         <tr class="clickable-row" data-hist-order="${ord.id}">
                           <td class="num">
                             <div>${formatDateDDMMYYYY(ord.tanggal)}</div>
                             <div class="text-muted" style="font-size:12px;">${formatTime24(ord.created_at)}</div>
                           </td>
                           <td><span class="queue-circle sm ${ord.status_pengerjaan} num">#${ord.nomor_antrean}</span></td>
                           <td>
                             <span class="plate-box">${escapeHtml(ord.plat_nomor)}</span>
                             <div class="vehicle-chip" style="margin-top:4px;">${getVehicleIconSvg(ord.jenis_kendaraan)} ${vMeta.shortLabel}</div>
                           </td>
                           <td>${escapeHtml(ord.nama_pelanggan || '-')}</td>
                           <td>${escapeHtml(getOrderServicesText(ord))}</td>
                           <td><span class="pill pill-${ord.status_pengerjaan}">${st.label}</span></td>
                           <td>
                             <span class="pill pill-${ord.status_bayar}">
                               ${ord.status_bayar === 'lunas' ? `Lunas • ${getMethodLabel(ord.metode_bayar)}` : 'Belum Dibayar'}
                             </span>
                           </td>
                           <td class="num" style="font-weight:700;">${formatRupiah(ord.total)}</td>
                         </tr>
                       `;
                     })
                     .join('')}
                 </tbody>
               </table>
             </div>`
      }
    `;

    const bind = (id, key, isSearch = false) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.oninput = (e) => {
        state.historyFilter[key] = e.target.value;
        renderRiwayat(container);
        if (isSearch) {
          const next = document.getElementById(id);
          if (next) {
            next.focus();
            next.setSelectionRange(next.value.length, next.value.length);
          }
        }
      };
    };

    bind('hist-search', 'search', true);
    bind('hist-start', 'startDate');
    bind('hist-end', 'endDate');
    bind('hist-status', 'status');
    bind('hist-pay', 'payMethod');
    bind('hist-service', 'serviceId');

    document.getElementById('hist-reset-btn').onclick = () => {
      state.historyFilter = {
        search: '',
        startDate: '',
        endDate: '',
        status: 'all',
        payMethod: 'all',
        serviceId: 'all'
      };
      renderRiwayat(container);
    };

    document.getElementById('export-csv-btn').onclick = () => exportHistoryCsv(filtered);

    container.querySelectorAll('[data-hist-order]').forEach((row) => {
      row.onclick = () => {
        const ord = state.orders.find((o) => o.id === row.getAttribute('data-hist-order'));
        if (ord) openOrderDetailModal(ord);
      };
    });
  }

  function exportHistoryCsv(rows) {
    if (!rows.length) {
      showToast('Tidak ada data untuk diekspor.', 'warn');
      return;
    }
    const headers = [
      'Tanggal',
      'Jam',
      'No Antrean',
      'Plat Nomor',
      'Jenis Kendaraan',
      'Pelanggan',
      'Telepon',
      'Layanan',
      'Status Pengerjaan',
      'Status Bayar',
      'Metode Bayar',
      'Total (Rp)',
      'Catatan'
    ];
    const csvEscape = (val) => `"${String(val ?? '').replace(/"/g, '""')}"`;
    const lines = [headers.map(csvEscape).join(',')];

    rows.forEach((ord) => {
      lines.push(
        [
          formatDateDDMMYYYY(ord.tanggal),
          formatTime24(ord.created_at),
          ord.nomor_antrean,
          ord.plat_nomor,
          getVehicleMeta(ord.jenis_kendaraan).label,
          ord.nama_pelanggan || '',
          ord.telepon || '',
          getOrderServicesText(ord),
          STATUS_META[ord.status_pengerjaan]?.label || ord.status_pengerjaan,
          ord.status_bayar === 'lunas' ? 'Lunas' : 'Belum Dibayar',
          getMethodLabel(ord.metode_bayar),
          Number(ord.total || 0),
          ord.catatan || ''
        ]
          .map(csvEscape)
          .join(',')
      );
    });

    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], {
      type: 'text/csv;charset=utf-8;'
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `riwayat-kilau-${formatDateDDMMYYYY(getTodayISO(0)).replace(/\//g, '-')}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast('File CSV berhasil diunduh.', 'success');
  }

  // ===========================================================================
  // 7. PERALATAN CUCI MOBIL
  // ===========================================================================

  function renderPeralatan(container) {
    const warnings = state.peralatan.filter(
      (p) => Number(p.jumlah) <= Number(p.batas_stok_minimum) || p.kondisi !== 'baik'
    );

    const list = state.peralatan.filter((p) => {
      if (state.equipFilter === 'alat') return p.tipe === 'alat';
      if (state.equipFilter === 'bahan') return p.tipe === 'bahan';
      if (state.equipFilter === 'warning') {
        return Number(p.jumlah) <= Number(p.batas_stok_minimum) || p.kondisi !== 'baik';
      }
      return true;
    });

    container.innerHTML = `
      <div class="page-header">
        <div>
          <h2 class="page-title">Peralatan & Bahan Cuci</h2>
          <p class="page-subtitle">Pantau kondisi mesin, stok bahan habis pakai, dan jadwal perawatan</p>
        </div>
        <button type="button" class="btn btn-primary" id="add-equip-btn">+ Tambah Peralatan</button>
      </div>

      ${
        warnings.length > 0
          ? `<div class="alert-banner">
               <span>⚠️ <strong>${warnings.length} item</strong> memerlukan perhatian (stok menipis atau perlu servis/rusak).</span>
               <button type="button" class="btn btn-sm btn-warning" id="filter-warn-shortcut">Lihat Peringatan</button>
             </div>`
          : ''
      }

      <div class="filter-bar">
        ${[
          { key: 'all', label: `Semua (${state.peralatan.length})` },
          { key: 'alat', label: 'Alat' },
          { key: 'bahan', label: 'Bahan Habis Pakai' },
          { key: 'warning', label: `Perlu Perhatian (${warnings.length})` }
        ]
          .map(
            (tab) => `
            <button type="button" class="btn btn-sm ${state.equipFilter === tab.key ? 'btn-primary' : 'btn-outline'}" data-eq-filter="${tab.key}">
              ${tab.label}
            </button>
          `
          )
          .join('')}
      </div>

      ${
        list.length === 0
          ? `<div class="card empty-state">
               <div class="empty-state-icon">🧰</div>
               <h4>Belum ada data peralatan</h4>
               <p>Tambahkan peralatan atau stok bahan habis pakai untuk memantau inventaris.</p>
             </div>`
          : `<div class="equip-grid">
               ${list
                 .map((item) => {
                   const isLowStock = Number(item.jumlah) <= Number(item.batas_stok_minimum);
                   const needsService = item.kondisi !== 'baik';
                   const cardCls =
                     item.kondisi === 'rusak'
                       ? 'has-danger'
                       : isLowStock || needsService
                         ? 'has-warning'
                         : '';

                   const kondisiLabel =
                     item.kondisi === 'baik'
                       ? 'Baik'
                       : item.kondisi === 'perlu_servis'
                         ? 'Perlu Servis'
                         : 'Rusak';

                   return `
                     <article class="equip-card ${cardCls}">
                       <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">
                         <div>
                           <div style="font-weight:800;font-size:16px;">${escapeHtml(item.nama)}</div>
                           <div class="text-sec" style="font-size:12px;">
                             ${item.tipe === 'alat' ? 'Alat Kerja' : 'Bahan Habis Pakai'} • Min. ${formatNumberClean(item.batas_stok_minimum)} ${escapeHtml(item.satuan)}
                           </div>
                         </div>
                         <span class="pill pill-${item.kondisi}">${kondisiLabel}</span>
                       </div>

                       ${
                         isLowStock
                           ? `<div><span class="pill pill-warn">⚠️ Stok Menipis (≤ ${formatNumberClean(item.batas_stok_minimum)} ${escapeHtml(item.satuan)})</span></div>`
                           : ''
                       }

                       <div class="stock-controls">
                         <button type="button" class="btn btn-outline btn-sm" data-stock-delta="-1" data-eq-id="${item.id}" title="Kurangi stok">− Kurangi</button>
                         <div class="stock-display num">
                           ${formatNumberClean(item.jumlah)} <span style="font-size:13px;font-weight:600;color:var(--text-sec);">${escapeHtml(item.satuan)}</span>
                         </div>
                         <button type="button" class="btn btn-outline btn-sm" data-stock-delta="1" data-eq-id="${item.id}" title="Tambah stok">+ Tambah</button>
                       </div>

                       <div class="text-sec" style="font-size:12px;">
                         <div>Perawatan terakhir: <strong>${item.tanggal_perawatan_terakhir ? formatDateDDMMYYYY(item.tanggal_perawatan_terakhir) : '-'}</strong></div>
                         ${item.catatan ? `<div style="margin-top:4px;">📝 ${escapeHtml(item.catatan)}</div>` : ''}
                       </div>

                       <div style="display:flex;gap:8px;margin-top:auto;">
                         <button type="button" class="btn btn-outline btn-sm" style="flex:1;" data-edit-eq="${item.id}">Ubah</button>
                         <button type="button" class="btn btn-danger-outline btn-sm" data-del-eq="${item.id}">Hapus</button>
                       </div>
                     </article>
                   `;
                 })
                 .join('')}
             </div>`
      }
    `;

    document.getElementById('add-equip-btn').onclick = () => openEquipmentModal(null);

    const warnBtn = document.getElementById('filter-warn-shortcut');
    if (warnBtn) {
      warnBtn.onclick = () => {
        state.equipFilter = 'warning';
        renderPeralatan(container);
      };
    }

    container.querySelectorAll('[data-eq-filter]').forEach((btn) => {
      btn.onclick = () => {
        state.equipFilter = btn.getAttribute('data-eq-filter');
        renderPeralatan(container);
      };
    });

    container.querySelectorAll('[data-stock-delta]').forEach((btn) => {
      btn.onclick = async () => {
        const id = btn.getAttribute('data-eq-id');
        const delta = Number(btn.getAttribute('data-stock-delta'));
        const item = state.peralatan.find((p) => p.id === id);
        if (!item) return;
        const nextQty = Math.max(0, Number(item.jumlah) + delta);
        btn.disabled = true;
        try {
          await window.DB.adjustEquipmentStock(id, nextQty);
          showToast(`Stok ${item.nama} diperbarui menjadi ${formatNumberClean(nextQty)} ${item.satuan}.`, 'success');
          await refreshData({ silent: true });
        } catch (err) {
          showToast(window.DB.formatError(err), 'error');
          btn.disabled = false;
        }
      };
    });

    container.querySelectorAll('[data-edit-eq]').forEach((btn) => {
      btn.onclick = () => {
        const item = state.peralatan.find((p) => p.id === btn.getAttribute('data-edit-eq'));
        if (item) openEquipmentModal(item);
      };
    });

    container.querySelectorAll('[data-del-eq]').forEach((btn) => {
      btn.onclick = () => {
        const item = state.peralatan.find((p) => p.id === btn.getAttribute('data-del-eq'));
        if (!item) return;
        confirmAction({
          title: 'Hapus Peralatan?',
          message: `Yakin ingin menghapus "${item.nama}" dari daftar inventaris?`,
          onConfirm: async () => {
            await window.DB.deleteEquipment(item.id);
            showToast('Peralatan berhasil dihapus.', 'success');
            await refreshData({ silent: true });
          }
        });
      };
    });
  }

  function openEquipmentModal(item) {
    const isEdit = Boolean(item);
    openModal({
      title: isEdit ? `Ubah: ${item.nama}` : 'Tambah Peralatan / Bahan',
      bodyHtml: `
        <form id="equip-form">
          <div class="form-group">
            <label for="eq-nama">Nama Alat / Bahan</label>
            <input type="text" id="eq-nama" class="input-control" required value="${escapeHtml(item?.nama || '')}" placeholder="Contoh: Sampo Salju pH Netral" />
          </div>
          <div class="form-row">
            <div class="form-group">
              <label for="eq-tipe">Tipe</label>
              <select id="eq-tipe" class="select-control">
                <option value="alat" ${item?.tipe === 'alat' ? 'selected' : ''}>Alat</option>
                <option value="bahan" ${item?.tipe === 'bahan' ? 'selected' : ''}>Bahan Habis Pakai</option>
              </select>
            </div>
            <div class="form-group">
              <label for="eq-kondisi">Kondisi</label>
              <select id="eq-kondisi" class="select-control">
                <option value="baik" ${item?.kondisi === 'baik' ? 'selected' : ''}>Baik</option>
                <option value="perlu_servis" ${item?.kondisi === 'perlu_servis' ? 'selected' : ''}>Perlu Servis</option>
                <option value="rusak" ${item?.kondisi === 'rusak' ? 'selected' : ''}>Rusak</option>
              </select>
            </div>
          </div>
          <div class="form-row">
            <div class="form-group">
              <label for="eq-jumlah">Jumlah / Stok</label>
              <input type="number" step="0.5" min="0" id="eq-jumlah" class="input-control num" value="${item?.jumlah ?? 1}" />
            </div>
            <div class="form-group">
              <label for="eq-satuan">Satuan</label>
              <input type="text" id="eq-satuan" class="input-control" value="${escapeHtml(item?.satuan || 'unit')}" placeholder="unit / liter / pcs" />
            </div>
          </div>
          <div class="form-row">
            <div class="form-group">
              <label for="eq-min">Batas Stok Minimum</label>
              <input type="number" step="0.5" min="0" id="eq-min" class="input-control num" value="${item?.batas_stok_minimum ?? 1}" />
            </div>
            <div class="form-group">
              <label for="eq-rawat">Tanggal Perawatan Terakhir</label>
              <input type="date" id="eq-rawat" class="input-control" value="${escapeHtml(item?.tanggal_perawatan_terakhir || '')}" />
            </div>
          </div>
          <div class="form-group" style="margin-bottom:0;">
            <label for="eq-catatan">Catatan</label>
            <input type="text" id="eq-catatan" class="input-control" value="${escapeHtml(item?.catatan || '')}" placeholder="Keterangan tambahan" />
          </div>
        </form>
      `,
      footerHtml: `
        <button type="button" class="btn btn-outline" id="eq-cancel-btn">Batal</button>
        <button type="button" class="btn btn-primary" id="eq-save-btn">Simpan</button>
      `
    });

    document.getElementById('eq-cancel-btn').onclick = closeModal;
    document.getElementById('eq-save-btn').onclick = async () => {
      const nama = document.getElementById('eq-nama').value.trim();
      if (!nama) {
        showToast('Nama peralatan wajib diisi.', 'error');
        return;
      }
      const btn = document.getElementById('eq-save-btn');
      btn.disabled = true;
      try {
        await window.DB.saveEquipment({
          id: item?.id,
          nama,
          tipe: document.getElementById('eq-tipe').value,
          kondisi: document.getElementById('eq-kondisi').value,
          jumlah: Number(document.getElementById('eq-jumlah').value) || 0,
          satuan: document.getElementById('eq-satuan').value.trim() || 'unit',
          batas_stok_minimum: Number(document.getElementById('eq-min').value) || 0,
          tanggal_perawatan_terakhir: document.getElementById('eq-rawat').value || null,
          catatan: document.getElementById('eq-catatan').value.trim()
        });
        closeModal();
        showToast('Data peralatan berhasil disimpan.', 'success');
        await refreshData({ silent: true });
      } catch (err) {
        showToast(window.DB.formatError(err), 'error');
        btn.disabled = false;
      }
    };
  }

  // ===========================================================================
  // 8. MODAL AWAL & RINCIAN PENGGUNAAN
  // ===========================================================================

  function renderModalAwal(container) {
    const totalModal = state.modalAwal.reduce((s, m) => s + Number(m.jumlah_modal || 0), 0);
    const totalTerpakai = state.rincianModal.reduce((s, r) => s + Number(r.jumlah || 0), 0);
    const sisaModal = totalModal - totalTerpakai;

    const totalPendapatanLunas = state.orders
      .filter((o) => o.status_bayar === 'lunas')
      .reduce((s, o) => s + Number(o.total || 0), 0);

    const pctBalikModal = totalModal > 0 ? Math.min(100, Math.round((totalPendapatanLunas / totalModal) * 100)) : 0;

    container.innerHTML = `
      <div class="page-header">
        <div>
          <h2 class="page-title">Modal Awal & Rincian</h2>
          <p class="page-subtitle">Pantau penggunaan modal usaha dan progres pengumpulan pendapatan</p>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button type="button" class="btn btn-outline" id="add-modal-btn">+ Catat Modal Awal</button>
          <button type="button" class="btn btn-primary" id="add-rincian-btn">+ Catat Pengeluaran Modal</button>
        </div>
      </div>

      <section class="modal-summary-grid">
        <article class="kpi-card">
          <span class="kpi-label">Total Modal Awal</span>
          <div class="kpi-value compact">${formatRupiah(totalModal)}</div>
          <span class="kpi-sub">${state.modalAwal.length} catatan modal</span>
        </article>

        <article class="kpi-card">
          <span class="kpi-label">Modal Sudah Terpakai</span>
          <div class="kpi-value compact">${formatRupiah(totalTerpakai)}</div>
          <span class="kpi-sub">${state.rincianModal.length} item pengeluaran</span>
        </article>

        <article class="kpi-card">
          <span class="kpi-label">Sisa Modal Belum Terpakai</span>
          <div class="kpi-value compact ${sisaModal < 0 ? 'text-danger' : 'text-success'}">${formatRupiah(sisaModal)}</div>
          <span class="kpi-sub">${sisaModal < 0 ? 'Melebihi modal awal' : 'Dana cadangan tersedia'}</span>
        </article>
      </section>

      <section class="card" style="margin-bottom:18px;">
        <div class="card-title-row">
          <h3 class="card-title">Bilah Progres Balik Modal</h3>
          <span class="pill pill-selesai num">${pctBalikModal}% terkumpul</span>
        </div>
        <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-bottom:8px;font-size:14px;">
          <span>Pendapatan lunas terkumpul: <strong class="num text-success">${formatRupiah(totalPendapatanLunas)}</strong></span>
          <span>Target modal awal: <strong class="num">${formatRupiah(totalModal)}</strong></span>
        </div>
        <div class="progress-track" style="height:14px;">
          <div class="progress-fill success" style="width:${pctBalikModal}%"></div>
        </div>
        <p class="note-muted">
          Catatan: Perbandingan ini menghitung total pendapatan kotor dari order lunas terhadap modal awal, bukan laba bersih setelah dikurangi biaya operasional harian.
        </p>
      </section>

      <section class="dash-grid">
        <div class="card">
          <div class="card-title-row">
            <h3 class="card-title">Sumber Modal Awal</h3>
          </div>
          ${
            state.modalAwal.length === 0
              ? `<div class="empty-state" style="padding:20px;">
                   <p>Belum ada catatan modal awal.</p>
                 </div>`
              : `<div class="table-wrap" style="border:none;">
                   <table class="data-table">
                     <thead>
                       <tr>
                         <th>Tanggal</th>
                         <th>Sumber</th>
                         <th>Jumlah</th>
                         <th>Aksi</th>
                       </tr>
                     </thead>
                     <tbody>
                       ${state.modalAwal
                         .map(
                           (m) => `
                           <tr>
                             <td class="num">${formatDateDDMMYYYY(m.tanggal)}</td>
                             <td>
                               <strong>${escapeHtml(m.sumber_modal)}</strong>
                               ${m.catatan ? `<div class="text-sec" style="font-size:12px;">${escapeHtml(m.catatan)}</div>` : ''}
                             </td>
                             <td class="num" style="font-weight:700;">${formatRupiah(m.jumlah_modal)}</td>
                             <td>
                               <div style="display:flex;gap:6px;">
                                 <button type="button" class="btn btn-outline btn-sm" data-edit-modal="${m.id}">Ubah</button>
                                 <button type="button" class="btn btn-danger-outline btn-sm" data-del-modal="${m.id}">Hapus</button>
                               </div>
                             </td>
                           </tr>
                         `
                         )
                         .join('')}
                     </tbody>
                   </table>
                 </div>`
          }
        </div>

        <div class="card">
          <div class="card-title-row">
            <h3 class="card-title">Rincian Penggunaan Modal</h3>
          </div>
          ${
            state.rincianModal.length === 0
              ? `<div class="empty-state" style="padding:20px;">
                   <p>Belum ada rincian penggunaan modal.</p>
                 </div>`
              : `<div class="table-wrap" style="border:none;">
                   <table class="data-table">
                     <thead>
                       <tr>
                         <th>Tanggal</th>
                         <th>Keperluan</th>
                         <th>Jumlah</th>
                         <th>Aksi</th>
                       </tr>
                     </thead>
                     <tbody>
                       ${state.rincianModal
                         .map(
                           (r) => `
                           <tr>
                             <td class="num">${formatDateDDMMYYYY(r.tanggal)}</td>
                             <td>
                               <strong>${escapeHtml(r.keperluan)}</strong>
                               ${r.catatan ? `<div class="text-sec" style="font-size:12px;">${escapeHtml(r.catatan)}</div>` : ''}
                             </td>
                             <td class="num" style="font-weight:700;">${formatRupiah(r.jumlah)}</td>
                             <td>
                               <div style="display:flex;gap:6px;">
                                 <button type="button" class="btn btn-outline btn-sm" data-edit-rincian="${r.id}">Ubah</button>
                                 <button type="button" class="btn btn-danger-outline btn-sm" data-del-rincian="${r.id}">Hapus</button>
                               </div>
                             </td>
                           </tr>
                         `
                         )
                         .join('')}
                     </tbody>
                   </table>
                 </div>`
          }
        </div>
      </section>
    `;

    document.getElementById('add-modal-btn').onclick = () => openModalAwalDialog(null);
    document.getElementById('add-rincian-btn').onclick = () => openRincianModalDialog(null);

    container.querySelectorAll('[data-edit-modal]').forEach((btn) => {
      btn.onclick = () => {
        const m = state.modalAwal.find((x) => x.id === btn.getAttribute('data-edit-modal'));
        if (m) openModalAwalDialog(m);
      };
    });

    container.querySelectorAll('[data-del-modal]').forEach((btn) => {
      btn.onclick = () => {
        const m = state.modalAwal.find((x) => x.id === btn.getAttribute('data-del-modal'));
        if (!m) return;
        confirmAction({
          title: 'Hapus Catatan Modal?',
          message: `Hapus modal awal "${m.sumber_modal}" senilai ${formatRupiah(m.jumlah_modal)}?`,
          onConfirm: async () => {
            await window.DB.deleteModalAwal(m.id);
            showToast('Catatan modal awal dihapus.', 'success');
            await refreshData({ silent: true });
          }
        });
      };
    });

    container.querySelectorAll('[data-edit-rincian]').forEach((btn) => {
      btn.onclick = () => {
        const r = state.rincianModal.find((x) => x.id === btn.getAttribute('data-edit-rincian'));
        if (r) openRincianModalDialog(r);
      };
    });

    container.querySelectorAll('[data-del-rincian]').forEach((btn) => {
      btn.onclick = () => {
        const r = state.rincianModal.find((x) => x.id === btn.getAttribute('data-del-rincian'));
        if (!r) return;
        confirmAction({
          title: 'Hapus Rincian Modal?',
          message: `Hapus rincian "${r.keperluan}" senilai ${formatRupiah(r.jumlah)}?`,
          onConfirm: async () => {
            await window.DB.deleteRincianModal(r.id);
            showToast('Rincian modal dihapus.', 'success');
            await refreshData({ silent: true });
          }
        });
      };
    });
  }

  function openModalAwalDialog(item) {
    openModal({
      title: item ? 'Ubah Modal Awal' : 'Catat Modal Awal',
      bodyHtml: `
        <div class="form-group">
          <label for="ma-jumlah">Jumlah Modal (Rp)</label>
          <input type="number" min="0" step="10000" id="ma-jumlah" class="input-control num" value="${item?.jumlah_modal ?? ''}" placeholder="35000000" />
        </div>
        <div class="form-row">
          <div class="form-group">
            <label for="ma-tanggal">Tanggal</label>
            <input type="date" id="ma-tanggal" class="input-control" value="${item?.tanggal || getTodayISO(0)}" />
          </div>
          <div class="form-group">
            <label for="ma-sumber">Sumber Modal</label>
            <input type="text" id="ma-sumber" class="input-control" value="${escapeHtml(item?.sumber_modal || 'Modal Pemilik')}" />
          </div>
        </div>
        <div class="form-group" style="margin-bottom:0;">
          <label for="ma-catatan">Catatan</label>
          <input type="text" id="ma-catatan" class="input-control" value="${escapeHtml(item?.catatan || '')}" placeholder="Keterangan tambahan" />
        </div>
      `,
      footerHtml: `
        <button type="button" class="btn btn-outline" id="ma-cancel">Batal</button>
        <button type="button" class="btn btn-primary" id="ma-save">Simpan</button>
      `
    });
    document.getElementById('ma-cancel').onclick = closeModal;
    document.getElementById('ma-save').onclick = async () => {
      const jumlah = Number(document.getElementById('ma-jumlah').value);
      if (!jumlah || jumlah <= 0) {
        showToast('Jumlah modal harus lebih dari 0.', 'error');
        return;
      }
      const btn = document.getElementById('ma-save');
      btn.disabled = true;
      try {
        await window.DB.saveModalAwal({
          id: item?.id,
          jumlah_modal: jumlah,
          tanggal: document.getElementById('ma-tanggal').value || getTodayISO(0),
          sumber_modal: document.getElementById('ma-sumber').value.trim() || 'Modal Pemilik',
          catatan: document.getElementById('ma-catatan').value.trim()
        });
        closeModal();
        showToast('Modal awal berhasil disimpan.', 'success');
        await refreshData({ silent: true });
      } catch (err) {
        showToast(window.DB.formatError(err), 'error');
        btn.disabled = false;
      }
    };
  }

  function openRincianModalDialog(item) {
    openModal({
      title: item ? 'Ubah Rincian Penggunaan Modal' : 'Catat Penggunaan Modal',
      bodyHtml: `
        <div class="form-group">
          <label for="rm-keperluan">Keperluan (Penggunaan)</label>
          <input type="text" id="rm-keperluan" class="input-control" value="${escapeHtml(item?.keperluan || '')}" placeholder="Contoh: Beli kompresor / Sewa tempat" />
        </div>
        <div class="form-row">
          <div class="form-group">
            <label for="rm-jumlah">Jumlah (Rp)</label>
            <input type="number" min="0" step="1000" id="rm-jumlah" class="input-control num" value="${item?.jumlah ?? ''}" placeholder="5000000" />
          </div>
          <div class="form-group">
            <label for="rm-tanggal">Tanggal</label>
            <input type="date" id="rm-tanggal" class="input-control" value="${item?.tanggal || getTodayISO(0)}" />
          </div>
        </div>
        <div class="form-group" style="margin-bottom:0;">
          <label for="rm-catatan">Catatan</label>
          <input type="text" id="rm-catatan" class="input-control" value="${escapeHtml(item?.catatan || '')}" placeholder="Keterangan tambahan" />
        </div>
      `,
      footerHtml: `
        <button type="button" class="btn btn-outline" id="rm-cancel">Batal</button>
        <button type="button" class="btn btn-primary" id="rm-save">Simpan</button>
      `
    });
    document.getElementById('rm-cancel').onclick = closeModal;
    document.getElementById('rm-save').onclick = async () => {
      const keperluan = document.getElementById('rm-keperluan').value.trim();
      const jumlah = Number(document.getElementById('rm-jumlah').value);
      if (!keperluan || !jumlah || jumlah <= 0) {
        showToast('Keperluan dan jumlah wajib diisi.', 'error');
        return;
      }
      const btn = document.getElementById('rm-save');
      btn.disabled = true;
      try {
        await window.DB.saveRincianModal({
          id: item?.id,
          modal_awal_id: state.modalAwal[0]?.id || null,
          keperluan,
          jumlah,
          tanggal: document.getElementById('rm-tanggal').value || getTodayISO(0),
          catatan: document.getElementById('rm-catatan').value.trim()
        });
        closeModal();
        showToast('Rincian penggunaan modal disimpan.', 'success');
        await refreshData({ silent: true });
      } catch (err) {
        showToast(window.DB.formatError(err), 'error');
        btn.disabled = false;
      }
    };
  }

  // ===========================================================================
  // DETAIL ORDER & CETAK STRUK
  // ===========================================================================

  function openOrderDetailModal(order) {
    const vMeta = getVehicleMeta(order.jenis_kendaraan);
    const st = STATUS_META[order.status_pengerjaan] || STATUS_META.menunggu;
    const items = order.item_order || [];

    openModal({
      title: `Detail Order #${order.nomor_antrean}`,
      bodyHtml: `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:16px;">
          <div style="display:flex;align-items:center;gap:12px;">
            <span class="queue-circle ${order.status_pengerjaan} num">${order.nomor_antrean}</span>
            <div>
              <span class="plate-box lg">${escapeHtml(order.plat_nomor)}</span>
              <div class="vehicle-chip" style="margin-top:6px;">${getVehicleIconSvg(order.jenis_kendaraan)} ${vMeta.label}</div>
            </div>
          </div>
          <span class="pill pill-${order.status_pengerjaan}">${st.label}</span>
        </div>

        <div style="background:var(--bg-subtle);border-radius:12px;padding:12px 14px;margin-bottom:14px;font-size:13px;">
          <div>Tanggal Masuk: <strong class="num">${formatDateDDMMYYYY(order.tanggal)} ${formatTime24(order.created_at)}</strong></div>
          <div>Pelanggan: <strong>${escapeHtml(order.nama_pelanggan || '-')}</strong> ${order.telepon ? `(${escapeHtml(order.telepon)})` : ''}</div>
          <div>Pembayaran: <span class="pill pill-${order.status_bayar}">${order.status_bayar === 'lunas' ? `Lunas • ${getMethodLabel(order.metode_bayar)}` : 'Belum Dibayar'}</span></div>
          ${order.waktu_dibayar ? `<div>Waktu Dibayar: <strong class="num">${formatDateTime(order.waktu_dibayar)}</strong></div>` : ''}
          ${order.catatan ? `<div>Catatan: <em>${escapeHtml(order.catatan)}</em></div>` : ''}
        </div>

        <div style="border-top:1px solid var(--border);padding-top:12px;">
          <div style="font-size:13px;font-weight:700;margin-bottom:8px;">Rincian Layanan</div>
          ${items
            .map(
              (it) => `
              <div style="display:flex;justify-content:space-between;padding:5px 0;font-size:14px;">
                <span>${escapeHtml(it.nama_layanan)}</span>
                <span class="num" style="font-weight:600;">${formatRupiah(it.harga)}</span>
              </div>
            `
            )
            .join('')}
          <div style="display:flex;justify-content:space-between;border-top:1px dashed var(--border);margin-top:8px;padding-top:10px;font-size:17px;font-weight:800;">
            <span>Total</span>
            <span class="num" style="color:var(--primary);">${formatRupiah(order.total)}</span>
          </div>
        </div>
      `,
      footerHtml: `
        ${
          order.status_bayar === 'belum'
            ? `<button type="button" class="btn btn-success" id="detail-pay-btn">Tandai Lunas</button>`
            : ''
        }
        <button type="button" class="btn btn-primary" id="detail-print-btn">🖨️ Cetak Struk</button>
      `
    });

    const payBtn = document.getElementById('detail-pay-btn');
    if (payBtn) {
      payBtn.onclick = () => {
        closeModal();
        openMarkPaidModal(order);
      };
    }

    document.getElementById('detail-print-btn').onclick = () => printOrderReceipt(order);
  }

  function printOrderReceipt(order) {
    const area = document.getElementById('print-receipt-area');
    if (!area) return;
    const vMeta = getVehicleMeta(order.jenis_kendaraan);
    const items = order.item_order || [];

    area.innerHTML = `
      <div class="receipt-center">
        <div style="font-size:16px;font-weight:800;">${escapeHtml(cfg.businessName || 'Kilau Cuci Mobil')}</div>
        <div>${escapeHtml(cfg.businessAddress || '')}</div>
        <div>${escapeHtml(cfg.businessPhone || '')}</div>
        <hr class="receipt-hr" />
        <div>NOMOR ANTREAN</div>
        <div class="receipt-queue">#${order.nomor_antrean}</div>
        <div style="font-size:15px;font-weight:700;">${escapeHtml(order.plat_nomor)} (${vMeta.shortLabel})</div>
      </div>
      <hr class="receipt-hr" />
      <div class="receipt-row"><span>Tanggal</span><span>${formatDateDDMMYYYY(order.tanggal)} ${formatTime24(order.created_at)}</span></div>
      ${order.nama_pelanggan ? `<div class="receipt-row"><span>Pelanggan</span><span>${escapeHtml(order.nama_pelanggan)}</span></div>` : ''}
      <hr class="receipt-hr" />
      ${items
        .map(
          (it) => `<div class="receipt-row"><span>${escapeHtml(it.nama_layanan)}</span><span>${formatRupiah(it.harga)}</span></div>`
        )
        .join('')}
      <hr class="receipt-hr" />
      <div class="receipt-row" style="font-size:14px;font-weight:800;">
        <span>TOTAL</span>
        <span>${formatRupiah(order.total)}</span>
      </div>
      <div class="receipt-row">
        <span>Pembayaran</span>
        <span>${order.status_bayar === 'lunas' ? `LUNAS (${getMethodLabel(order.metode_bayar)})` : 'BELUM DIBAYAR'}</span>
      </div>
      <hr class="receipt-hr" />
      <div class="receipt-center" style="white-space:pre-line;font-size:11px;">
        ${escapeHtml(cfg.receiptFooter || '')}
      </div>
    `;

    window.print();
  }

  // ===========================================================================
  // AUTHENTICATION & BOOTSTRAP
  // ===========================================================================

  function showAuthenticatedShell(session) {
    state.session = session;
    document.getElementById('login-screen').classList.add('hidden');
    document.getElementById('app-shell').classList.remove('hidden');

    const rawEmail = session?.user?.email || 'Kasir';
    const domainSuffix = '@' + (cfg.defaultLoginDomain || 'kilau.local');
    const displayUser = rawEmail.endsWith(domainSuffix)
      ? rawEmail.slice(0, -domainSuffix.length)
      : rawEmail;
    document.getElementById('user-email-label').textContent = displayUser;
    document.getElementById('mobile-user-email').textContent = displayUser;

    refreshData();
    startSync();
  }

  function showLoginScreen() {
    state.session = null;
    stopSync();
    document.getElementById('app-shell').classList.add('hidden');
    document.getElementById('login-screen').classList.remove('hidden');
  }

  function bindGlobalEvents() {
    // Login form
    const loginForm = document.getElementById('login-form');
    const loginErr = document.getElementById('login-error');
    const loginBtn = document.getElementById('login-submit-btn');

    loginForm.onsubmit = async (e) => {
      e.preventDefault();
      loginErr.classList.add('hidden');
      const rawIdentifier = document.getElementById('login-email').value.trim();
      const password = document.getElementById('login-password').value;

      if (!rawIdentifier || !password) {
        loginErr.textContent = 'Username/email dan kata sandi wajib diisi.';
        loginErr.classList.remove('hidden');
        return;
      }

      if (/\s/.test(rawIdentifier)) {
        loginErr.textContent = 'Username atau email tidak boleh mengandung spasi.';
        loginErr.classList.remove('hidden');
        return;
      }

      const defaultDomain = cfg.defaultLoginDomain || 'kilau.local';
      const email = rawIdentifier.includes('@')
        ? rawIdentifier
        : `${rawIdentifier.toLowerCase()}@${defaultDomain}`;

      loginBtn.disabled = true;
      loginBtn.textContent = 'Memeriksa akun...';
      try {
        const { session } = await window.DB.signIn(email, password);
        if (session) {
          showAuthenticatedShell(session);
        }
      } catch (err) {
        loginErr.textContent = window.DB.formatError(err);
        loginErr.classList.remove('hidden');
      } finally {
        loginBtn.disabled = false;
        loginBtn.textContent = 'Masuk ke Kasir';
      }
    };

    // Toggle visibility password
    document.getElementById('toggle-password-btn').onclick = () => {
      const pwd = document.getElementById('login-password');
      pwd.type = pwd.type === 'password' ? 'text' : 'password';
    };

    // Navigation clicks
    document.querySelectorAll('[data-nav]').forEach((btn) => {
      btn.onclick = () => navigateTo(btn.getAttribute('data-nav'));
    });

    // Mobile "Lainnya" sheet
    const sheetBackdrop = document.getElementById('more-sheet-backdrop');
    document.getElementById('mobile-more-btn').onclick = () => {
      sheetBackdrop.classList.remove('hidden');
    };
    document.getElementById('close-more-sheet').onclick = () => {
      sheetBackdrop.classList.add('hidden');
    };
    sheetBackdrop.onclick = (e) => {
      if (e.target === sheetBackdrop) sheetBackdrop.classList.add('hidden');
    };

    // Modal close
    document.getElementById('modal-close-btn').onclick = closeModal;
    document.getElementById('modal-backdrop').onclick = (e) => {
      if (e.target.id === 'modal-backdrop') closeModal();
    };

    // Theme toggles
    document.getElementById('theme-toggle-btn').onclick = toggleTheme;
    document.getElementById('mobile-theme-btn').onclick = toggleTheme;
    document.getElementById('login-theme-toggle').onclick = toggleTheme;

    // Manual mobile refresh
    document.getElementById('mobile-refresh-btn').onclick = () => {
      refreshData({ silent: true });
      showToast('Data disegarkan.', 'success');
    };

    // Logout
    const doLogout = async () => {
      try {
        await window.DB.signOut();
        showLoginScreen();
        showToast('Anda telah keluar.', 'success');
      } catch (err) {
        showToast(window.DB.formatError(err), 'error');
      }
    };
    document.getElementById('logout-btn').onclick = doLogout;
    document.getElementById('mobile-logout-btn').onclick = doLogout;

    // Live clock update on dashboard every 30s
    clockTimer = setInterval(() => {
      const clockEl = document.getElementById('live-clock-24');
      if (clockEl) clockEl.textContent = formatTime24(new Date());
    }, 30000);
  }

  async function init() {
    applyBrandConfig();
    applyTheme(localStorage.getItem('kilau_theme') || 'light');
    bindGlobalEvents();

    if (!window.DB.isConfigured()) {
      const loginErr = document.getElementById('login-error');
      loginErr.textContent = 'Project URL dan Publishable Key Supabase belum diatur di js/config.js.';
      loginErr.classList.remove('hidden');
      return;
    }

    try {
      const session = await window.DB.getSession();
      if (session) {
        showAuthenticatedShell(session);
      } else {
        showLoginScreen();
      }

      window.DB.onAuthStateChange((event, sessionObj) => {
        if (event === 'SIGNED_OUT' || !sessionObj) {
          showLoginScreen();
        } else if (event === 'SIGNED_IN' && !state.session) {
          showAuthenticatedShell(sessionObj);
        }
      });
    } catch (err) {
      const loginErr = document.getElementById('login-error');
      loginErr.textContent = window.DB.formatError(err);
      loginErr.classList.remove('hidden');
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();
