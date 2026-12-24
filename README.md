# SangeethaTax Consultancy Services Private Limited — Admin Attendance & Leave Tracker

**SangeethaTax Consultancy Services Private Limited (A Digital Accountant)** team-oda attendance, break time, lunch update, and leave schedule ellathayum **Admin mattum** track & manage pandra web app.

## 🚀 Start Pannuvadhu Eppadi?
1. **`start-app.bat`** double-click pannunga (alladhu `node server.js` run pannunga).
2. Open:
   - **Indha PC-la**: `http://localhost:3000`
   - **Office Wi-Fi-la**: terminal-la kaattura `http://<PC-IP>:3000`
3. Data ellam `data/db.json` file-la safe-a save aagum (passwords PBKDF2 hash).

---

## 👑 Admin Login
- **Existing DB**: `admin@team.local` / `admin123`
- **Fresh DB** (`data/db.json` delete panni restart panna): `admin@sangeethatax.com` / `admin123`
- Login pannitu **WhatsApp & Mail Setup → Change Login Password**-la password mathikkonga.

---

## 🔒 Admin-Only Tracking Features
- **Public Self-Signup OFF**: Admin mattum **Team Admin → Pudhu Team Member Add Pannu** vazhiya team accounts create panna mudiyum.
- **Admin Direct Tracking**: Team Admin tab-la ovvoru member row-la irukkum quick buttons vazhiya Admin-ae direct-a **Present**, **Break / End Break**, **Lunch / End Lunch**, **Out (Check-Out)** mark panna mudiyum — exact timestamp oda WhatsApp & Email message ready aagum!
- **Member-ku Leave Add & Approve/Reject**: Admin direct-a leave schedule add pannalam alladhu staff apply panna leaves-ah Approve/Reject pannalam.
- **Full Team Activity Logs & CSV Export**: Admin-ku mattum motha team history, logs, and `sangeethatax-team-attendance-YYYY-MM-DD.csv` download access irrukku.
- **Staff Login** (if given credentials): Avanga own Present/Break/Lunch/Leave update mattum pannalam — matha members data or team history/CSV kaattaadhu.
