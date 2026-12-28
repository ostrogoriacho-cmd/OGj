@echo off
setlocal EnableExtensions DisableDelayedExpansion
chcp 65001 >nul
title ОстроГорячо - журналы и бот
set "OG_MODE=start"
set "OG_NODE="
set "NODE_OPTIONS="
set "NODE_PATH="
set "NODE_DEBUG="
set "NODE_TLS_REJECT_UNAUTHORIZED="
set "OG_INTERACTIVE=yes"
if /i "%~1"=="--check" set "OG_INTERACTIVE="
if /i "%~1"=="--no-browser" set "OG_INTERACTIVE="
if /i "%~1"=="--quiet" set "OG_INTERACTIVE="
pushd "%~dp0" || goto folderError
if not exist "service.cjs" goto missing
if "%OG_MODE%"=="start" if not exist "OG-Journals.html" goto missing

rem Prefer the portable runtime distributed with this copy.
set "OG_CANDIDATE=runtime\node.exe"
call :probe
if defined OG_NODE goto run
set "OG_CANDIDATE=.\node.exe"
call :probe
if defined OG_NODE goto run
for /f "delims=" %%N in ('%SystemRoot%\System32\where.exe node.exe 2^>nul') do if not defined OG_NODE (
  set "OG_CANDIDATE=%%N"
  call :probe
)
if defined OG_NODE goto run
set "OG_CANDIDATE=%ProgramFiles%\nodejs\node.exe"
call :probe
if defined OG_NODE goto run
set "OG_CANDIDATE=%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe"
call :probe
if defined OG_NODE goto run

rem Codex updates the framework pointer when the installed version changes.
set "OG_FRAMEWORK=%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\selected-framework"
if exist "%OG_FRAMEWORK%" for /f "delims=" %%D in ('%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe -NoLogo -NoProfile -NonInteractive -Command "$p=Get-Content -LiteralPath $env:OG_FRAMEWORK -TotalCount 1; $root=[regex]::Escape($env:ProgramFiles+'\WindowsApps\'); if($p -match ('^'+$root+'OpenAI\.CodexPrimaryRuntime[0-9a-z._-]+$')){$p}" 2^>nul') do if not defined OG_NODE (
  set "OG_CANDIDATE=%%D\dependencies\node\bin\node.exe"
  call :probe
)
if defined OG_NODE goto run
for /f "delims=" %%D in ('%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe -NoLogo -NoProfile -NonInteractive -Command "Get-AppxPackage OpenAI.CodexPrimaryRuntime* -ErrorAction SilentlyContinue | Sort-Object Version -Descending | Select-Object -ExpandProperty InstallLocation" 2^>nul') do if not defined OG_NODE (
  set "OG_CANDIDATE=%%D\dependencies\node\bin\node.exe"
  call :probe
)
if not defined OG_NODE goto notFound

:run
if /i "%~1"=="--check" goto diagnostic
if "%OG_MODE%"=="stop" goto stop
if /i "%~1"=="--no-browser" goto silent
"%OG_NODE%" --use-system-ca --no-warnings "service.cjs" --background --open
goto finished
:silent
"%OG_NODE%" --use-system-ca --no-warnings "service.cjs" --background --no-browser
goto finished
:stop
"%OG_NODE%" --use-system-ca --no-warnings "service.cjs" --stop
if errorlevel 1 goto error
if defined OG_INTERACTIVE "%SystemRoot%\System32\timeout.exe" /t 3 /nobreak >nul 2>nul
goto done
:diagnostic
"%OG_NODE%" --use-system-ca --no-warnings "service.cjs" --check
goto finished
:probe
if not exist "%OG_CANDIDATE%" exit /b 0
"%OG_CANDIDATE%" -e "process.exit(Number(process.versions.node.split('.')[0])>=24?0:1)" >nul 2>nul
if not errorlevel 1 set "OG_NODE=%OG_CANDIDATE%"
exit /b 0
:notFound
echo Не найден Node.js 24 или новее.
echo Распакуйте версию с папкой runtime или установите Node.js LTS с https://nodejs.org/
echo Затем снова откройте этот файл.
goto error
:missing
echo Проверьте комплект программы. Распакуйте архив целиком в одну папку.
goto error
:folderError
echo Не удалось открыть папку программы. Распакуйте архив целиком на этот компьютер.
if defined OG_INTERACTIVE pause
exit /b 1
:finished
if not errorlevel 1 goto done
:error
if defined OG_INTERACTIVE pause
popd
exit /b 1
:done
popd
endlocal
exit /b 0
