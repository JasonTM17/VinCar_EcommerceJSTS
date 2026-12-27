Get-CimInstance Win32_Process -Filter "name='node.exe'" |
  Where-Object { $_.CommandLine -like "*next start*" -or $_.CommandLine -like "*next-server*" -or $_.CommandLine -like "*next\dist\bin\next*" -or $_.CommandLine -like "*apps\web\server.js*" -or $_.CommandLine -like "*apps/web/server.js*" } |
  ForEach-Object {
    Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue
    "stopped next pid $($_.ProcessId)"
  }
