/**
 * Lapisan Akses Database & Realtime (Supabase JS v2)
 */
(function () {
  const cfg = window.APP_CONFIG || {};
  let client = null;

  function isConfigured() {
    return (
      Boolean(cfg.supabaseUrl) &&
      Boolean(cfg.supabaseAnonKey) &&
      !String(cfg.supabaseUrl).includes('PROJECT_ID') &&
      !String(cfg.supabaseAnonKey).includes('PASTE_')
    );
  }

  function getClient() {
    if (client) return client;
    if (!window.supabase || typeof window.supabase.createClient !== 'function') {
      throw new Error('Library @supabase/supabase-js gagal dimuat dari CDN.');
    }
    if (!isConfigured()) {
      throw new Error('Konfigurasi Supabase di js/config.js belum diisi.');
    }
    client = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true
      }
    });
    return client;
  }

  function isMissingSchemaError(err) {
    if (!err) return false;
    const msg = String(err.message || err.details || '').toLowerCase();
    const code = String(err.code || '');
    return (
      code === '42P01' ||
      code === 'PGRST205' ||
      msg.includes('does not exist') ||
      msg.includes('could not find the table') ||
      msg.includes('schema cache')
    );
  }

  function formatError(err) {
    if (!err) return 'Terjadi kesalahan tidak diketahui.';
    if (isMissingSchemaError(err)) {
      return 'Tabel database belum ditemukan. Silakan jalankan file supabase/schema.sql di SQL Editor Supabase terlebih dahulu.';
    }
    const msg = String(err.message || err.error_description || err);
    if (msg.toLowerCase().includes('invalid login credentials')) {
      return 'Username/email atau kata sandi salah.';
    }
    if (msg.toLowerCase().includes('email not confirmed')) {
      return 'Email belum dikonfirmasi. Aktifkan user di Authentication > Users Supabase.';
    }
    return msg;
  }

  async function getSession() {
    const sb = getClient();
    const { data, error } = await sb.auth.getSession();
    if (error) throw error;
    return data.session;
  }

  function onAuthStateChange(callback) {
    const sb = getClient();
    return sb.auth.onAuthStateChange((event, session) => {
      callback(event, session);
    });
  }

  async function signIn(email, password) {
    const sb = getClient();
    const { data, error } = await sb.auth.signInWithPassword({ email, password });
    if (error) throw error;
    return data;
  }

  async function signOut() {
    const sb = getClient();
    const { error } = await sb.auth.signOut();
    if (error) throw error;
  }

  async function loadAllData() {
    const sb = getClient();
    const [layananRes, ordersRes, alatRes, modalRes, rincianRes] = await Promise.all([
      sb.from('layanan').select('*, harga_layanan(*)').order('created_at', { ascending: true }),
      sb
        .from('order_cuci')
        .select('*, item_order(*)')
        .order('tanggal', { ascending: false })
        .order('nomor_antrean', { ascending: false })
        .limit(500),
      sb.from('peralatan').select('*').order('nama', { ascending: true }),
      sb.from('modal_awal').select('*').order('tanggal', { ascending: false }),
      sb.from('rincian_modal').select('*').order('tanggal', { ascending: false })
    ]);

    const errors = [
      layananRes.error,
      ordersRes.error,
      alatRes.error,
      modalRes.error,
      rincianRes.error
    ].filter(Boolean);

    if (errors.length > 0) {
      throw errors[0];
    }

    return {
      layanan: layananRes.data || [],
      orders: ordersRes.data || [],
      peralatan: alatRes.data || [],
      modalAwal: modalRes.data || [],
      rincianModal: rincianRes.data || []
    };
  }

  async function createOrder(orderPayload, items) {
    const sb = getClient();
    const { data: created, error: insertErr } = await sb
      .from('order_cuci')
      .insert(orderPayload)
      .select()
      .single();

    if (insertErr) throw insertErr;

    const itemRows = items.map((item) => ({
      order_id: created.id,
      layanan_id: item.layanan_id,
      nama_layanan: item.nama_layanan,
      harga: item.harga
    }));

    const { error: itemErr } = await sb.from('item_order').insert(itemRows);
    if (itemErr) {
      // Rollback ringan agar tidak meninggalkan order tanpa item
      await sb.from('order_cuci').delete().eq('id', created.id);
      throw itemErr;
    }

    const { data: fullOrder, error: fetchErr } = await sb
      .from('order_cuci')
      .select('*, item_order(*)')
      .eq('id', created.id)
      .single();

    if (fetchErr) throw fetchErr;
    return fullOrder;
  }

  async function updateOrderStatus(orderId, statusPengerjaan) {
    const sb = getClient();
    const { data, error } = await sb
      .from('order_cuci')
      .update({ status_pengerjaan: statusPengerjaan })
      .eq('id', orderId)
      .select('*, item_order(*)')
      .single();
    if (error) throw error;
    return data;
  }

  async function markOrderPaid(orderId, metodeBayar) {
    const sb = getClient();
    const { data, error } = await sb
      .from('order_cuci')
      .update({
        status_bayar: 'lunas',
        metode_bayar: metodeBayar,
        waktu_dibayar: new Date().toISOString()
      })
      .eq('id', orderId)
      .select('*, item_order(*)')
      .single();
    if (error) throw error;
    return data;
  }

  async function saveService(serviceData, priceMap) {
    const sb = getClient();
    let serviceId = serviceData.id;

    if (serviceId) {
      const { error } = await sb
        .from('layanan')
        .update({
          nama: serviceData.nama,
          deskripsi: serviceData.deskripsi || '',
          durasi_menit: Number(serviceData.durasi_menit) || 30,
          aktif: Boolean(serviceData.aktif)
        })
        .eq('id', serviceId);
      if (error) throw error;
    } else {
      const { data, error } = await sb
        .from('layanan')
        .insert({
          nama: serviceData.nama,
          deskripsi: serviceData.deskripsi || '',
          durasi_menit: Number(serviceData.durasi_menit) || 30,
          aktif: serviceData.aktif !== false
        })
        .select()
        .single();
      if (error) throw error;
      serviceId = data.id;
    }

    const priceRows = Object.entries(priceMap).map(([jenis, harga]) => ({
      layanan_id: serviceId,
      jenis_kendaraan: jenis,
      harga: Number(harga) || 0
    }));

    const { error: priceErr } = await sb
      .from('harga_layanan')
      .upsert(priceRows, { onConflict: 'layanan_id,jenis_kendaraan' });
    if (priceErr) throw priceErr;

    return serviceId;
  }

  async function toggleServiceActive(serviceId, aktif) {
    const sb = getClient();
    const { error } = await sb
      .from('layanan')
      .update({ aktif })
      .eq('id', serviceId);
    if (error) throw error;
  }

  async function saveEquipment(item) {
    const sb = getClient();
    const payload = {
      nama: item.nama,
      tipe: item.tipe,
      jumlah: Number(item.jumlah) || 0,
      satuan: item.satuan || 'unit',
      batas_stok_minimum: Number(item.batas_stok_minimum) || 0,
      kondisi: item.kondisi || 'baik',
      tanggal_perawatan_terakhir: item.tanggal_perawatan_terakhir || null,
      catatan: item.catatan || ''
    };

    if (item.id) {
      const { error } = await sb.from('peralatan').update(payload).eq('id', item.id);
      if (error) throw error;
    } else {
      const { error } = await sb.from('peralatan').insert(payload);
      if (error) throw error;
    }
  }

  async function adjustEquipmentStock(id, newJumlah) {
    const sb = getClient();
    const safeVal = Math.max(0, Number(newJumlah) || 0);
    const { error } = await sb
      .from('peralatan')
      .update({ jumlah: safeVal })
      .eq('id', id);
    if (error) throw error;
  }

  async function deleteEquipment(id) {
    const sb = getClient();
    const { error } = await sb.from('peralatan').delete().eq('id', id);
    if (error) throw error;
  }

  async function saveModalAwal(item) {
    const sb = getClient();
    const payload = {
      jumlah_modal: Number(item.jumlah_modal) || 0,
      tanggal: item.tanggal,
      sumber_modal: item.sumber_modal || 'Modal Pemilik',
      catatan: item.catatan || ''
    };
    if (item.id) {
      const { error } = await sb.from('modal_awal').update(payload).eq('id', item.id);
      if (error) throw error;
    } else {
      const { error } = await sb.from('modal_awal').insert(payload);
      if (error) throw error;
    }
  }

  async function deleteModalAwal(id) {
    const sb = getClient();
    const { error } = await sb.from('modal_awal').delete().eq('id', id);
    if (error) throw error;
  }

  async function saveRincianModal(item) {
    const sb = getClient();
    const payload = {
      modal_awal_id: item.modal_awal_id || null,
      keperluan: item.keperluan,
      jumlah: Number(item.jumlah) || 0,
      tanggal: item.tanggal,
      catatan: item.catatan || ''
    };
    if (item.id) {
      const { error } = await sb.from('rincian_modal').update(payload).eq('id', item.id);
      if (error) throw error;
    } else {
      const { error } = await sb.from('rincian_modal').insert(payload);
      if (error) throw error;
    }
  }

  async function deleteRincianModal(id) {
    const sb = getClient();
    const { error } = await sb.from('rincian_modal').delete().eq('id', id);
    if (error) throw error;
  }

  function subscribeRealtime(onDataChange, onStatusChange) {
    const sb = getClient();
    let timer = null;
    const triggerRefresh = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        onDataChange();
      }, 280);
    };

    const channel = sb
      .channel('kilau-live-sync')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'order_cuci' }, triggerRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'item_order' }, triggerRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'peralatan' }, triggerRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'layanan' }, triggerRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'harga_layanan' }, triggerRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'modal_awal' }, triggerRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'rincian_modal' }, triggerRefresh)
      .subscribe((status) => {
        if (typeof onStatusChange === 'function') {
          onStatusChange(status);
        }
      });

    return () => {
      clearTimeout(timer);
      sb.removeChannel(channel);
    };
  }

  window.DB = {
    isConfigured,
    isMissingSchemaError,
    formatError,
    getSession,
    onAuthStateChange,
    signIn,
    signOut,
    loadAllData,
    createOrder,
    updateOrderStatus,
    markOrderPaid,
    saveService,
    toggleServiceActive,
    saveEquipment,
    adjustEquipmentStock,
    deleteEquipment,
    saveModalAwal,
    deleteModalAwal,
    saveRincianModal,
    deleteRincianModal,
    subscribeRealtime
  };
})();
