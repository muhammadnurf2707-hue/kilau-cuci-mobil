# Kilau Cuci Mobil — Aplikasi Kasir & Antrean

Aplikasi web sistem kasir (*Point of Sale*) dan operasional lapangan untuk usaha jasa cuci mobil **"Kilau Cuci Mobil"**. Dirancang cepat, responsif, dan ramah jari (*touch target* minimal `44px`) untuk kasir yang bekerja menggunakan HP, tablet, atau laptop.

## Fitur Utama
1. **Beranda (Dashboard)**: 4 kartu metrik utama (Kendaraan Hari Ini, Dalam Antrean, Pendapatan Lunas Hari Ini, dan Belum Dibayar yang dapat diketuk), perbandingan dengan hari kemarin, grafik pendapatan 7 hari terakhir (Chart.js), layanan terlaris hari ini, dan 5 order terbaru.
2. **Antrean**: Papan 4 kolom (`Menunggu`, `Sedang Dicuci`, `Selesai`, `Diambil`) di desktop/tablet dan tab geser di HP. Pindah status dengan satu ketukan tombol (`Mulai Cuci`, `Selesai`, `Serahkan`), lengkap dengan lingkaran nomor antrean, kotak plat nomor, durasi tunggu, dan status pembayaran.
3. **Order Baru**: Form cepat 3 langkah — (1) plat nomor & tombol besar jenis kendaraan, (2) kartu layanan multi-pilih dengan harga otomatis sesuai kendaraan, (3) data pelanggan opsional & metode bayar (`Tunai`, `QRIS`, `Transfer`, atau `Bayar Nanti`). Dilengkapi bilah total tetap di bawah layar, popup nomor antrean besar, dan cetak struk kasir.
4. **Layanan & Harga**: Kelola nama layanan, deskripsi, durasi, status aktif/nonaktif, dan harga untuk 4 jenis kendaraan (`Motor`, `Mobil Kecil`, `Mobil Sedang/SUV`, `Mobil Besar/Minibus`).
5. **Belum Dibayar**: Daftar tunggakan dengan lama tunggakan, pencarian plat/nama, dan tombol cepat `Tandai Lunas`.
6. **Riwayat & Ekspor CSV**: Pencarian, filter tanggal, status, metode bayar, layanan, detail order + cetak ulang struk, serta ekspor ke file `.csv`.
7. **Peralatan Cuci Mobil**: Inventaris alat dan bahan habis pakai dengan peringatan oranye/merah untuk stok menipis atau alat perlu servis/rusak, serta tombol cepat `- Kurangi` dan `+ Tambah` stok.
8. **Modal Awal**: Catat modal awal usaha, rincian penggunaan modal, sisa modal, dan bilah progres balik modal.
9. **Sinkronisasi Real-Time & Mode Gelap**: Menggunakan Supabase Realtime dengan cadangan auto-refresh tiap 15 detik, serta pengalih Mode Terang / Mode Gelap yang tersimpan otomatis.

---

## Cara Setup & Menjalankan

### 1. Menjalankan Skema Database (`supabase/schema.sql`)
1. Buka [Dashboard Supabase](https://supabase.com/dashboard) dan pilih project Anda.
2. Masuk ke menu **SQL Editor** → klik **New query**.
3. Salin seluruh isi file [`supabase/schema.sql`](./supabase/schema.sql) ke editor.
4. Klik **Run** (atau tekan `Ctrl + Enter`).
5. Skrip ini otomatis membuat 7 tabel (`layanan`, `harga_layanan`, `order_cuci`, `item_order`, `peralatan`, `modal_awal`, `rincian_modal`), trigger nomor antrean harian mulai dari `1`, trigger kalkulasi total order, mengaktifkan **Row Level Security (RLS)** khusus user login (`authenticated`), mengaktifkan **Realtime**, dan mengisi data contoh.

### 2. Membuat Akun Login Kasir (Bisa Pakai Username Singkat Tanpa Gmail)
Aplikasi ini mewajibkan login (Supabase Auth) agar data hanya dapat diakses oleh pengguna terdaftar:
1. Di Dashboard Supabase, buka **Authentication** → **Users**.
2. Klik **Add user** → **Create new user**.
3. Masukkan **Email** dan **Password** kasir (pastikan opsi **Auto Confirm User** dicentang agar langsung bisa login):
   - Agar kasir cukup mengetik **username** singkat di halaman login (misalnya `kasir1` atau `budi` tanpa `@gmail.com`), buat email dengan akhiran `@kilau.local` (contoh: `kasir1@kilau.local`).
   - Kasir juga tetap bisa login menggunakan alamat email lengkap jika memakai email biasa.
4. Ulangi jika ingin menambahkan lebih dari satu akun kasir.

### 3. Mengisi Konfigurasi (`js/config.js`)
Buka file [`js/config.js`](./js/config.js) dan sesuaikan:
- `businessName`, `businessTagline`, `businessAddress`, `businessPhone`, dan `logoSvg` bila ingin mengganti nama/logo usaha.
- `supabaseUrl`: Project URL dari **Project Settings → API** (contoh: `https://xxxxx.supabase.co`).
- `supabaseAnonKey`: **Publishable / anon key** dari **Project Settings → API**.
> **Penting:** Jangan pernah menaruh `service_role` key di kode frontend!

### 4. Menjalankan Secara Lokal
Karena tidak memakai *build tool*, Anda cukup menyajikan folder proyek lewat web server statis apa saja:
```bash
npx serve .
```
Lalu buka alamat yang ditampilkan (misal `http://localhost:3000`).

### 5. Deploy ke GitHub Pages
1. Buat repository baru di GitHub dan unggah seluruh file proyek ini (`index.html`, `css/`, `js/`, `supabase/`, `README.md`).
2. Buka **Settings** → **Pages** di repository GitHub Anda.
3. Pada bagian **Build and deployment**, pilih Source: **Deploy from a branch**, pilih branch `main` dan folder `/ (root)`, lalu klik **Save**.
4. Tunggu 1–2 menit hingga GitHub Pages menampilkan URL situs live Anda.
5. *(Opsional)* Di Supabase Dashboard → **Authentication → URL Configuration**, tambahkan URL GitHub Pages Anda ke daftar **Site URL / Redirect URLs**.
