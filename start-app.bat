@echo off
title TimeTrack Attendance Server
cd /d "%~dp0"
echo Starting TimeTrack on http://localhost:3000 ...
start "" "http://localhost:3000"
node server.js
pause
