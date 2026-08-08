@echo off
setlocal EnableExtensions EnableDelayedExpansion
title HomeOS Launcher
cd /d "%~dp0"

rem ===========================================================================
rem  HomeOS Launcher
rem  Double-click to run, or call with an argument for scripted use:
rem     launcher.bat start   - install if needed, then run the dev server
rem     launcher.bat db      - start the local Supabase stack (needs Docker)
rem     launcher.bat setup   - install dependencies and create .env.local
rem     launcher.bat check   - lint + typecheck + unit tests + build
rem     launcher.bat prod    - production build, then serve it
rem     launcher.bat doctor  - report what is installed and what is missing
rem     launcher.bat stop    - stop the local Supabase stack
rem ===========================================================================

set "APP_URL=http://localhost:3000"
set "STUDIO_URL=http://localhost:54323"

if not "%~1"=="" (
    set "CHOICE=%~1"
    goto route
)

:menu
cls
echo.
echo   ==========================================================
echo      HomeOS  -  One app for your home and rentals
echo   ==========================================================
echo.
echo     [1]  Start the app                 ^(dev server^)
echo     [2]  Start the local database      ^(Supabase + Docker^)
echo     [3]  First-time setup              ^(install + .env.local^)
echo     [4]  Run all checks                ^(lint, types, tests, build^)
echo     [5]  Production build and serve
echo     [6]  Doctor                        ^(what is installed?^)
echo     [7]  Stop the local database
echo     [0]  Exit
echo.
set "CHOICE="
set /p "CHOICE=  Choose an option [1]: "
if not defined CHOICE set "CHOICE=1"

:route
if /i "%CHOICE%"=="1" goto start_app
if /i "%CHOICE%"=="start" goto start_app
if /i "%CHOICE%"=="dev" goto start_app
if /i "%CHOICE%"=="2" goto start_db
if /i "%CHOICE%"=="db" goto start_db
if /i "%CHOICE%"=="3" goto setup
if /i "%CHOICE%"=="setup" goto setup
if /i "%CHOICE%"=="4" goto checks
if /i "%CHOICE%"=="check" goto checks
if /i "%CHOICE%"=="5" goto prod
if /i "%CHOICE%"=="prod" goto prod
if /i "%CHOICE%"=="6" goto doctor
if /i "%CHOICE%"=="doctor" goto doctor
if /i "%CHOICE%"=="7" goto stop_db
if /i "%CHOICE%"=="stop" goto stop_db
if /i "%CHOICE%"=="0" goto done
if /i "%CHOICE%"=="exit" goto done
echo.
echo   Unknown option: %CHOICE%
timeout /t 2 >nul
goto menu

rem ---------------------------------------------------------------- start ---
:start_app
call :require_node || goto fail
call :ensure_deps || goto fail
call :ensure_env
echo.
echo   Starting the dev server. The browser opens automatically.
echo   App:  %APP_URL%
echo   Stop: press Ctrl+C in this window.
echo.
start "" /min powershell -NoProfile -Command "Start-Sleep -Seconds 9; Start-Process '%APP_URL%'"
call npm run dev
goto done

rem ------------------------------------------------------------- database ---
:start_db
call :require_node || goto fail
echo.
echo   Checking Docker...
where docker >nul 2>nul
if errorlevel 1 (
    echo.
    echo   Docker was not found on PATH.
    echo   The local database needs Docker Desktop:
    echo     https://www.docker.com/products/docker-desktop/
    echo.
    echo   You can still run the app without it - sign-in and data will be
    echo   unavailable, but every page renders. Choose option 1 for that.
    goto pause_menu
)
docker info >nul 2>nul
if errorlevel 1 (
    echo.
    echo   Docker is installed but not running. Start Docker Desktop, wait
    echo   until it reports "Engine running", then try again.
    goto pause_menu
)
echo   Docker is running. Starting Supabase ^(first run downloads images^)...
echo.
call npx --yes supabase start
if errorlevel 1 goto fail
echo.
echo   Applying migrations...
call npx --yes supabase db reset --no-seed
echo.
echo   Local stack is up.  Studio: %STUDIO_URL%
echo.
echo   Copy the anon key and service_role key printed above into .env.local
echo   ^(NEXT_PUBLIC_SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY^),
echo   then choose option 1 to start the app.
goto pause_menu

:stop_db
where docker >nul 2>nul
if errorlevel 1 (
    echo   Docker is not installed - nothing to stop.
    goto pause_menu
)
call npx --yes supabase stop
goto pause_menu

rem ---------------------------------------------------------------- setup ---
:setup
call :require_node || goto fail
echo.
echo   Installing dependencies...
call npm install
if errorlevel 1 goto fail
call :ensure_env
echo.
echo   Installing the Playwright browser used by end-to-end tests...
call npx --yes playwright install chromium
echo.
echo   Setup complete.
echo.
echo   Next:  option 2 starts the local database ^(needs Docker^),
echo          option 1 starts the app.
goto pause_menu

rem --------------------------------------------------------------- checks ---
:checks
call :require_node || goto fail
call :ensure_deps || goto fail
echo.
echo   [1/5] Lint
call npm run lint || goto fail
echo   [2/5] Typecheck
call npm run typecheck || goto fail
echo   [3/5] Migration SQL parse
call npm run check:sql || goto fail
echo   [4/5] Unit tests
call npm run test || goto fail
echo   [5/5] Production build
call npm run build || goto fail
echo.
echo   All checks passed.
goto pause_menu

rem ----------------------------------------------------------------- prod ---
:prod
call :require_node || goto fail
call :ensure_deps || goto fail
call :ensure_env
echo.
echo   Building for production...
call npm run build
if errorlevel 1 goto fail
echo.
echo   Serving the production build at %APP_URL%
start "" /min powershell -NoProfile -Command "Start-Sleep -Seconds 5; Start-Process '%APP_URL%'"
call npm run start
goto done

rem --------------------------------------------------------------- doctor ---
:doctor
echo.
echo   Environment report
echo   ------------------
call :report_cmd "Node.js       " node
call :report_cmd "npm           " npm
call :report_cmd "Git           " git
where docker >nul 2>nul
if errorlevel 1 (
    echo     Docker        : not installed   [local database unavailable]
) else (
    docker info >nul 2>nul
    if errorlevel 1 (
        echo     Docker        : installed, not running
    ) else (
        echo     Docker        : running
    )
)
if exist "node_modules\" (
    echo     Dependencies  : installed
) else (
    echo     Dependencies  : missing        [run option 3]
)
if exist ".env.local" (
    findstr /b /r "NEXT_PUBLIC_SUPABASE_ANON_KEY=..*" ".env.local" >nul 2>nul
    if errorlevel 1 (
        echo     .env.local    : present, Supabase keys not filled in
    ) else (
        echo     .env.local    : configured
    )
) else (
    echo     .env.local    : missing        [run option 3]
)
echo.
echo   Docs:  USER_MANUAL.md  ^(architecture, how it works, how to run^)
echo          README.md       ^(quick reference^)
goto pause_menu

rem ------------------------------------------------------------- helpers ---
:require_node
where node >nul 2>nul
if errorlevel 1 (
    echo.
    echo   Node.js was not found on PATH.
    echo   Install the LTS build from https://nodejs.org/ and reopen this window.
    exit /b 1
)
exit /b 0

:ensure_deps
if exist "node_modules\" exit /b 0
echo.
echo   Dependencies are not installed yet - installing now ^(one time^)...
call npm install
if errorlevel 1 exit /b 1
exit /b 0

:ensure_env
if exist ".env.local" exit /b 0
if not exist ".env.example" exit /b 0
copy /y ".env.example" ".env.local" >nul
echo.
echo   Created .env.local from .env.example.
echo   The app runs with mocked AI and no database until you fill in the
echo   Supabase keys - see USER_MANUAL.md, "Running the app".
exit /b 0

:report_cmd
rem  %1 = padded label, %2 = executable queried with --version
set "LABEL=%~1"
set "EXE=%~2"
where "%EXE%" >nul 2>nul
if errorlevel 1 (
    echo     !LABEL!: not installed
    exit /b 0
)
set "VER="
for /f "delims=" %%v in ('"%EXE%" --version 2^>nul') do if not defined VER set "VER=%%v"
if not defined VER set "VER=installed"
echo     !LABEL!: !VER!
exit /b 0

:fail
echo.
echo   Something failed above. Scroll up for the error.
echo   If you are stuck, run option 6 ^(Doctor^) and check USER_MANUAL.md.
:pause_menu
echo.
if not "%~1"=="" goto done
pause
goto menu

:done
endlocal
