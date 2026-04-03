# Deployment Guide: BusConnect Driver Hub → Vercel

## 1. Firebase Console Setup (do this FIRST)

### Enable Email/Password Auth

1. Go to **Firebase Console → Authentication → Sign-in method**
2. Enable **Email/Password** provider
3. You do NOT need Anonymous sign-in (it's disabled)

### Add Your Vercel Domain

1. Go to **Authentication → Settings → Authorized domains**
2. Add your Vercel URL (e.g., `buconnect-driver-hub.vercel.app`)

### Deploy Firestore Rules

Make sure your Firestore rules are deployed:

```javascript
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /users/{userId} {
      allow read, write: if request.auth != null && request.auth.uid == userId;
    }
    match /bookings/{document=**} {
      allow read, write: if request.auth != null;
    }
    match /search_history/{document=**} {
      allow read, write: if request.auth != null;
    }
    match /bus_locations/{driverId} {
      allow read: if true;
      allow write: if request.auth != null && request.auth.uid == driverId;
    }
  }
}
```

## 2. Vercel Environment Variables

In **Vercel Dashboard → Project → Settings → Environment Variables**, add:

| Key                                 | Value                                                   |
| :---------------------------------- | :------------------------------------------------------ |
| `VITE_FIREBASE_API_KEY`             | `AIzaSyALRQwCghwF4WFVOlG-iqbTg6hTn9GZdqc`               |
| `VITE_FIREBASE_AUTH_DOMAIN`         | `bus-connect-1bfe7.firebaseapp.com`                     |
| `VITE_FIREBASE_DATABASE_URL`        | `https://bus-connect-1bfe7-default-rtdb.firebaseio.com` |
| `VITE_FIREBASE_PROJECT_ID`          | `bus-connect-1bfe7`                                     |
| `VITE_FIREBASE_STORAGE_BUCKET`      | `bus-connect-1bfe7.firebasestorage.app`                 |
| `VITE_FIREBASE_MESSAGING_SENDER_ID` | `460177790787`                                          |
| `VITE_FIREBASE_APP_ID`              | `1:460177790787:web:e6e66838bdf5dd2573c1f6`             |
| `VITE_FIREBASE_MEASUREMENT_ID`      | `G-F8C2J4797M`                                          |

> **IMPORTANT**: After adding variables, trigger a **Redeploy** for changes to take effect.

## 3. Vercel Build Settings

| Setting          | Value           |
| :--------------- | :-------------- |
| Framework Preset | Vite            |
| Build Command    | `npm run build` |
| Output Directory | `dist`          |
| Install Command  | `npm install`   |

The `vercel.json` in the repo handles SPA routing (all paths → `index.html`).

## 4. How Authentication Works

- **Phone Login**: When a driver logs in with a phone number, the app creates a real Firebase Email/Password account behind the scenes using the pattern `driver.{phone}@busconnect.app`. This ensures every driver has a real Firebase UID for Firestore writes.
- **Email Login**: Standard email/password authentication.
- **No Anonymous Auth needed**: The system creates real accounts automatically.

## 5. How Location Tracking Works in Production

1. Driver logs in → gets a Firebase UID
2. Driver clicks "START TRIP" → `watchPosition` activates
3. Every 5 seconds, the app sends `{lat, lng, accuracy}` to Firestore at `bus_locations/{driverId}`
4. Each 5-second sync is **forced** (no distance-based skipping) to ensure the highest live accuracy
5. The Sync Status badge shows 🟢 Live / 🔴 Sync Error in real-time

## 6. Important Notes

- **HTTPS Required**: Geolocation API only works over HTTPS (Vercel provides this automatically)
- **No Express Server on Vercel**: The app uses Firestore directly from the client. The Express server (`server/index.mjs`) is only for local development. Route data falls back to hardcoded data when the API is unreachable.
- **Background Tabs**: Mobile browsers may suspend JS when the app is in background. Drivers should keep the screen on.
