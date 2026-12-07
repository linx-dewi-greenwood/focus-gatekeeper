@echo off
rem Native messaging host (installed build): the browser extension runs this to start the hub.
rem Do not print anything here - stdout is reserved for the browser protocol.
set ELECTRON_RUN_AS_NODE=1
"%~dp0..\FocusHub.exe" "%~dp0app.asar.unpacked\src\launcher.js" %*
