@echo off
title VinFast Web - Seed Database
cd /d "%~dp0"
echo ========================================================
echo   Dong bo Schema vao Database va Nap du lieu mau
echo ========================================================
npx prisma db push
npm run db:seed
pause
