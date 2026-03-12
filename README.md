# Orion Check-In

Offline-first patient self-check-in and phlebotomy queue management for Orion Laboratories.

## Run locally

This app is a static progressive web app, so any simple static file server will work.

```bash
cd /workspace
python3 -m http.server 4173
```

Then open:

- `http://localhost:4173/#/` for patient check-in
- `http://localhost:4173/#/dashboard` for the phlebotomy dashboard

## Included features

- Split-layout kiosk check-in flow for iPad and responsive mobile check-in
- Check-in confirmation screen with live queue position and estimated wait
- Hidden triple-tap dashboard access from the kiosk screen
- IndexedDB-backed patient queue with midnight auto-reset
- BroadcastChannel sync plus 3-second polling fallback
- Real-time dashboard KPIs, filters, status controls, overflow actions, and notifications
- PWA manifest and service worker for offline app-shell caching
