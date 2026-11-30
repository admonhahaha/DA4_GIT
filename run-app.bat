@echo off
chcp 65001 >nul
cd /d "%~dp0"
title NovaMeet - He Thong Hop Truc Tuyen (SQLite Local)
echo Dang khoi dong may chu NovaMeet...
start "" "http://localhost:3000"
node server/index.mjs
pause
