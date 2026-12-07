@echo off
set "ROOT=%~dp0"

start "BepFit Backend" /D "%ROOT%backend" cmd /k "npm run dev"
start "BepFit Frontend" /D "%ROOT%frontend" cmd /k "bun run dev -- --port 5173"