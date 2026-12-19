@echo off
cd /d "e:\New Eden Lens\honeypot-dashboard"
start "" "http://localhost:8787"
npx wrangler dev
