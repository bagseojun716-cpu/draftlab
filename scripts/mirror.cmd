@echo off
chcp 65001 >nul
setlocal
rem DraftLab: show the Android phone screen in a PC window (scrcpy) so the draft page can read it.
rem Play on the phone as usual. Then share the "DraftLab-Mirror" window in DraftLab.

set "SCRCPY=scrcpy"
set "ADB=adb"
where scrcpy >nul 2>nul || (
  for /d %%D in ("%LOCALAPPDATA%\Microsoft\WinGet\Packages\Genymobile.scrcpy_*") do (
    for /d %%E in ("%%D\scrcpy-win64-*") do (
      set "SCRCPY=%%E\scrcpy.exe"
      set "ADB=%%E\adb.exe"
    )
  )
)
set "FOUND=%TEMP%\draftlab-mdns.txt"

echo.
echo  휴대폰 화면을 PC 창으로 띄웁니다. 게임은 휴대폰에서 하세요.
echo  - DraftLab에서 [화면 공유 시작] - "DraftLab-Mirror" 창을 선택하세요.
echo  - 미러 창은 최소화하지 마세요. 다른 창 뒤에 있어도 됩니다.
echo  - 끊기면 3초마다 다시 연결합니다. 다시 뜨면 DraftLab에서 화면 공유를 다시 시작하세요.
echo  - 끝내려면 미러 창을 닫거나 여기서 Ctrl+C 를 누르세요.
echo.

rem --no-control : the PC mouse cannot touch the phone
rem --no-audio   : sound stays on the phone
rem --window-borderless : keeps the built-in layout aligned
rem 4M / 10 fps  : half the default traffic; the app only reads one frame per second
rem A closed window exits with 0 (stop). A lost connection exits with an error (retry).
rem Before each try: when no phone is connected, look for one on the Wi-Fi and connect by its
rem service name (its address changes). A phone that was never paired refuses the connection.
for /l %%i in (1,1,200) do (
  "%ADB%" get-state >nul 2>nul || (
    "%ADB%" mdns services > "%FOUND%" 2>nul
    for /f "tokens=1" %%a in ('findstr /c:"_adb-tls-connect" "%FOUND%"') do "%ADB%" connect %%a._adb-tls-connect._tcp
  )
  "%SCRCPY%" --window-title=DraftLab-Mirror --window-borderless --no-control --no-audio --max-size=1600 --max-fps=10 --video-bit-rate=4M %*
  if not errorlevel 1 exit /b 0
  echo.
  echo  [연결 끊김] 3초 뒤 다시 연결합니다. 시도 %%i/200
  echo   - 휴대폰 화면이 켜져 있는지, 무선 디버깅이 켜져 있는지, PC와 같은 Wi-Fi인지 확인하세요.
  echo.
  ping -n 4 127.0.0.1 >nul
)
endlocal
