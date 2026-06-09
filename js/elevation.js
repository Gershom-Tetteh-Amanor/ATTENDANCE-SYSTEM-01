/* elevation.js — Altitude verification for GPS anti-cheat
   SECURITY: Cross-references device altitude against known ground elevation
   of the lecture venue via Open-Elevation API to detect GPS spoofing.
*/
'use strict';

const ELEVATION = (() => {
  const OPEN_ELEVATION_URL = 'https://api.open-elevation.com/api/v1/lookup';
  const MAX_ALTITUDE_ABOVE_GROUND = 5; //15; // metres — allows up to 3rd floor
  const elevationCache = new Map();

  async function getGroundElevation(lat, lng) {
    const key = `${lat.toFixed(3)},${lng.toFixed(3)}`;
    if (elevationCache.has(key)) return elevationCache.get(key);
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 5000);
      const res = await fetch(OPEN_ELEVATION_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ locations: [{ latitude: lat, longitude: lng }] }),
        signal: ctrl.signal
      });
      clearTimeout(timer);
      if (!res.ok) throw new Error('Elevation API HTTP ' + res.status);
      const data = await res.json();
      const elev = data.results[0].elevation;
      elevationCache.set(key, elev);
      return elev;
    } catch(err) {
      console.warn('[ELEVATION] API unavailable:', err.message);
      return null; // Graceful degradation — don't block check-in
    }
  }

  async function getDeviceAltitude() {
    return new Promise((resolve) => {
      if (!navigator.geolocation) { resolve(null); return; }
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const alt = pos.coords.altitude;
          const acc = pos.coords.altitudeAccuracy;
          if (alt !== null && acc !== null && acc < 25) {
            resolve({ altitude: alt, accuracy: acc, source: 'gps' });
          } else {
            resolve(null);
          }
        },
        () => resolve(null),
        { enableHighAccuracy: true, timeout: 8000, maximumAge: 0 }
      );
    });
  }

  async function getBarometricAltitude() {
    if (!('PressureSensor' in window)) return null;
    try {
      const sensor = new window.PressureSensor({ frequency: 1 });
      return new Promise((resolve) => {
        let done = false;
        const cleanup = () => { try { sensor.stop(); } catch{} };
        sensor.addEventListener('reading', () => {
          if (done) return; done = true;
          const SEA_LEVEL_PA = 101325;
          const alt = 44330 * (1 - Math.pow(sensor.pressure / (SEA_LEVEL_PA / 100), 0.1903));
          cleanup();
          resolve({ altitude: alt, source: 'barometer' });
        });
        sensor.addEventListener('error', () => { cleanup(); resolve(null); });
        sensor.start();
        setTimeout(() => { if (!done) { done = true; cleanup(); resolve(null); } }, 3000);
      });
    } catch { return null; }
  }

  async function validateAltitude(sessionLat, sessionLng) {
    const groundElev = await getGroundElevation(sessionLat, sessionLng);
    if (groundElev === null) {
      return { valid: true, skipped: true, reason: 'elevation_api_unavailable' };
    }

    const baroAlt = await getBarometricAltitude();
    const gpsAlt  = await getDeviceAltitude();
    const altData = baroAlt || gpsAlt;

    if (!altData) {
      return { valid: true, skipped: true, reason: 'device_no_altitude' };
    }

    const aboveGround = altData.altitude - groundElev;

    if (aboveGround > MAX_ALTITUDE_ABOVE_GROUND + 20) {
      return {
        valid: false,
        reason: 'altitude_too_high',
        details: {
          deviceAltitude: Math.round(altData.altitude),
          groundElevation: Math.round(groundElev),
          altitudeAboveGround: Math.round(aboveGround),
          threshold: MAX_ALTITUDE_ABOVE_GROUND,
          source: altData.source
        }
      };
    }

    return {
      valid: true,
      details: {
        deviceAltitude: Math.round(altData.altitude),
        groundElevation: Math.round(groundElev),
        altitudeAboveGround: Math.round(aboveGround),
        source: altData.source
      }
    };
  }

  return { validateAltitude, getGroundElevation, getDeviceAltitude };
})();

window.ELEVATION = ELEVATION;
console.log('[ELEVATION] Altitude verification module loaded');
