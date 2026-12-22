# Daily Seven

A small daily challenge tracker for three friends. Seven tasks a day; any day that isn't 7 of 7 means ₹20 sadaqah.

- **Site:** plain HTML, CSS and JavaScript, hosted on GitHub Pages.
- **Database:** a private Google Sheet, reached through the Apps Script in `backend/`.

## Changing things

- Names, start date, amount and the noon cut-off are at the top of `backend/Code.gs`. Edit them in the sheet under
  Extensions > Apps Script, then Deploy > Manage deployments > Edit > New version.
- Forgot a PIN? Clear that person's PIN cell in the sheet's `People` tab. They choose a new one next time.
