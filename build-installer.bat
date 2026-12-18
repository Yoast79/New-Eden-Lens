@echo off
cd /d "E:\New Eden Lens"

echo Building app...
call npm run build
if errorlevel 1 goto :error

echo Packaging win-unpacked...
call npx electron-builder --win --dir
if errorlevel 1 goto :error

copy /Y "E:\New Eden Lens\dist\.icon-ico\icon.ico" "E:\New Eden Lens\resources\icon.ico" >nul

echo Opening Inno Setup...
start "" "E:\GW2_Coding\Inno Setup 6\Compil32.exe" "E:\New Eden Lens\installer\new-eden-lens.iss"
exit /b 0

:error
echo.
echo Build failed!
pause
exit /b 1