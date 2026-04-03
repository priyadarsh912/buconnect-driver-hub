import { useState, useEffect } from "react";

interface GeolocationState {
  lat: number | null;
  lng: number | null;
  accuracy: number | null;
  timestamp: number | null;
  error: string | null;
  loading: boolean;
}

export function useGeolocation(enabled: boolean = true) {
  const [state, setState] = useState<GeolocationState>({
    lat: null,
    lng: null,
    accuracy: null,
    timestamp: null,
    error: null,
    loading: enabled,
  });

  useEffect(() => {
    if (!enabled) {
      setState(prev => ({ ...prev, loading: false }));
      return;
    }

    if (!navigator.geolocation) {
      setState({
        lat: null,
        lng: null,
        accuracy: null,
        timestamp: null,
        error: "Geolocation is not supported by your browser",
        loading: false,
      });
      return;
    }

    const handleSuccess = (position: GeolocationPosition) => {
      setState({
        lat: position.coords.latitude,
        lng: position.coords.longitude,
        accuracy: position.coords.accuracy,
        timestamp: position.timestamp,
        error: null,
        loading: false,
      });
    };

    const handleError = (error: GeolocationPositionError) => {
      let errorMessage = error.message;
      if (error.code === error.PERMISSION_DENIED) {
        errorMessage = "Location permission denied. Please enable GPS in settings.";
      } else if (error.code === error.POSITION_UNAVAILABLE) {
        errorMessage = "Position unavailable. Ensure GPS is active.";
      } else if (error.code === error.TIMEOUT) {
        errorMessage = "Geolocation request timed out.";
      }
      
      setState(prev => ({
        ...prev,
        error: errorMessage,
        loading: false,
      }));
    };

    const watchId = navigator.geolocation.watchPosition(handleSuccess, handleError, {
      enableHighAccuracy: true,
      timeout: 10000,
      maximumAge: 0, // Force fresh data for production driver hub
    });

    return () => navigator.geolocation.clearWatch(watchId);
  }, [enabled]);

  return state;
}
