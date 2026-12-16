# Bot Monitoring IndiHome

`/report` mengambil data terbaru dari MONICA dan mengirim dua gambar dalam satu album Telegram: dashboard PS/RE bulanan di atas, tabel Monitoring Branch harian di bawah, dan caption **CHECKPOINT UPDATE**. Jadwal otomatis mengirim album yang sama.

Untuk memilih produk, kirim `/start`, lalu tekan **INDIHOME** atau **INDIBIZ**. `/report` tanpa pilihan tetap mengirim INDIHOME; `/report indibiz` bisa dipakai tanpa tombol. Caption dan kedua gambar INDIBIZ memakai label **PI** dan **PS/PI**, dengan data order INDIBIZ dari MONICA. Pilihan menu berlaku untuk laporan yang diminta; jadwal otomatis tetap INDIHOME.

## Tes lokal dengan data asli

1. Token yang sudah dikirim di chat harus dianggap bocor. Jalankan `/revoke` di **@BotFather**, pilih bot, lalu pakai token baru. Jangan kirim token baru di chat.
2. Pakai Node.js 24 dan jalankan di PowerShell:

   ```powershell
   npm ci
   Copy-Item .env.example .env
   ```

3. Isi `.env` dengan `TELEGRAM_BOT_TOKEN` baru. Dengan `TELEGRAM_PUBLIC_REPORTS=true`, siapa pun yang menemukan bot bisa meminta rekap MONICA tanpa `/id`. Aktifkan mode ini hanya jika rekap boleh dibagikan. Untuk membatasi akses, set `TELEGRAM_PUBLIC_REPORTS=false`, gunakan `/id` untuk melihat ID chat, lalu isi `TELEGRAM_ALLOWED_CHAT_IDS` dan restart bot. ID grup biasanya negatif. Allowlist memberi akses kepada seluruh anggota grup tersebut.
4. Gunakan `REPORT_API_URL=https://monica.pamasuka.id/android/prov/api_data.php`, jalankan `npm start`, lalu kirim `/report`. Tidak perlu menjalankan server mock. Respons data MONICA besar dan dapat memerlukan beberapa puluh detik.
5. `npm test` menguji rumus, pengambilan gambar, dan payload Telegram tanpa token.

Untuk tes offline, ganti `REPORT_API_URL` ke `http://127.0.0.1:3001/report`, jalankan `npm run mock` di terminal pertama dan `npm start` di terminal kedua. Gambar mock ditandai **DATA MOCK**.

## Jadwal otomatis lokal

- Buka bot baru dan kirim `/start` di chat pribadi atau `/start@nama_bot` di grup/topik tujuan. Bot mencatat ID chat tersebut otomatis; pengulangan `/start` tidak membuat langganan ganda. `/stop` menghentikan jadwal untuk chat itu saja.
- Pengiriman pada **10.00, 14.00, 16.00, 18.00, 20.00, 22.00, dan 24.00 WITA**. Pukul 24.00 (00.00 hari berikutnya) adalah rekap tanggal sebelumnya. `/report` tetap tersedia kapan saja.
- Biarkan satu proses `npm start` berjalan. Bot memberi toleransi 10 menit setelah jam jadwal untuk percobaan pengiriman; jadwal yang terlewat ketika proses mati tidak dikirim ulang.
- Untuk menguji Neon dari lokal, jalankan `db/neon.sql` di SQL Editor, isi `DATABASE_URL` di `.env`, lalu jalankan `npm start`. `/start` dan `/stop` menulis ke database, dan jadwal lokal memakai Neon untuk mencegah kirim ganda. Langganan lama di file JSON tidak dipindahkan otomatis. Jangan menjalankan polling lokal dan cron Vercel untuk bot yang sama selama pengujian.
- Jika `DATABASE_URL` kosong, bot tetap dapat dites tanpa Neon. Langganan dan status pengiriman disimpan per bot di `.telegram-schedule-<bot-id>.json`.

## Sumber data

Mode MONICA membaca `api_data.php`, memakai `get_workzone_filter.php` untuk memilih regional **SULBAGSEL**, lalu mengambil jumlah teknisi dari `api_absen_teknisi.php`. Bot mengikuti formula **Monitoring Harian**, bukan kartu ringkasan bulanan, dan membatasi laporan ke Makassar, Bone, Parepare, dan Kendari. Jika absensi gagal dimuat, kolom teknisi ditandai `—`, bukan `0`. Data mentah tidak disimpan dan hanya angka rekap yang dikirim ke Telegram.

Karena sumber MONICA tidak menyediakan PNG maupun timestamp cutoff untuk rekap tersebut, bot membuat PNG dari data API dan mencantumkan **Waktu Tarik Data** dalam WITA. Jangan masukkan kata sandi SSO atau cookie sesi ke bot.

Dashboard bulanan memakai bulan dari tanggal rekap dan membandingkannya dengan bulan sebelumnya berdasarkan data yang tersedia saat laporan ditarik. Kedua gambar menggunakan satu snapshot API.

## Alternatif: API dengan gambar siap pakai

Jika nanti menggunakan API lain yang sudah menyediakan PNG/JPEG, set `REPORT_API_URL` ke endpoint GET yang mengikuti kontrak di bawah dan `REPORT_API_TOKEN` jika menggunakan autentikasi Bearer.

Contoh respons JSON (angka persentase berupa angka, bukan string berakhiran `%`):

```json
{
  "cutoff": "2026-12-08T21:57:00+08:00",
  "imageUrl": "/reports/2026-12-08-2157.png",
  "totals": {
    "remainingOrders": 310, "doneInstall": 20, "re": 336,
    "ps": 321, "psRe": 95.5, "estimatedPsRe": 101.5
  },
  "branches": {
    "Makassar": { "re": 149, "ps": 144, "psRe": 96.6, "estimatedPsRe": 103.4 },
    "Bone": { "re": 43, "ps": 38, "psRe": 88.4, "estimatedPsRe": 100 },
    "ParePare": { "re": 62, "ps": 69, "psRe": 111.3, "estimatedPsRe": 111.3 },
    "Kendari": { "re": 82, "ps": 70, "psRe": 85.4, "estimatedPsRe": 91.5 }
  }
}
```

`imageUrl` harus menunjuk PNG/JPEG dari snapshot laporan yang sama, maksimum 10 MB, pada origin yang sama dengan endpoint JSON. Bot mengunduh gambar (dengan Bearer jika dikonfigurasi), lalu mengunggahnya ke Telegram; URL internal tidak perlu bisa diakses oleh Telegram.

## Vercel + Neon (deploy manual)

1. Di SQL Editor proyek Neon, jalankan isi [`db/neon.sql`](db/neon.sql) satu kali. Fungsi Vercel tidak membuat tabel otomatis.
2. Di Vercel, buka **Settings → Environment Variables**. Impor `.env.vercel` ke lingkungan **Production** atau tempel isinya ke formulir env bila impor file tidak tersedia. File tersebut berisi kredensial; jangan sertakan sebagai source project, commit, atau lampiran chat.
3. Pilih **satu** pemicu jadwal sebelum deploy:
   - **Pro/Enterprise, Vercel Cron:** salin `deploy/vercel-cron-pro.json` menjadi `vercel.json` (`Copy-Item deploy/vercel-cron-pro.json vercel.json -Force` di PowerShell). Vercel memanggil endpoint dengan `CRON_SECRET` otomatis.
   - **Hobby, penjadwal eksternal:** biarkan `vercel.json` bawaan. Jadwalkan `GET https://<domain-vercel>/api/cron/report` dengan header `Authorization: Bearer <CRON_SECRET>`. Gunakan ekspresi UTC `0 2,6,8,10,12,14,16 * * *` dan penjadwal yang mendukung header khusus. Tanpa pemicu, endpoint tidak berjalan sendiri.
4. Deploy manual dengan Node.js 24. Hentikan polling lokal (`Ctrl+C`) sebelum mendaftarkan webhook. Pastikan deployment Production dapat dijangkau Telegram dan penjadwal tanpa login Vercel. Jalankan ini setelah domain aktif:

   ```powershell
   npm run webhook:vercel -- https://domain-kamu.vercel.app
   ```

5. Kirim `/start` di chat tujuan, lalu `/report` untuk mencoba album. Langganan yang sudah disimpan di Neon dengan bot yang sama tetap ada; langganan dari file JSON lokal tidak dipindahkan ke Neon.

Jika webhook sebelumnya hanya menerima `message`, jalankan lagi `npm run webhook:vercel` setelah deploy fitur menu agar Telegram juga mengirim `callback_query` saat tombol ditekan.

Membuka domain utama di browser hanya menampilkan status layanan. Membuka `/api/telegram` di browser menghasilkan HTTP 405 karena webhook menerima POST dari Telegram, bukan GET dari browser.

Untuk membuat kembali file impor setelah ganti token atau password Neon, perbarui `.env` lokal, lalu jalankan `npm run prepare:vercel -- ps_re_subagsel_bot --replace`. Perintah ini mempertahankan `CRON_SECRET` dan `TELEGRAM_WEBHOOK_SECRET` yang sudah dibuat. Setelah memperbarui env di Vercel, deploy ulang agar perubahannya dipakai.

Cron hanya mengirim dalam 10 menit setelah jam jadwal. Neon menyimpan status pengiriman per chat dan slot supaya pemicu yang tumpang-tindih tidak mengirim foto bersamaan. Untuk kembali ke polling, gunakan `deleteWebhook` terlebih dahulu.
