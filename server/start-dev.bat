@echo off
title VinFast Web - Backend API Server
cd /d "%~dp0"
echo ========================================================
echo   Dang khoi dong VinFast Backend API (http://localhost:5000/api/v1)
echo   Swagger UI: http://localhost:5000/api/docs
echo ========================================================
npm run dev
pause
