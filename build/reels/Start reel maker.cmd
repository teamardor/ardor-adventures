@echo off
rem Starts the reel maker. Leave this window open (minimised is fine). Close it to stop.
title Reel maker: keep this window open
cd /d "%~dp0..\.."
echo.
echo  Reel maker: drop clips in a folder inside Google Drive ^> Reels ^> Ardor Events, Team Ardor, Rogue Seals or Personal.
echo  Finished reels land in Reels ^> Ready. Leave this window open; close it to stop.
echo.
node build\reels\reel-maker.js
echo.
echo The reel maker stopped. Press a key to close this window.
pause >nul
