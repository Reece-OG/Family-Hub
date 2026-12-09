@echo off
setlocal enabledelayedexpansion
cd /d "%~dp0"

echo ==========================================
echo   Family Hub - push to GitHub
echo ==========================================
echo.
echo Remote   : https://github.com/Reece-OG/Family-Hub.git
echo Local    : %cd%
echo Branch   : main
echo.

where git >nul 2>nul
if errorlevel 1 (
  echo ERROR: git is not installed or not on PATH.
  echo Install Git for Windows: https://git-scm.com/download/win
  pause
  exit /b 1
)

REM v4.7.12 — always start with a fresh .git. The snapshot-folder
REM workflow always force-pushes the current tree, so preserving local
REM history is pointless and the on-disk .git accumulates corruption
REM under OneDrive / antivirus / cloud-sync interference (we've hit
REM `improper chunk offset` / `cache entry has null sha1` repeatedly).
REM A clean init each run sidesteps the issue entirely.
if exist ".git" (
  echo [1/5] Removing previous .git folder for a clean push...
  rmdir /s /q ".git"
)
echo [1/5] Initialising local repo on branch main...
git init -b main
if errorlevel 1 (echo Init failed. & pause & exit /b 1)

echo [2/5] Pointing 'origin' at GitHub repo...
git remote remove origin >nul 2>nul
git remote add origin https://github.com/Reece-OG/Family-Hub.git

echo [3/5] Staging all tracked files (respecting .gitignore)...
git add -A

echo [4/5] Committing...
git commit -m "v5.2.1 - Screen size (auto zoom) and calendar fills the screen. On wide and 4K screens the calendar and dashboard stopped at a max width and the month grid stopped short of the bottom, with everything rendered tiny at 100 percent browser zoom. New per-device Screen size setting: Auto or 100-250 percent, applied as CSS zoom on the html element. Auto uses window width / 1920, clamped 1-2.5 in 5 percent steps, so 1920 px is 100 percent and 4K is 200 percent, and phones and laptops are unchanged. Kiosks store it in LocalDevice.screenZoom (new column, default auto) and browsers in the fh_zoom cookie. The root layout stamps data-screen-zoom and ThemeScript applies it before first paint, re-resolving auto on resize. Root zoom multiplies vh units (verified in Chromium 156), so min-h-screen and the month-cell fallback divide by --app-zoom. Pickers appear in Settings > Appearance, the calendar Display popover (reachable on kiosks with Settings hidden) and per kiosk in Local Devices. Device APIs accept screenZoom. Calendar: the dashboard and calendar drop the max width. CalendarView measures the free height below the calendar body (getBoundingClientRect and innerHeight are on-screen px, so divide by app zoom x calendar zoom), then sizes month rows via --cal-cell-h for any number of week rows and gives week columns a matching min-height. It re-measures on resize, zoom, view, filter-row and load changes, on md and up only. Tested in Chromium at 125 percent app zoom x 1.15 calendar zoom: the grid ends within about 10 px of the target with no scroll. Version, sw CACHE_VERSION, README and CHANGELOG bumped to 5.2.1." -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
if errorlevel 1 (
  echo No new changes to commit - proceeding to push existing HEAD.
)

echo [5/5] Pushing to origin/main...
git push -u origin main
if %errorlevel% neq 0 (
  echo.
  echo ------------------------------------------
  echo Push was rejected.
  echo This normally means the remote already has
  echo commits that your local copy does not.
  echo ------------------------------------------
  echo.
  set /p FORCE="Overwrite remote main with THIS local tree? (y/N): "
  if /i "!FORCE!"=="y" (
    REM v4.7.11 — plain --force, not --force-with-lease. Each version
    REM lives in its own snapshot folder with a fresh `git init`, so
    REM the local ref database has no record of what's currently on
    REM origin/main and --force-with-lease bails with "stale info".
    REM We're explicitly intentionally replacing main, so plain --force
    REM is the right tool for this workflow.
    git push -u origin main --force
    if errorlevel 1 (
      echo Force push failed. See git output above.
      pause
      exit /b 1
    )
  ) else (
    echo Aborted. Reconcile with 'git pull --rebase origin main' then re-run.
    pause
    exit /b 1
  )
)

echo.
echo ==========================================
echo   Done. View repo:
echo   https://github.com/Reece-OG/Family-Hub
echo ==========================================
pause
