# Catat — autentikasi persisten (Cloudflare Workers Free)
Kode backend berada di folder `cloudflare/`; file aplikasi GitHub Pages pada root tetap tidak diubah. Branch `persistent-login` adalah sumber awal migrasi; konfigurasi Cloudflare dapat dideploy dari `main`.
Worker, frontend dan API menggunakan origin yang sama agar cookie aman berfungsi di PWA.

## Deploy
1. Masuk ke dashboard Cloudflare, pilih Workers & Pages, Create, Import repository GitHub. Batasi akses GitHub pada repository CatatPengeluaran saja. Gunakan branch `main` (atau `persistent-login` jika tersedia), paket Free. Nama Worker: `catat-pengeluaran`.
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
OAuth authorization code + state + PKCE; verified email allowlist; opaque 256-bit session cookie HttpOnly/Secure/SameSite=Lax, 90 hari; token AES-GCM encrypted dalam D1, dengan kunci di secrets Worker. Refresh token tidak dikirim ke browser. Endpoint API hanya mengakses spreadsheet yang dikonfigurasi dan hanya setelah autentikasi. Mutasi perlu Origin sesuai dan validasi schema serta data baris. Cookie logout dan record D1 dihapus. Refresh token yang dicabut / kadaluarsa wajib login kembali. Jangan pernah menaruh secret di repository. Semua data transaksi tetap di spreadsheet, bukan D1. Session D1 hanya berisi hash ID, token terenkripsi, waktu kedaluwarsa.
