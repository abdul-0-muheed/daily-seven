# Daily Seven

A small daily challenge tracker for three friends. Everyone has the same daily tasks; any day with a missed task means ₹20 sadaqah.

- **Site:** plain HTML, CSS and JavaScript, hosted on GitHub Pages.
- **Database:** a private Google Sheet, reached through the Apps Script in `backend/`.

## Changing things

- Tasks: open the app, tap the person icon, then Admin. Once the challenge has started, changes apply from the next day.
- Names, start date, amount and the noon cut-off are at the top of `backend/Code.gs`. Edit them in the sheet under
  Extensions > Apps Script, then Deploy > Manage deployments > Edit > New version.
- Forgot a PIN? Clear that person's PIN cell in the sheet's `People` tab. They choose a new one next time.
  The Admin row works the same way, but only Muheed, signed in, can set a new admin PIN.
