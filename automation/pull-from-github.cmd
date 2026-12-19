@echo off
cd /d "%~dp0\.."
echo ====================================================
echo   Orvia Invitation - Sync Template dari GitHub
echo ====================================================
echo.
git status -s
echo.
echo Menarik template terbaru dari GitHub (origin/main)...
git pull --rebase origin main
if errorlevel 1 (
  echo.
  echo [GAGAL] Terjadi konflik atau kendala koneksi. Cek pesan di atas.
  pause
  exit /b 1
)
echo.
echo [SUKSES] Semua template terbaru sudah masuk ke frontend\templates\
echo Jika backend sedang menyala, template otomatis terdaftar di semua dashboard!
echo.
pause
