import { useCallback, useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { Play, StopCircle, AlertTriangle, Asterisk, ChevronRight, Bell } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ThemeToggle } from "@/components/ThemeToggle";
import MobileLayout from "@/components/MobileLayout";
import { DriverMapRoute } from "@/components/DriverMap";
import driverAvatar from "@/assets/driver-avatar.png";
import { fetchRoute, postVehicleLocation } from "@/lib/api";
import { upsertBusLocation } from "@/lib/firestoreBus";
import { useGeolocation } from "@/hooks/useGeolocation";
import { getAuthService } from "@/lib/firebase";
import type { User } from "firebase/auth";

const ROUTE_ID = "204C";

const DELAY_OPTIONS = [5, 10, 15, 20, 30] as const;

const Dashboard = () => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [tripActive, setTripActive] = useState(false);
  const [delayOpen, setDelayOpen] = useState(false);
  const [delayMinutes, setDelayMinutes] = useState<number>(10);
  const [delayNote, setDelayNote] = useState("");
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);

  // Always track location so it's ready when trip starts
  const { lat, lng, accuracy, error } = useGeolocation(true);
  const userLocation = lat && lng ? { lat, lng } : null;
  const [lastSynced, setLastSynced] = useState<Date | null>(null);
  const [firestoreSynced, setFirestoreSynced] = useState<boolean>(true);
  const [syncError, setSyncError] = useState<string | null>(null);

  // Refs to hold latest values for the interval callback (avoids stale closures)
  const locationRef = useRef<{ lat: number; lng: number; accuracy: number | null } | null>(null);
  const authUserRef = useRef<User | null>(null);
  const routeDataRef = useRef<any>(null);

  // Keep refs in sync with state
  useEffect(() => {
    locationRef.current = lat && lng ? { lat, lng, accuracy } : null;
  }, [lat, lng, accuracy]);

  useEffect(() => {
    authUserRef.current = authUser;
  }, [authUser]);

  // Authentication Guard — wait for Firebase auth to initialize
  useEffect(() => {
    const auth = getAuthService();
    if (!auth) {
      navigate("/login/driver");
      return;
    }
    const unsub = auth.onAuthStateChanged((user) => {
      setAuthUser(user);
      setAuthReady(true);
      if (!user) {
        navigate("/login/driver");
      }
    });
    return () => unsub();
  }, [navigate]);

  const { data: routeData } = useQuery({
    queryKey: ["route", ROUTE_ID],
    queryFn: () => fetchRoute(ROUTE_ID),
    refetchInterval: 15_000,
  });

  // Keep routeData ref in sync
  useEffect(() => {
    routeDataRef.current = routeData;
  }, [routeData]);

  const nextStop =
    routeData?.stops.find((s) => s.status === "current") ??
    routeData?.stops.find((s) => s.status === "upcoming");

  // The actual sync function — reads from refs to always get fresh data
  const doSync = useCallback(async () => {
    const loc = locationRef.current;
    const user = authUserRef.current;
    const route = routeDataRef.current;

    if (!loc) {
      console.log("[Sync] Waiting for GPS fix...");
      return;
    }
    if (!user?.uid) {
      console.warn("[Sync] No authenticated user. Skipping.");
      setSyncError("Not authenticated");
      return;
    }

    const busId = route?.busId ?? "BC-4029";
    const driverId = user.uid;

    console.log(`[Sync] Sending location: ${loc.lat.toFixed(6)}, ${loc.lng.toFixed(6)}`);

    try {
      const persisted = await upsertBusLocation({
        busId,
        lat: loc.lat,
        lng: loc.lng,
        accuracy: loc.accuracy,
      });

      setFirestoreSynced(persisted);

      if (!persisted) {
        setSyncError("Firestore write failed");
        try {
          await postVehicleLocation({
            lat: loc.lat,
            lng: loc.lng,
            routeId: ROUTE_ID,
            busId,
            driverId,
          });
        } catch {
          console.warn("[Sync] API fallback also failed");
        }
      } else {
        setSyncError(null);
      }

      setLastSynced(new Date());
      queryClient.invalidateQueries({ queryKey: ["route", ROUTE_ID] });
    } catch (err) {
      console.error("[Sync] Unexpected error:", err);
      setSyncError("Sync failed");
    }
  }, [queryClient]);

  // ── THE CORE SYNC LOOP ──
  // Only depends on tripActive. Reads fresh data from refs each tick.
  useEffect(() => {
    if (!tripActive) return;

    console.log("[Sync] Trip started — beginning location sync every 5s");

    // Immediate first sync
    doSync();

    const intervalId = setInterval(() => {
      doSync();
    }, 5000);

    return () => {
      console.log("[Sync] Trip stopped — clearing sync interval");
      clearInterval(intervalId);
    };
  }, [tripActive, doSync]);

  const handleStartTrip = () => {
    if (error) {
      toast.error("Location Error", { description: error });
    }
    if (!authUser) {
      toast.error("Auth Error", { description: "You must be logged in to start a trip." });
      return;
    }
    setTripActive(true);
    toast.success("Trip Started", { description: "Your location is being shared with dispatch." });
  };

  const handleNotifications = () => {
    toast.message("No new notifications from dispatch");
  };

  const submitDelayReport = () => {
    toast.success("Delay reported to dispatch", {
      description: `About ${delayMinutes} min delay${delayNote.trim() ? ` — ${delayNote.trim()}` : ""}.`,
    });
    setDelayOpen(false);
    setDelayNote("");
  };

  return (
    <MobileLayout showHeader={false}>
      <div className="flex flex-col">
        <div className="sticky top-0 z-40 border-b border-border/60 bg-background/95 backdrop-blur-md supports-[backdrop-filter]:bg-background/80">
          <div className="flex items-center justify-between gap-3 px-4 py-2">
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <img
                src={driverAvatar}
                alt="Driver"
                className="h-12 w-12 shrink-0 rounded-full border-2 border-primary object-cover"
              />
              <div className="min-w-0">
                <h2 className="truncate font-bold text-foreground">
                  {authUser?.displayName || authUser?.email?.split('@')[0] || "Driver"}
                </h2>
                <p className="text-xs text-muted-foreground">{authReady && authUser ? "Authenticated" : "Connecting…"}</p>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <ThemeToggle />
              <button
                type="button"
                onClick={handleNotifications}
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-secondary text-muted-foreground transition-colors hover:bg-secondary/80"
                aria-label="Notifications"
              >
                <Bell size={20} />
              </button>
            </div>
          </div>
        </div>

        <div className="space-y-4 px-4 pb-4 pt-4">
          <div className="flex gap-4 rounded-xl bg-secondary px-4 py-3">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Bus ID</p>
              <p className="text-lg font-bold text-primary">{routeData?.busId ?? "BC-4029"}</p>
            </div>
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Route Number</p>
              <p className="text-lg font-bold text-primary">{routeData?.id ?? ROUTE_ID}</p>
            </div>
            <div className="ml-auto text-right">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Status</p>
              <div className="flex items-center gap-1.5 justify-end">
                <div className={`h-2 w-2 rounded-full ${tripActive ? (syncError ? 'bg-destructive' : 'bg-green-500 animate-pulse') : 'bg-muted'}`} />
                <p className="text-xs font-bold text-foreground">
                  {tripActive ? (syncError ? 'Sync Error' : 'Live') : 'Idle'}
                </p>
              </div>
              {lastSynced && tripActive && (
                <p className={`text-[9px] mt-0.5 ${syncError ? 'text-destructive font-medium' : 'text-muted-foreground'}`}>
                  {syncError || `Sync: ${lastSynced.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`}
                </p>
              )}
              {!firestoreSynced && tripActive && !syncError && (
                <p className="text-[9px] text-orange-500 mt-0.5 font-semibold">
                  (Using API Fallback)
                </p>
              )}
            </div>
          </div>

          <div className="w-full">
            <p className="mb-1.5 text-[10px] font-semibold uppercase text-muted-foreground">
              Live map (Real-time tracking enabled)
            </p>
            <DriverMapRoute routeId={ROUTE_ID} userLocation={userLocation} />
          </div>

          <div className="space-y-1 text-center">
            <p className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">Current Route</p>
            <p className="text-xl font-bold text-foreground">{routeData?.label ?? "Chandigarh → Mohali"}</p>
          </div>

          <button
            type="button"
            onClick={() => navigate("/route")}
            className="flex w-full items-center gap-3 rounded-xl border border-border bg-card p-4 text-left transition-colors hover:bg-accent/50"
          >
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-secondary">
              <span className="text-lg text-primary">🚏</span>
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-[10px] font-semibold uppercase text-muted-foreground">Next stop</p>
              <p className="truncate font-semibold text-foreground">{nextStop?.name ?? "Loading…"}</p>
              <p className="truncate text-xs text-primary">
                {nextStop ? `${nextStop.time} · ${nextStop.distance}` : "—"}
              </p>
            </div>
            <ChevronRight size={18} className="shrink-0 text-muted-foreground" />
          </button>

          <div className="flex gap-3">
            <Button
              onClick={handleStartTrip}
              className="h-14 flex-1 gap-2 rounded-2xl text-base font-semibold"
              disabled={tripActive}
            >
              <Play size={20} /> START TRIP
            </Button>
            <Button
              variant="outline"
              onClick={() => {
                setTripActive(false);
                toast.message("Trip ended");
              }}
              className="h-14 flex-1 gap-2 rounded-2xl text-base font-semibold"
              disabled={!tripActive}
            >
              <StopCircle size={20} /> END TRIP
            </Button>
          </div>
          <div className="space-y-1">
            <button
              type="button"
              onClick={() => setDelayOpen(true)}
              className="flex w-full items-center justify-between rounded-xl border border-border bg-card px-4 py-3.5"
            >
              <div className="flex items-center gap-3">
                <AlertTriangle size={20} className="text-muted-foreground" />
                <span className="font-medium text-foreground">Report Delay</span>
              </div>
              <ChevronRight size={18} className="text-muted-foreground" />
            </button>

            <button
              type="button"
              onClick={() => navigate("/emergency")}
              className="flex w-full items-center justify-between rounded-xl border border-border bg-card px-4 py-3.5"
            >
              <div className="flex items-center gap-2">
                <Asterisk size={20} className="text-destructive" />
                <span className="font-semibold text-destructive">EMERGENCY ALERT</span>
              </div>
              <span className="text-destructive">→</span>
            </button>
          </div>
        </div>
      </div>

      <Dialog open={delayOpen} onOpenChange={setDelayOpen}>
        <DialogContent className="max-w-md mx-4">
          <DialogHeader>
            <DialogTitle>Report a delay</DialogTitle>
            <DialogDescription>Dispatch will be notified with your estimate and optional note.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-2">
              <Label>Estimated delay</Label>
              <div className="flex flex-wrap gap-2">
                {DELAY_OPTIONS.map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setDelayMinutes(m)}
                    className={`rounded-full border px-3 py-1.5 text-sm font-medium transition-colors ${
                      delayMinutes === m
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-secondary text-muted-foreground hover:bg-secondary/80"
                    }`}
                  >
                    {m} min
                  </button>
                ))}
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="delay-note">Note (optional)</Label>
              <Textarea
                id="delay-note"
                value={delayNote}
                onChange={(e) => setDelayNote(e.target.value)}
                placeholder="e.g. Traffic at Sector 43"
                className="min-h-[88px] resize-none"
              />
            </div>
          </div>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button type="button" variant="outline" onClick={() => setDelayOpen(false)}>
              Cancel
            </Button>
            <Button type="button" onClick={submitDelayReport}>
              Send report
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </MobileLayout>
  );
};

export default Dashboard;


