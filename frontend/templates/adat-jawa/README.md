# Undangan Pernikahan Adat Jawa

Static, mobile-first invitation template. Serve the folder with any static server, then open `index.html?to=Nama%20Tamu`.

```powershell
python -m http.server 8090 --directory C:\project\test\javanese-wedding-invitation
```

Edit invitation content in `data/invitation.json`. RSVP and guestbook data are stored only in the visitor's browser via `localStorage`.
