@echo off
chcp 65001 >nul
rem DraftLab: same as mirror.cmd, but switches the phone to Wi-Fi so the cable can be unplugged.
rem First time: keep the phone plugged in via USB and on the same Wi-Fi as this PC.
echo.
echo  무선 미러링: USB로 연결된 상태에서 실행하면 Wi-Fi로 전환합니다.
echo  "Connected" 메시지가 나온 뒤에는 케이블을 뽑아도 됩니다. (PC와 휴대폰이 같은 Wi-Fi여야 함)
echo.
call "%~dp0mirror.cmd" --tcpip
