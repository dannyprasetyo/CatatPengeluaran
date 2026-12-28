# Catat — autentikasi persisten (Cloudflare Workers Free)
Branch `persistent-login` tidak mengubah aplikasi GitHub Pages pada branch `main`.
Worker, frontend dan API menggunakan origin yang sama agar cookie aman berfungsi di PWA.

## Deploy
1. Masuk ke dashboard Cloudflare, pilih Workers & Pages, Create, Import repository GitHub. Batasi akses GitHub pada repository CatatPengeluaran saja. Gunakan branch `persistent-login`, paket Free. Nama Worker: `catat-pengeluaran`.
2. Build command: `node cloudflare/build.mjs`. Deploy command: `npx wrangler@4 deploy`. Wrangler 4.45+ mendukung pembuatan resource D1 otomatis; pastikan binding DB bernama DB dan database catat-sessions ada. Bila auto-provisioning tidak tersedia pada build token, buat database D1 melalui dashboard dan tambahkan ID database pada wrangler.jsonc sebelum deploy.
3. Catat URL Worker HTTPS yang sebenarnya.
4. Di Google Cloud Console buka OAuth client Web Application yang telah dibuat. Tambahkan redirect URI tepat `https://<alamat-worker>/auth/callback`; jangan hapus URI/origin lama. Untuk refresh token yang tidak dibatasi tujuh hari, periksa status OAuth audience; untuk pemakaian pribadi, pindahkan dari Testing ke In production jika memang sesuai dan pemilik memahami layar persetujuan aplikasi belum terverifikasi.
5. Pada Worker Settings > Variables and Secrets, tambahkan:
   - GOOGLE_CLIENT_ID (client ID aplikasi)
   - GOOGLE_CLIENT_SECRET (Secret, langsung dari Google Cloud Console; jangan kirim ke chat atau GitHub)
   - OWNER_EMAIL (Secret, email akun Google pemilik)
   - SPREADSHEET_ID (Secret, ID spreadsheet eksisting)
   - APP_ORIGIN (origin HTTPS Worker, tanpa path)
   - SESSION_ENCRYPTION_KEY (Secret, 32 byte acak kriptografis dalam base64 atau base64url, misalnya hasil `openssl rand -base64 32`; simpan langsung pada secure configuration)
6. Redeploy jika dashboard meminta. Buka URL Worker, masuk dengan Google pemilik. Izinkan akses Google Sheets. Setelah berhasil, uji reload dan buka tab baru, lalu lihat dashboard dan install PWA baru. Apabila spreadsheet berbeda atau schema A10:F10 berubah, login/operasi tulis berhenti secara aman.
7. Jika login gagal, jangan hapus data atau mengubah spreadsheet menjadi publik. Periksa redirect, scopes, OAuth consent, email pemilik dan database binding. Aplikasi lama tetap tersedia.

## Keamanan
OAuth authorization code + state + PKCE; verified email allowlist; opaque 256-bit session cookie HttpOnly/Secure/SameSite=Lax, 90 hari; token AES-GCM encrypted dalam D1, dengan kunci di secrets Worker. Refresh token tidak dikirim ke browser. Endpoint API hanya mengakses spreadsheet yang dikonfigurasi dan hanya setelah autentikasi. Mutasi perlu Origin sesuai dan validasi schema serta data baris. Cookie logout dan record D1 dihapus. Refresh token yang dicabut / kadaluarsa wajib login kembali. Jangan pernah menaruh secret di repository. Sebelum penyimpanan cepat aktif, transaksi tetap di spreadsheet. Sesudah aktif, D1 juga menyimpan data transaksi; akses melalui API berautentikasi dan cookie yang sama. Jangan memberi akses dashboard Cloudflare kepada pihak tak dipercaya.

## Penyimpanan cepat dan sinkronisasi D1
- Setelah deploy, login sebagai Danny. Buat cadangan Google Sheets; pastikan tidak sedang diedit dan kolom H pada tabel Pengeluaran kosong (header baris 10 dan baris data). Pengaturan > Sinkronisasi data > Aktifkan penyimpanan cepat.
- Migrasi menambah header Transaction ID ke H dan UUID unik pada baris yang berisi transaksi, tidak mengubah A:G. D1 mengimpor data lama. Jika aktivasi terganggu setelah H selesai, ulangi dari Pengaturan; schema H yang valid dapat dilanjutkan.
- Tambah/edit/hapus dan baca setelah aktivasi memakai D1, tanpa menunggu Google Sheets. Cron `0 * * * *` mengirim antrean tiap jam; admin bisa Sinkronkan sekarang. Refresh pada header hanya memuat data terbaru D1. Data lama tidak perlu diimpor ulang.
- Jangan edit kolom H, jangan sort sebagian kolom saja (A:G), dan hindari pengeditan langsung spreadsheet saat sinkronisasi berlangsung. Penambahan langsung di dalam tabel terdeteksi pada sinkronisasi; baris baru tanpa ID diberi UUID. Baris aplikasi yang dihapus dikosongkan A:H untuk menghindari pergeseran data lain.
- Konflik pada edit/hapus ditahan. Admin dapat memeriksa Google Sheets dan memilih Gunakan spreadsheet atau Gunakan aplikasi per transaksi. Baris berisi rumus tidak ditimpa; selesaikan melalui Sheets. Kesalahan jaringan menyisakan antrean untuk percobaan berikutnya; ID H mencegah duplikasi saat konfirmasi penulisan hilang.
- Sinkronisasi dan mutasi diserialisasi oleh Durable Object; ketika sinkronisasi aktif, permintaan dapat menunggu. Cron tidak berjalan sebelum aktivasi berhasil. Tidak perlu mengubah OAuth atau menginstal ulang PWA.
- Setelah aktivasi jangan rollback ke versi lama yang menulis langsung ke Google Sheets; D1 mungkin berisi perubahan belum terkirim. Periksa antrean dan konflik, cadangkan D1 dan spreadsheet sebelum perubahan arsitektur berikutnya.

## Lampiran foto pribadi (opsional)
Fitur ini memerlukan D1 aktif dan folder Google Drive pemilik yang sudah ada. Lampiran tersimpan sebagai JPEG di folder tersebut, metadata di D1 terhubung dengan UUID kolom H; A:H Google Sheets tidak berubah. Gunakan akun Danny; anggota tidak perlu akses langsung ke Drive.
1. Pada project Google Cloud yang **memiliki OAuth Client ID aktif di Worker** (periksa Settings > Variables and Secrets), aktifkan **Google Drive API** dan **Google Picker API**.
2. Pada Google Auth Platform > Clients, edit OAuth Web client aktif. Tambahkan Authorized JavaScript origin = origin Worker (https, tanpa path). Tambahkan Authorized redirect URI = origin Worker + `/auth/drive/callback`. Jangan hapus callback login lama `/auth/callback`.
3. Pada Data Access tambahkan scope `https://www.googleapis.com/auth/drive.file`; jangan menambahkan scope akses seluruh Drive.
4. Buat API key browser dari project yang sama. Batasi Application restrictions ke Websites dengan URL Worker + `/*`; batasi API restrictions ke Google Picker API (dan Google Drive API jika diminta oleh Picker). Jangan bagikan key di chat.
5. Di Cloudflare Worker, production Variables and Secrets, tambahkan `GOOGLE_DRIVE_FOLDER_ID` dengan bagian ID dari tautan folder, dan `GOOGLE_PICKER_API_KEY` sebagai Secret. Bila nomor project tidak cocok dengan prefiks OAuth client ID, tambahkan `GOOGLE_PICKER_PROJECT_NUMBER` yang sesuai. Redeploy. Tidak perlu mengubah GOOGLE_CLIENT_SECRET ataupun service account Sheets.
6. Buka aplikasi dengan Danny > Pengaturan > Lampiran foto > Hubungkan Google Drive. Setujui izin terbatas (drive.file) menggunakan akun pemilik. Pada halaman Google Picker pilih **folder yang persis sama**. Worker memeriksa ID folder dan kemampuan menambahkan file. Jangan atur folder publik.
7. Uji tambah transaksi (foto opsional), lalu lihat detail setelah notifikasi upload sukses. Maksimum 3 foto per transaksi. JPEG hasil kompresi maksimal 2 MB. Penulisan transaksi tetap selesai terlebih dahulu; upload per foto berjalan setelah D1 mengonfirmasi. Jika upload gagal, coba ulang dengan ID yang sama atau batalkan. Biarkan aplikasi terbuka sampai selesai. Jika tab terlanjur ditutup, foto lokal yang belum diunggah harus dipilih ulang.
8. Pengguna yang diizinkan melihat data dapat melihat lampiran, hanya pemilik transaksi/admin dapat menambah atau melepas. Lepas/hapus transaksi tidak menghapus file fisik Drive; admin dapat mengelola folder sendiri. Drive memakai kuota penyimpanan akun Danny. Jika izin dicabut atau token Google kedaluwarsa, hubungkan ulang Drive secara terpisah; transaksi biasa tidak terpengaruh.

Foto diproses dan diverifikasi saat dipilih, sebelum menyimpan formulir. Pratinjau memakai JPEG yang sama dengan data upload. Jika foto gagal dibaca, hapus pilihan tersebut dan pilih ulang; format HEIC/HEIF yang tidak didukung browser perlu dikonversi ke JPG. Tes regresi lokal: `node cloudflare/test-photo-preview-node.mjs` (memerlukan sharp untuk pengujian, bukan untuk aplikasi produksi).

Android: jika Photo Picker menghasilkan file yang tidak dapat dibaca (NotReadableError), gunakan **Pilih dari File Saya** (pemilih dokumen umum tanpa filter MIME), dengan foto yang sudah berada di penyimpanan lokal HP. Pilihan ini tetap melakukan validasi tipe dan ukuran foto sebelum upload.

Foto tersimpan kini ditampilkan di Detail dan Edit; ketuk untuk membuka penampil layar penuh dalam CatKeu (tombol +, −, atur ulang zoom). Tidak ada tab baru atau perubahan terhadap transaksi. Gambar yang telah dimuat disimpan sementara di memori sesi (maks. 8), bukan cache permanen.

Navigasi Back Android menutup tampilan teratas (foto, kalender/dropdown, edit, detail, filter), lalu kembali ke halaman induk dengan posisi scroll. Kalender tanggal transaksi dan filter khusus mengikuti tema aktif. Deskripsi transaksi wajib berisi teks untuk tambah/edit, divalidasi juga pada Worker; baris lama tanpa deskripsi tetap terbaca dan tidak diubah otomatis. Tes: node cloudflare/build.mjs && node cloudflare/test-navigation-calendar.mjs.

## Subkategori opsional (v44)
- Memerlukan staging D1 aktif yang sudah digunakan CatKeu. Tidak ada secret, binding, atau project baru.
- Admin membuat referensi subkategori di Pengaturan > Referensi Data > Kategori; setiap subkategori terkait satu kategori induk. Dropdown transaksi dan scan nota boleh dikosongkan.
- Penyimpanan cepat tetap di D1; array internal menyimpan subkategori opsional setelah Created By. ID transaksi fisik tetap di H, subkategori di I. Sinkronisasi pertama setelah referensi ditambahkan memperluas tabel A:H menjadi A:I dan hanya menulis header I10. Jika kolom I tabel berisi data/rumus, migrasi ditahan tanpa menimpa sel tersebut. Periksa status sinkronisasi; jangan menghapus isi I sembarangan.
- Data lama tanpa subkategori tetap tanpa label. Edit nama subkategori memperbarui semua transaksi dalam kategori induk yang sama. Hapus referensi tidak menghapus/mengubah transaksi lama.
- Setelah migrasi, jangan menyortir sebagian kolom; sortir seluruh tabel A:I. Penghapusan transaksi yang berhasil disinkronkan mengosongkan A:I. Tetap gunakan ID H untuk lampiran.
- Gunakan tes integrasi `node cloudflare/test-members.mjs` untuk validasi migrasi, hak admin/anggota, retry, rename, scan nota, dan perlindungan data lama dengan spreadsheet simulasi.
