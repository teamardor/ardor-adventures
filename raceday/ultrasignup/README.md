# UltraSignup → RACE|RESULT 14 import

UltraSignup has no API, so its registrations reach RR14 (and from there the website's live start list) by import.
`import.js` turns an UltraSignup export into an RR14 import file with **only the runners RR14 doesn't have yet**.

## Each time
1. UltraSignup → your event → **Export participants** (the .xlsx lands in Downloads).
2. In the repo folder:
   ```
   node raceday/ultrasignup/import.js
   ```
   It takes the newest `UltraSignupExport*.xlsx` in Downloads (or give a file: `node raceday/ultrasignup/import.js <file.xlsx>`).
   Other events: `--event <slug>` (default `perpetua-fatass`). It needs the event's Simple API key in `.secrets/raceresult.json`.
3. It writes `RR-import-<event>-<date>.csv` **next to the export** and prints:
   - **New to import**: how many, by distance.
   - **Changed distance**: fix these by hand in RR14.
   - **Removed on UltraSignup but still in RR14**: delete or mark them in RR14.
   - **In RR14 but not in this export**: walk-ups or people entered by hand. Just a check.
4. RR14 → Participants → **Import** → pick the CSV → the saved **UltraSignup** template → import.
5. Once RR14 syncs to the RACE|RESULT server, the website's start list picks them up within 5 minutes.

The CSV holds emails, phones, birthdays and emergency contacts: it stays in Downloads, never in the repo.
Delete old ones when you're done.

## One-time: the RR14 import template
Map the CSV columns (first row) to RR14 fields once and save the mapping as **UltraSignup**:

| CSV column | RR14 field |
|---|---|
| FirstName, LastName, Gender | First name, Last name, Gender |
| DateOfBirth | Date of birth (M/D/YYYY) |
| Contest | Contest (names match RR's: 9 Miler, 20K, 30K, 50K) |
| Street, City, State, ZIP, Country | Street, City, State, ZIP, Country |
| Email, Phone | Email, Cell phone |
| EmergencyName, EmergencyPhone | Emergency contact fields (or two additional text fields) |
| UltraSignupOrderID, RegistrationDate | Optional: two additional text fields, handy for look-ups |

## How it decides who's new
It reads who's already in RR14 from the event's Simple API list and matches by **first + last name** (accents,
punctuation and case ignored). Two different runners with the same name would show as "already in RR14": rare,
but check the "New to import" count against UltraSignup's total if something looks off.
