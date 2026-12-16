@echo off
chcp 65001 >nul
cd /d "%~dp0\.."
title AVATERRA — dev + туннель (не закрывать)
echo.
echo ============================================================
echo   Демо по интернету (Cloudflare)
echo   - НЕ ЗАКРЫВАЙТЕ это окно, пока нужна ссылка.
echo   - Адрес вида https://....trycloudflare.com смотрите в блоке [tunnel].
echo   - Старые ссылки из чата/переписки НЕ работают после закрытия окна.
echo   - Постоянная ссылка для всех: https://avaterra-school.ru (прод).
echo ============================================================
echo.
npm run dev:share
echo.
pause
