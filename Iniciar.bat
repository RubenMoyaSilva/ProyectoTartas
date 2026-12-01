@echo off
REM Doble clic para abrir Dulce Studio. La primera vez instala todo lo necesario.
cd /d "%~dp0"
chcp 65001 >nul
title Dulce Studio
powershell -NoProfile -ExecutionPolicy Bypass -File "scripts\arrancar.ps1"
if errorlevel 1 pause
