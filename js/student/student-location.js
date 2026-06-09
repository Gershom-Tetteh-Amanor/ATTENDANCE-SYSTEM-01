/* student-location.js — GPS location and directions for Student Dashboard with Icons */
'use strict';

const STUDENT_LOCATION = (() => {
  const core = () => window.STUDENT_CORE;
  let audioContext = null;

  function initAudio() {
    if (!audioContext && typeof Audio !== 'undefined') {
      audioContext = new (window.AudioContext || window.webkitAudioContext)();
    }
  }

  async function playNotificationSound() {
    try {
      initAudio();
      if (audioContext) {
        if (audioContext.state === 'suspended') {
          await audioContext.resume();
        }
        const oscillator = audioContext.createOscillator();
        const gainNode = audioContext.createGain();
        oscillator.connect(gainNode);
        gainNode.connect(audioContext.destination);
        oscillator.frequency.value = 880;
        gainNode.gain.value = 0.3;
        oscillator.start();
        gainNode.gain.exponentialRampToValueAtTime(0.00001, audioContext.currentTime + 1.5);
        oscillator.stop(audioContext.currentTime + 1.5);
        setTimeout(() => {
          const osc2 = audioContext.createOscillator();
          const gain2 = audioContext.createGain();
          osc2.connect(gain2);
          gain2.connect(audioContext.destination);
          osc2.frequency.value = 880;
          gain2.gain.value = 0.3;
          osc2.start();
          gain2.gain.exponentialRampToValueAtTime(0.00001, audioContext.currentTime + 1);
          osc2.stop(audioContext.currentTime + 1);
        }, 800);
      }
    } catch(e) { console.warn('Could not play sound:', e); }
  }

  async function playReminderSound() {
    try {
      initAudio();
      if (audioContext) {
        if (audioContext.state === 'suspended') {
          await audioContext.resume();
        }
        const oscillator = audioContext.createOscillator();
        const gainNode = audioContext.createGain();
        oscillator.connect(gainNode);
        gainNode.connect(audioContext.destination);
        oscillator.frequency.value = 523.25;
        gainNode.gain.value = 0.2;
        oscillator.start();
        gainNode.gain.exponentialRampToValueAtTime(0.00001, audioContext.currentTime + 1);
        oscillator.stop(audioContext.currentTime + 1);
      }
    } catch(e) { console.warn('Could not play reminder sound:', e); }
  }

  async function requestAudioPermission() {
    try {
      initAudio();
      if (audioContext && audioContext.state === 'suspended') {
        await audioContext.resume();
        console.log('[AUDIO] Audio context resumed');
      }
    } catch(e) { console.warn('Could not resume audio:', e); }
  }

  function calculateDistance(lat1, lon1, lat2, lon2) {
    const R = 6371e3;
    const φ1 = lat1 * Math.PI / 180;
    const φ2 = lat2 * Math.PI / 180;
    const Δφ = (lat2 - lat1) * Math.PI / 180;
    const Δλ = (lon2 - lon1) * Math.PI / 180;
    const a = Math.sin(Δφ/2) * Math.sin(Δφ/2) + Math.cos(φ1) * Math.cos(φ2) * Math.sin(Δλ/2) * Math.sin(Δλ/2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
  }

  async function getCurrentPosition() {
    return new Promise((resolve, reject) => {
      if (!navigator.geolocation) {
        reject(new Error('Geolocation not supported'));
        return;
      }
      navigator.geolocation.getCurrentPosition(resolve, reject, {
        enableHighAccuracy: true,
        timeout: 10000,
        maximumAge: 0
      });
    });
  }

  async function showLocationDirections(lecturerLat, lecturerLng, lecturerName, courseCode) {
    try {
      const position = await getCurrentPosition();
      const userLat = position.coords.latitude;
      const userLng = position.coords.longitude;
      const distance = calculateDistance(userLat, userLng, lecturerLat, lecturerLng);
      const distanceKm = (distance / 1000).toFixed(1);
      const distanceM = Math.round(distance);
      
      let distanceText = distanceKm >= 1 ? `${distanceKm} km away` : `${distanceM} meters away`;
      
      const modalContent = `
        <div style="text-align: center;">
          <div style="font-size: 48px; margin-bottom: 10px;"><i class="fas fa-map-marker-alt"></i></div>
          <h3><i class="fas fa-book"></i> ${core().escapeHtml(courseCode)} - ${core().escapeHtml(lecturerName)}</h3>
          <div class="inner-panel" style="margin: 15px 0;">
            <p><strong><i class="fas fa-location-dot"></i> Your Location:</strong></p>
            <p style="font-family: monospace; font-size: 12px;">${userLat.toFixed(6)}, ${userLng.toFixed(6)}</p>
            <p><strong><i class="fas fa-chalkboard-user"></i> Lecturer's Location:</strong></p>
            <p style="font-family: monospace; font-size: 12px;">${lecturerLat.toFixed(6)}, ${lecturerLng.toFixed(6)}</p>
            <hr>
            <p><strong><i class="fas fa-route"></i> Distance:</strong> <span style="color: var(--ug); font-weight: bold;">${distanceText}</span></p>
          </div>
          <div style="display: flex; gap: 10px; justify-content: center; flex-wrap: wrap;">
            <button class="btn btn-ug" onclick="window.open('https://www.google.com/maps/dir/?api=1&destination=${lecturerLat},${lecturerLng}&travelmode=walking', '_blank')"><i class="fas fa-walking"></i> Get Walking Directions</button>
            <button class="btn btn-secondary" onclick="window.open('https://www.google.com/maps/dir/?api=1&destination=${lecturerLat},${lecturerLng}&travelmode=driving', '_blank')"><i class="fas fa-car"></i> Get Driving Directions</button>
            <button class="btn btn-outline" onclick="window.open('https://www.google.com/maps/@${lecturerLat},${lecturerLng},17z', '_blank')"><i class="fas fa-map"></i> View on Map</button>
          </div>
        </div>
      `;
      await MODAL.alert(`<i class="fas fa-directions"></i> Directions to ${courseCode} Class`, modalContent, { icon: '<i class="fas fa-map"></i>', btnLabel: 'Close', width: '550px' });
    } catch(err) {
      const modalContent = `
        <div style="text-align: center;">
          <div class="strip-amber" style="margin-bottom: 15px;">
            <strong><i class="fas fa-exclamation-triangle"></i> Could not get your current location</strong><br>
            Please enable location services or manually open maps.
          </div>
          <div class="inner-panel">
            <p><strong><i class="fas fa-chalkboard-user"></i> Lecturer's Location:</strong></p>
            <p style="font-family: monospace;">${lecturerLat.toFixed(6)}, ${lecturerLng.toFixed(6)}</p>
          </div>
          <button class="btn btn-ug" onclick="window.open('https://www.google.com/maps?q=${lecturerLat},${lecturerLng}', '_blank')"><i class="fas fa-map"></i> Open in Google Maps</button>
        </div>
      `;
      await MODAL.alert(`<i class="fas fa-map-marker-alt"></i> ${courseCode} Class Location`, modalContent, { icon: '<i class="fas fa-map"></i>', btnLabel: 'Close', width: '450px' });
    }
  }

  return {
    initAudio,
    playNotificationSound,
    playReminderSound,
    requestAudioPermission,
    calculateDistance,
    getCurrentPosition,
    showLocationDirections
  };
})();

window.STUDENT_LOCATION = STUDENT_LOCATION;
