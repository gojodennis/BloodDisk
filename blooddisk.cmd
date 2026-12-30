@echo off
node --disable-warning=ExperimentalWarning "%~dp0app.mjs" %*
if errorlevel 1 exit /b 1
