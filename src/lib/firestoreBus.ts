import { collection, doc, onSnapshot, query, serverTimestamp, setDoc } from "firebase/firestore";
import { geohashForLocation } from "geofire-common";
import { getDb, getAuthService } from "./firebase";

// Cache to store last successful update to avoid redundant writes
let lastPublishedLocation: { lat: number, lng: number, time: number } | null = null;
const SIGNIFICANT_DISTANCE_METERS = 0; // Always update as requested
const FORCE_UPDATE_MS = 5000; // Update every 5s forcing sync

/**
 * Calculates distance between two points in meters (Haversine formula approximation)
 */
function getDistance(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371e3; // metres
  const φ1 = (lat1 * Math.PI) / 180;
  const φ2 = (lat2 * Math.PI) / 180;
  const Δφ = ((lat2 - lat1) * Math.PI) / 180;
  const Δλ = ((lon2 - lon1) * Math.PI) / 180;

  const a = Math.sin(Δφ / 2) * Math.sin(Δφ / 2) +
            Math.cos(φ1) * Math.cos(φ2) *
            Math.sin(Δλ / 2) * Math.sin(Δλ / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

  return R * c;
}

export async function upsertBusLocation({
  busId,
  lat,
  lng,
  accuracy,
}: {
  busId: string;
  lat: number;
  lng: number;
  accuracy?: number | null;
}) {
  try {
    const db = getDb();
    const auth = getAuthService();
    const driverId = auth?.currentUser?.uid;

    if (!db) throw new Error("Firestore not initialized");
    if (!driverId) throw new Error("Not authenticated");

    // Check if update is significant enough
    const now = Date.now();
    if (lastPublishedLocation) {
      const dist = getDistance(lat, lng, lastPublishedLocation.lat, lastPublishedLocation.lng);
      const timeSinceLast = now - lastPublishedLocation.time;
      
      if (dist < SIGNIFICANT_DISTANCE_METERS && timeSinceLast < FORCE_UPDATE_MS) {
        console.log(`[Sync] Skipping update (dist: ${dist.toFixed(1)}m, time: ${Math.round(timeSinceLast/1000)}s)`);
        return true; // Consider it a success
      }
    }

    console.log(`[Sync] Publishing to Firestore for driver: ${driverId}...`);
    const geohash = geohashForLocation([lat, lng]);
    const ref = doc(db, "bus_locations", driverId);
    
    const data = {
      busId,
      driverId,
      lat,
      lng,
      latitude: lat,
      longitude: lng,
      accuracy: accuracy || null,
      geohash,
      lastUpdated: serverTimestamp(),
      timestamp: serverTimestamp(),
      online: true,
    };

    await setDoc(ref, data, { merge: true });
    
    lastPublishedLocation = { lat, lng, time: now };
    console.log(`[Sync] Successfully updated Firestore at ${new Date().toLocaleTimeString()}`);
    return true;
  } catch (error: any) {
    console.error(`[Sync] Error updating Firestore (${error.code || 'unknown'}):`, error.message);
    if (error.code === 'permission-denied') {
      console.error("CRITICAL: Permission Denied. Check Firestore Rules for 'bus_locations' collection.");
    }
    return false;
  }
}

export function subscribeToBusLocations(callback: (locations: any[]) => void) {
  const db = getDb();
  if (!db) return () => {};

  const q = query(collection(db, "bus_locations"));
  return onSnapshot(q, (snapshot) => {
    const locations = snapshot.docs.map(doc => ({
      id: doc.id,
      ...doc.data()
    }));
    callback(locations);
  });
}
