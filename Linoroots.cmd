@echo off
rem Lance Linoroots : compile la derniere version, puis ouvre le navigateur sur http://localhost:5173
rem Laisser cette fenetre ouverte pendant l'utilisation (la fermer arrete Linoroots).
cd /d "%~dp0"
if not exist node_modules (
  echo Installation des dependances...
  call npm install || goto :erreur
)
echo Preparation de Linoroots...
call npx vite build --logLevel error || goto :erreur
node server.mjs
goto :eof

:erreur
echo.
echo Une erreur est survenue. Verifiez que Node.js est installe (https://nodejs.org).
pause
