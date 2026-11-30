@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo =====================================================================
echo   NOVAMEET ONLINE MODE (HTTPS + WSS + WEBRTC QUA INTERNET)
echo =====================================================================
echo [1/2] Dang khoi dong may chu NovaMeet tai cong 3000...
start "NovaMeet Server" cmd /c "node server/index.mjs"
timeout /t 2 /nobreak >nul

echo.
echo [2/2] Dang tao duong ham HTTPS Online mien phi...
where cloudflared >nul 2>&1
if %errorlevel%==0 (
    echo Phat hien Cloudflare Tunnel - Dang tao link https://*.trycloudflare.com ...
    cloudflared tunnel --url http://localhost:3000
) else (
    echo Su dung OpenSSH Tunnel co san tren Windows ^(localhost.run^)...
    echo Hay copy duong link https://*.lhr.life hien ra ben duoi de gui cho nguoi tham gia!
    echo.
    ssh -o StrictHostKeyChecking=no -o ServerAliveInterval=30 -R 80:127.0.0.1:3000 nokey@localhost.run
)
pause
