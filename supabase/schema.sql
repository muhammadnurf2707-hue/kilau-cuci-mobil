-- =============================================================================
-- SKEMA DATABASE SUPABASE (POSTGRESQL) - KILAU CUCI MOBIL
-- Jalankan seluruh skrip ini di SQL Editor pada Dashboard Supabase Anda.
-- =============================================================================

-- Ekstensi UUID (biasanya sudah aktif di Supabase)
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- =============================================================================
-- 1. TABEL MASTER LAYANAN & HARGA
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.layanan (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    nama TEXT NOT NULL,
    deskripsi TEXT DEFAULT '',
    durasi_menit INTEGER NOT NULL DEFAULT 30 CHECK (durasi_menit > 0),
    aktif BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.harga_layanan (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    layanan_id UUID NOT NULL REFERENCES public.layanan(id) ON DELETE CASCADE,
    jenis_kendaraan TEXT NOT NULL CHECK (
        jenis_kendaraan IN ('motor', 'mobil_kecil', 'mobil_sedang', 'mobil_besar')
    ),
    harga NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (harga >= 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (layanan_id, jenis_kendaraan)
);

-- =============================================================================
-- 2. TABEL TRANSAKSI ORDER & ITEM ORDER
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.order_cuci (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    nomor_antrean INTEGER NOT NULL CHECK (nomor_antrean >= 1),
    tanggal DATE NOT NULL DEFAULT ((NOW() AT TIME ZONE 'Asia/Jakarta')::DATE),
    plat_nomor TEXT NOT NULL,
    jenis_kendaraan TEXT NOT NULL CHECK (
        jenis_kendaraan IN ('motor', 'mobil_kecil', 'mobil_sedang', 'mobil_besar')
    ),
    nama_pelanggan TEXT,
    telepon TEXT,
    status_pengerjaan TEXT NOT NULL DEFAULT 'menunggu' CHECK (
        status_pengerjaan IN ('menunggu', 'dicuci', 'selesai', 'diambil')
    ),
    status_bayar TEXT NOT NULL DEFAULT 'belum' CHECK (
        status_bayar IN ('belum', 'lunas')
    ),
    metode_bayar TEXT CHECK (
        metode_bayar IS NULL OR metode_bayar IN ('tunai', 'qris', 'transfer')
    ),
    total NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (total >= 0),
    waktu_dibayar TIMESTAMPTZ,
    catatan TEXT DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT order_cuci_tanggal_antrean_unique UNIQUE (tanggal, nomor_antrean)
);

CREATE INDEX IF NOT EXISTS idx_order_cuci_tanggal ON public.order_cuci (tanggal DESC);
CREATE INDEX IF NOT EXISTS idx_order_cuci_status ON public.order_cuci (status_pengerjaan, status_bayar);
CREATE INDEX IF NOT EXISTS idx_order_cuci_plat ON public.order_cuci (plat_nomor);

CREATE TABLE IF NOT EXISTS public.item_order (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id UUID NOT NULL REFERENCES public.order_cuci(id) ON DELETE CASCADE,
    layanan_id UUID REFERENCES public.layanan(id) ON DELETE SET NULL,
    nama_layanan TEXT NOT NULL,
    harga NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (harga >= 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_item_order_order_id ON public.item_order (order_id);

-- =============================================================================
-- 3. TABEL PERALATAN & BAHAN HABIS PAKAI
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.peralatan (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    nama TEXT NOT NULL,
    tipe TEXT NOT NULL DEFAULT 'alat' CHECK (tipe IN ('alat', 'bahan')),
    jumlah NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (jumlah >= 0),
    satuan TEXT NOT NULL DEFAULT 'unit',
    batas_stok_minimum NUMERIC(12, 2) NOT NULL DEFAULT 1 CHECK (batas_stok_minimum >= 0),
    kondisi TEXT NOT NULL DEFAULT 'baik' CHECK (kondisi IN ('baik', 'perlu_servis', 'rusak')),
    tanggal_perawatan_terakhir DATE,
    catatan TEXT DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- =============================================================================
-- 4. TABEL MODAL AWAL & RINCIAN PENGGUNAAN MODAL
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.modal_awal (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    jumlah_modal NUMERIC(12, 2) NOT NULL CHECK (jumlah_modal >= 0),
    tanggal DATE NOT NULL DEFAULT ((NOW() AT TIME ZONE 'Asia/Jakarta')::DATE),
    sumber_modal TEXT NOT NULL DEFAULT 'Modal Pemilik',
    catatan TEXT DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.rincian_modal (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    modal_awal_id UUID REFERENCES public.modal_awal(id) ON DELETE SET NULL,
    keperluan TEXT NOT NULL,
    jumlah NUMERIC(12, 2) NOT NULL CHECK (jumlah >= 0),
    tanggal DATE NOT NULL DEFAULT ((NOW() AT TIME ZONE 'Asia/Jakarta')::DATE),
    catatan TEXT DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- =============================================================================
-- 5. FUNGSI & TRIGGER OTOMATIS
-- =============================================================================

-- Trigger updated_at otomatis
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_layanan_updated_at ON public.layanan;
CREATE TRIGGER trg_layanan_updated_at
    BEFORE UPDATE ON public.layanan
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_harga_layanan_updated_at ON public.harga_layanan;
CREATE TRIGGER trg_harga_layanan_updated_at
    BEFORE UPDATE ON public.harga_layanan
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_order_cuci_updated_at ON public.order_cuci;
CREATE TRIGGER trg_order_cuci_updated_at
    BEFORE UPDATE ON public.order_cuci
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_peralatan_updated_at ON public.peralatan;
CREATE TRIGGER trg_peralatan_updated_at
    BEFORE UPDATE ON public.peralatan
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Trigger nomor antrean harian otomatis mulai dari 1 per tanggal
CREATE OR REPLACE FUNCTION public.assign_nomor_antrean()
RETURNS TRIGGER AS $$
DECLARE
    next_num INTEGER;
BEGIN
    IF NEW.tanggal IS NULL THEN
        NEW.tanggal := (NOW() AT TIME ZONE 'Asia/Jakarta')::DATE;
    END IF;

    -- Kunci advisory per tanggal agar nomor antrean tidak bentrok jika ada 2 kasir bersamaan
    PERFORM pg_advisory_xact_lock(hashtext('antrean_' || NEW.tanggal::TEXT));

    IF NEW.nomor_antrean IS NULL OR NEW.nomor_antrean <= 0 THEN
        SELECT COALESCE(MAX(nomor_antrean), 0) + 1
        INTO next_num
        FROM public.order_cuci
        WHERE tanggal = NEW.tanggal;

        NEW.nomor_antrean := next_num;
    END IF;

    NEW.plat_nomor := UPPER(TRIM(NEW.plat_nomor));
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_order_cuci_assign_antrean ON public.order_cuci;
CREATE TRIGGER trg_order_cuci_assign_antrean
    BEFORE INSERT ON public.order_cuci
    FOR EACH ROW EXECUTE FUNCTION public.assign_nomor_antrean();

-- Trigger hitung ulang total order_cuci dari item_order
CREATE OR REPLACE FUNCTION public.recalculate_order_total()
RETURNS TRIGGER AS $$
DECLARE
    target_order_id UUID;
BEGIN
    target_order_id := COALESCE(NEW.order_id, OLD.order_id);

    UPDATE public.order_cuci
    SET total = COALESCE((
        SELECT SUM(harga)
        FROM public.item_order
        WHERE order_id = target_order_id
    ), 0)
    WHERE id = target_order_id;

    RETURN COALESCE(NEW, OLD);
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_item_order_recalc_total ON public.item_order;
CREATE TRIGGER trg_item_order_recalc_total
    AFTER INSERT OR UPDATE OR DELETE ON public.item_order
    FOR EACH ROW EXECUTE FUNCTION public.recalculate_order_total();

-- =============================================================================
-- 6. ROW LEVEL SECURITY (RLS) & GRANT
-- Hanya pengguna yang sudah login (authenticated) boleh membaca dan menulis.
-- =============================================================================

ALTER TABLE public.layanan ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.harga_layanan ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_cuci ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.item_order ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.peralatan ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.modal_awal ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rincian_modal ENABLE ROW LEVEL SECURITY;

-- Hapus policy lama jika skrip dijalankan ulang
DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY[
        'layanan', 'harga_layanan', 'order_cuci', 'item_order',
        'peralatan', 'modal_awal', 'rincian_modal'
    ]
    LOOP
        EXECUTE format('DROP POLICY IF EXISTS "authenticated_full_access" ON public.%I;', tbl);
        EXECUTE format(
            'CREATE POLICY "authenticated_full_access" ON public.%I
             FOR ALL TO authenticated
             USING (true)
             WITH CHECK (true);',
            tbl
        );
    END LOOP;
END $$;

-- Pastikan hak akses (GRANT) diberikan ke role authenticated
GRANT USAGE ON SCHEMA public TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated;

-- Cabut akses anon terhadap tabel bisnis agar tidak bocor tanpa login
REVOKE ALL ON public.layanan FROM anon;
REVOKE ALL ON public.harga_layanan FROM anon;
REVOKE ALL ON public.order_cuci FROM anon;
REVOKE ALL ON public.item_order FROM anon;
REVOKE ALL ON public.peralatan FROM anon;
REVOKE ALL ON public.modal_awal FROM anon;
REVOKE ALL ON public.rincian_modal FROM anon;

-- Aktifkan Supabase Realtime pada tabel operasional
DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY[
        'order_cuci', 'item_order', 'peralatan',
        'layanan', 'harga_layanan', 'modal_awal', 'rincian_modal'
    ]
    LOOP
        IF NOT EXISTS (
            SELECT 1
            FROM pg_publication_tables
            WHERE pubname = 'supabase_realtime'
              AND schemaname = 'public'
              AND tablename = tbl
        ) THEN
            EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I;', tbl);
        END IF;
    END LOOP;
END $$;

-- =============================================================================
-- 7. DATA CONTOH (SEED DATA)
-- Aman dijalankan sekali saat inisialisasi awal.
-- =============================================================================

DO $$
DECLARE
    v_reguler UUID;
    v_premium UUID;
    v_detailing UUID;
    v_interior UUID;
    v_wax UUID;
    v_motor UUID;

    v_today DATE := (NOW() AT TIME ZONE 'Asia/Jakarta')::DATE;
    v_ord UUID;
    v_modal UUID;
BEGIN
    -- Hanya isi data contoh jika tabel layanan masih kosong
    IF NOT EXISTS (SELECT 1 FROM public.layanan) THEN
        INSERT INTO public.layanan (nama, deskripsi, durasi_menit, aktif)
        VALUES ('Cuci Reguler', 'Cuci bodi salju, semir ban, dan vacuum ringan kabin.', 30, TRUE)
        RETURNING id INTO v_reguler;

        INSERT INTO public.layanan (nama, deskripsi, durasi_menit, aktif)
        VALUES ('Cuci Premium', 'Cuci salju menyeluruh, kolong, ruang mesin ringan, vacuum & wax kilap.', 45, TRUE)
        RETURNING id INTO v_premium;

        INSERT INTO public.layanan (nama, deskripsi, durasi_menit, aktif)
        VALUES ('Cuci Salon/Detailing', 'Pembersihan mendalam eksterior, jamur kaca, kerak emblem, dan proteksi cat.', 120, TRUE)
        RETURNING id INTO v_detailing;

        INSERT INTO public.layanan (nama, deskripsi, durasi_menit, aktif)
        VALUES ('Cuci Interior', 'Deep cleaning jok, plafon, karpet dasar, dan sterilisasi kabin.', 60, TRUE)
        RETURNING id INTO v_interior;

        INSERT INTO public.layanan (nama, deskripsi, durasi_menit, aktif)
        VALUES ('Wax/Poles', 'Poles bodi untuk menghilangkan baret halus dan memberi efek daun talas.', 50, TRUE)
        RETURNING id INTO v_wax;

        INSERT INTO public.layanan (nama, deskripsi, durasi_menit, aktif)
        VALUES ('Cuci Motor', 'Cuci bersih bodi, rantai/CVT area luar, pengeringan angin, dan semir ban.', 20, TRUE)
        RETURNING id INTO v_motor;

        -- Harga per jenis kendaraan (motor, mobil_kecil, mobil_sedang, mobil_besar)
        INSERT INTO public.harga_layanan (layanan_id, jenis_kendaraan, harga) VALUES
            (v_reguler, 'motor', 18000),
            (v_reguler, 'mobil_kecil', 45000),
            (v_reguler, 'mobil_sedang', 55000),
            (v_reguler, 'mobil_besar', 65000),

            (v_premium, 'motor', 28000),
            (v_premium, 'mobil_kecil', 70000),
            (v_premium, 'mobil_sedang', 85000),
            (v_premium, 'mobil_besar', 100000),

            (v_detailing, 'motor', 95000),
            (v_detailing, 'mobil_kecil', 350000),
            (v_detailing, 'mobil_sedang', 450000),
            (v_detailing, 'mobil_besar', 550000),

            (v_interior, 'motor', 25000),
            (v_interior, 'mobil_kecil', 150000),
            (v_interior, 'mobil_sedang', 185000),
            (v_interior, 'mobil_besar', 225000),

            (v_wax, 'motor', 35000),
            (v_wax, 'mobil_kecil', 110000),
            (v_wax, 'mobil_sedang', 135000),
            (v_wax, 'mobil_besar', 165000),

            (v_motor, 'motor', 15000),
            (v_motor, 'mobil_kecil', 40000),
            (v_motor, 'mobil_sedang', 50000),
            (v_motor, 'mobil_besar', 60000);

        -- Data order contoh 6 hari ke belakang (untuk grafik 7 hari & perbandingan kemarin)
        INSERT INTO public.order_cuci (tanggal, plat_nomor, jenis_kendaraan, nama_pelanggan, status_pengerjaan, status_bayar, metode_bayar, waktu_dibayar, created_at)
        VALUES (v_today - 5, 'B 1240 KCM', 'mobil_kecil', 'Andi Pratama', 'diambil', 'lunas', 'qris', (v_today - 5) + TIME '10:30', (v_today - 5) + TIME '09:45')
        RETURNING id INTO v_ord;
        INSERT INTO public.item_order (order_id, layanan_id, nama_layanan, harga) VALUES (v_ord, v_premium, 'Cuci Premium', 70000);

        INSERT INTO public.order_cuci (tanggal, plat_nomor, jenis_kendaraan, nama_pelanggan, status_pengerjaan, status_bayar, metode_bayar, waktu_dibayar, created_at)
        VALUES (v_today - 4, 'B 8821 ZXA', 'mobil_sedang', 'Budi Santoso', 'diambil', 'lunas', 'tunai', (v_today - 4) + TIME '14:10', (v_today - 4) + TIME '13:15')
        RETURNING id INTO v_ord;
        INSERT INTO public.item_order (order_id, layanan_id, nama_layanan, harga) VALUES (v_ord, v_reguler, 'Cuci Reguler', 55000), (v_ord, v_wax, 'Wax/Poles', 135000);

        INSERT INTO public.order_cuci (tanggal, plat_nomor, jenis_kendaraan, nama_pelanggan, status_pengerjaan, status_bayar, metode_bayar, waktu_dibayar, created_at)
        VALUES (v_today - 3, 'D 4512 ABC', 'mobil_besar', 'Ibu Siska', 'diambil', 'lunas', 'transfer', (v_today - 3) + TIME '16:20', (v_today - 3) + TIME '14:00')
        RETURNING id INTO v_ord;
        INSERT INTO public.item_order (order_id, layanan_id, nama_layanan, harga) VALUES (v_ord, v_detailing, 'Cuci Salon/Detailing', 550000);

        INSERT INTO public.order_cuci (tanggal, plat_nomor, jenis_kendaraan, nama_pelanggan, status_pengerjaan, status_bayar, metode_bayar, waktu_dibayar, created_at)
        VALUES (v_today - 2, 'B 3319 RFT', 'motor', 'Rizky', 'diambil', 'lunas', 'tunai', (v_today - 2) + TIME '11:20', (v_today - 2) + TIME '10:55')
        RETURNING id INTO v_ord;
        INSERT INTO public.item_order (order_id, layanan_id, nama_layanan, harga) VALUES (v_ord, v_motor, 'Cuci Motor', 15000);

        -- Kemarin (2 order lunas, 1 belum dibayar)
        INSERT INTO public.order_cuci (tanggal, plat_nomor, jenis_kendaraan, nama_pelanggan, telepon, status_pengerjaan, status_bayar, metode_bayar, waktu_dibayar, created_at)
        VALUES (v_today - 1, 'B 1902 UYT', 'mobil_sedang', 'Pak Hendra', '081234567890', 'diambil', 'lunas', 'qris', (v_today - 1) + TIME '11:45', (v_today - 1) + TIME '10:40')
        RETURNING id INTO v_ord;
        INSERT INTO public.item_order (order_id, layanan_id, nama_layanan, harga) VALUES (v_ord, v_premium, 'Cuci Premium', 85000);

        INSERT INTO public.order_cuci (tanggal, plat_nomor, jenis_kendaraan, nama_pelanggan, status_pengerjaan, status_bayar, metode_bayar, waktu_dibayar, created_at)
        VALUES (v_today - 1, 'B 2104 GHI', 'mobil_kecil', 'Dina Marlina', 'diambil', 'lunas', 'tunai', (v_today - 1) + TIME '15:10', (v_today - 1) + TIME '14:20')
        RETURNING id INTO v_ord;
        INSERT INTO public.item_order (order_id, layanan_id, nama_layanan, harga) VALUES (v_ord, v_reguler, 'Cuci Reguler', 45000), (v_ord, v_interior, 'Cuci Interior', 150000);

        INSERT INTO public.order_cuci (tanggal, plat_nomor, jenis_kendaraan, nama_pelanggan, telepon, status_pengerjaan, status_bayar, metode_bayar, catatan, created_at)
        VALUES (v_today - 1, 'B 7741 KLM', 'mobil_besar', 'Arman Jaya', '081398765432', 'selesai', 'belum', NULL, 'Langganan bayar besok pagi', (v_today - 1) + TIME '17:05')
        RETURNING id INTO v_ord;
        INSERT INTO public.item_order (order_id, layanan_id, nama_layanan, harga) VALUES (v_ord, v_premium, 'Cuci Premium', 100000);

        -- Hari ini (beragam status antrean & pembayaran)
        INSERT INTO public.order_cuci (tanggal, plat_nomor, jenis_kendaraan, nama_pelanggan, status_pengerjaan, status_bayar, metode_bayar, waktu_dibayar, created_at)
        VALUES (v_today, 'B 1028 PQR', 'mobil_sedang', 'Fajar Nugroho', 'diambil', 'lunas', 'qris', NOW() - INTERVAL '90 minutes', NOW() - INTERVAL '150 minutes')
        RETURNING id INTO v_ord;
        INSERT INTO public.item_order (order_id, layanan_id, nama_layanan, harga) VALUES (v_ord, v_premium, 'Cuci Premium', 85000);

        INSERT INTO public.order_cuci (tanggal, plat_nomor, jenis_kendaraan, nama_pelanggan, telepon, status_pengerjaan, status_bayar, metode_bayar, waktu_dibayar, created_at)
        VALUES (v_today, 'B 5590 TUV', 'mobil_kecil', 'Nadia Putri', '085611223344', 'selesai', 'lunas', 'tunai', NOW() - INTERVAL '35 minutes', NOW() - INTERVAL '80 minutes')
        RETURNING id INTO v_ord;
        INSERT INTO public.item_order (order_id, layanan_id, nama_layanan, harga) VALUES (v_ord, v_reguler, 'Cuci Reguler', 45000), (v_ord, v_wax, 'Wax/Poles', 110000);

        INSERT INTO public.order_cuci (tanggal, plat_nomor, jenis_kendaraan, nama_pelanggan, status_pengerjaan, status_bayar, metode_bayar, catatan, created_at)
        VALUES (v_today, 'B 2489 WXY', 'mobil_besar', 'Pak Wahyu', 'dicuci', 'belum', NULL, 'Fokus bagian velg & kolong', NOW() - INTERVAL '25 minutes')
        RETURNING id INTO v_ord;
        INSERT INTO public.item_order (order_id, layanan_id, nama_layanan, harga) VALUES (v_ord, v_premium, 'Cuci Premium', 100000);

        INSERT INTO public.order_cuci (tanggal, plat_nomor, jenis_kendaraan, nama_pelanggan, status_pengerjaan, status_bayar, metode_bayar, created_at)
        VALUES (v_today, 'B 4412 MNO', 'motor', 'Gilang', 'menunggu', 'belum', NULL, NOW() - INTERVAL '10 minutes')
        RETURNING id INTO v_ord;
        INSERT INTO public.item_order (order_id, layanan_id, nama_layanan, harga) VALUES (v_ord, v_motor, 'Cuci Motor', 15000);
    END IF;

    -- Data contoh Peralatan & Bahan Habis Pakai
    IF NOT EXISTS (SELECT 1 FROM public.peralatan) THEN
        INSERT INTO public.peralatan (nama, tipe, jumlah, satuan, batas_stok_minimum, kondisi, tanggal_perawatan_terakhir, catatan) VALUES
            ('Mesin Jet Cleaner 150 Bar', 'alat', 2, 'unit', 1, 'baik', v_today - 14, 'Selang utama baru diganti bulan lalu'),
            ('Kompresor Angin 2 HP', 'alat', 1, 'unit', 1, 'perlu_servis', v_today - 45, 'Perlu kuras tangki angin & ganti oli kompresor'),
            ('Vacuum Cleaner Wet & Dry', 'alat', 2, 'unit', 1, 'baik', v_today - 10, 'Filter HEPA dibersihkan rutin mingguan'),
            ('Sampo Salju pH Netral', 'bahan', 4, 'liter', 5, 'baik', NULL, 'Stok menipis, segera pesan ulang 1 jerigen 20L'),
            ('Wax Carnauba Cair', 'bahan', 8, 'botol', 3, 'baik', NULL, 'Untuk layanan Cuci Premium & Wax/Poles'),
            ('Lap Kanebo Sintetis', 'bahan', 3, 'pcs', 5, 'baik', NULL, 'Beberapa sudah mulai getas, siapkan stok baru'),
            ('Lap Microfiber 40x40cm', 'bahan', 16, 'pcs', 6, 'baik', NULL, 'Dipisahkan warna biru untuk bodi & kuning untuk interior'),
            ('Semir Ban Silikon', 'bahan', 6, 'liter', 3, 'baik', NULL, 'Pemakaian hemat per kendaraan');
    END IF;

    -- Data contoh Modal Awal & Rincian Modal
    IF NOT EXISTS (SELECT 1 FROM public.modal_awal) THEN
        INSERT INTO public.modal_awal (jumlah_modal, tanggal, sumber_modal, catatan)
        VALUES (35000000, v_today - 30, 'Tabungan Pribadi & Mitra', 'Modal pembukaan cabang pertama Kilau Cuci Mobil')
        RETURNING id INTO v_modal;

        INSERT INTO public.rincian_modal (modal_awal_id, keperluan, jumlah, tanggal, catatan) VALUES
            (v_modal, 'Beli 2 Mesin Jet Cleaner & Kompresor', 9800000, v_today - 29, 'Garansi resmi 1 tahun'),
            (v_modal, 'Sewa Lahan & Lapak 3 Bulan', 12000000, v_today - 28, 'Termasuk akses air sumur bor'),
            (v_modal, 'Pembuatan Kanopi & Saluran Air', 6500000, v_today - 25, 'Baja ringan 2 slot cuci'),
            (v_modal, 'Stok Awal Sampo, Wax, Kanebo & Vacuum', 2450000, v_today - 22, 'Paket perlengkapan awal');
    END IF;
END $$;
