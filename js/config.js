/**
 * Konfigurasi Aplikasi Kasir "Kilau Cuci Mobil"
 * Ubah nama usaha, tagline, logo, dan kredensial Supabase di file ini.
 * PENTING: Hanya gunakan Project URL dan publishable (anon) key.
 * JANGAN PERNAH menaruh service_role key di kode frontend!
 */
window.APP_CONFIG = {
  businessName: 'Kilau Cuci Mobil',
  businessTagline: 'Bersih Cepat, Kilap Maksimal',
  businessAddress: 'Jl. Raya Merdeka No. 88',
  businessPhone: '0812-3456-7890',

  // Logo SVG inline — mudah diganti dengan ikon/gambar logo usaha Anda
  logoSvg: `
    <svg viewBox="0 0 40 40" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <rect width="40" height="40" rx="12" fill="url(#kilauGrad)" />
      <path d="M20 8C20 8 11.5 17.8 11.5 23.8C11.5 28.5 15.3 32 20 32C24.7 32 28.5 28.5 28.5 23.8C28.5 17.8 20 8 20 8Z" fill="white" fill-opacity="0.95"/>
      <path d="M16.2 24.5C16.2 26.7 17.8 28.4 20 28.4" stroke="#14B8C4" stroke-width="2.2" stroke-linecap="round"/>
      <circle cx="29.5" cy="11.5" r="2" fill="#FEF3DC"/>
      <circle cx="32.5" cy="15.5" r="1.2" fill="#FEF3DC"/>
      <defs>
        <linearGradient id="kilauGrad" x1="0" y1="0" x2="40" y2="40" gradientUnits="userSpaceOnUse">
          <stop stop-color="#1E6FE8"/>
          <stop offset="1" stop-color="#14B8C4"/>
        </linearGradient>
      </defs>
    </svg>
  `,

  receiptFooter:
    'Terima kasih telah mencuci di Kilau Cuci Mobil!\nPeriksa kembali barang bawaan Anda sebelum meninggalkan lokasi.',

  // Ganti nilai di bawah dengan Project URL dan Publishable (Anon) Key dari Supabase Dashboard
  // Contoh placeholder:
  // supabaseUrl: 'https://PROJECT_ID_ANDA.supabase.co',
  // supabaseAnonKey: 'sb_publishable_xxx_atau_anon_jwt_anda',
  supabaseUrl: 'https://halpkcmruaaiyebkmnnn.supabase.co',
  supabaseAnonKey: 'sb_publishable_Kt3GCGSuu2W-ewwBBIds0w_6nCWTg9-',

  // Cadangan auto-refresh (ms) selain Supabase Realtime
  refreshIntervalMs: 15000,

  // Domain internal untuk login pakai username singkat (tanpa ketik @email)
  // Contoh: kasir ketik "budi" -> otomatis login sebagai "budi@kilau.local"
  defaultLoginDomain: 'kilau.local',

  // Zona waktu lokal usaha
  timezone: 'Asia/Jakarta'
};
