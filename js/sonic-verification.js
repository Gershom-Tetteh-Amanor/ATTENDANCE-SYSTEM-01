/* sonic-verification.js — Ultrasonic verification module */
'use strict';

const SONIC_VERIFICATION = (() => {
  
  const CONFIG = {
    FREQUENCY: 20000,
    FREQUENCY_TOLERANCE: 200,
    CHIRP_DURATION_MS: 150,
    CHIRP_INTERVAL_MS: 800,
    LISTEN_DURATION_MS: 4000,
    MIN_SIGNAL_STRENGTH: 0.25,
    REQUIRED_DETECTIONS: 2,
    BROADCAST_VOLUME: 0.9
  };
  
  let audioContext = null;
  let isBroadcasting = false;
  let broadcastInterval = null;
  let currentSessionId = null;
  let currentGainNode = null;
  
  // Memory storage for broadcast status (avoids Firebase permission issues)
  const activeBroadcasts = new Map();
  
  // ============================================
  // CHECK AUDIO SUPPORT
  // ============================================
  
  async function checkAudioSupport() {
    try {
      if (!window.AudioContext && !window.webkitAudioContext) {
        return { supported: false, reason: 'Web Audio API not supported in this browser' };
      }
      
      // Test creating a context
      const testCtx = new (window.AudioContext || window.webkitAudioContext)();
      await testCtx.close();
      
      return { supported: true };
    } catch (err) {
      return { supported: false, reason: err.message };
    }
  }
  
  // ============================================
  // START BROADCAST
  // ============================================
  
  async function startBroadcast(sessionId) {
    console.log('[SONIC] startBroadcast called with sessionId:', sessionId);
    
    // Don't proceed if sessionId is null or undefined
    if (!sessionId) {
      console.log('[SONIC] No session ID provided, waiting for session ID');
      // Just initialize audio but don't store yet
      try {
        const audioSupport = await checkAudioSupport();
        if (!audioSupport.supported) {
          return { success: false, reason: audioSupport.reason };
        }
        
        audioContext = new (window.AudioContext || window.webkitAudioContext)({
          sampleRate: 44100
        });
        
        if (audioContext.state === 'suspended') {
          await audioContext.resume();
        }
        
        currentGainNode = audioContext.createGain();
        currentGainNode.gain.value = CONFIG.BROADCAST_VOLUME;
        currentGainNode.connect(audioContext.destination);
        
        console.log('[SONIC] Audio ready, waiting for session ID');
        return { success: true, pending: true, message: 'Audio ready, waiting for session ID' };
        
      } catch (err) {
        console.error('[SONIC] Audio init error:', err);
        return { success: false, reason: err.message };
      }
    }
    
    console.log('[SONIC] Starting broadcast for session:', sessionId);
    currentSessionId = sessionId;
    
    try {
      const audioSupport = await checkAudioSupport();
      if (!audioSupport.supported) {
        return { success: false, reason: audioSupport.reason };
      }
      
      if (!audioContext) {
        audioContext = new (window.AudioContext || window.webkitAudioContext)({
          sampleRate: 44100
        });
        
        if (audioContext.state === 'suspended') {
          await audioContext.resume();
        }
        
        currentGainNode = audioContext.createGain();
        currentGainNode.gain.value = CONFIG.BROADCAST_VOLUME;
        currentGainNode.connect(audioContext.destination);
      }
      
      isBroadcasting = true;
      
      // Start chirping
      if (broadcastInterval) {
        clearInterval(broadcastInterval);
      }
      
      broadcastInterval = setInterval(() => {
        if (isBroadcasting && currentSessionId === sessionId) {
          emitChirp();
        }
      }, CONFIG.CHIRP_INTERVAL_MS);
      
      // Store in memory only (Firebase optional)
      activeBroadcasts.set(sessionId, {
        active: true,
        frequency: CONFIG.FREQUENCY,
        startedAt: Date.now()
      });
      
      // Try to store in Firebase, but don't fail if permission denied
      try {
        if (typeof DB !== 'undefined' && DB.set) {
          await DB.set(`sonicBroadcast/${sessionId}`, {
            active: true,
            frequency: CONFIG.FREQUENCY,
            startedAt: Date.now()
          });
          console.log('[SONIC] Broadcast status saved to Firebase');
        }
      } catch (firebaseErr) {
        console.warn('[SONIC] Could not write to Firebase (non-critical):', firebaseErr.message);
        // Continue anyway - memory storage is sufficient
      }
      
      console.log('[SONIC] Broadcast started at', CONFIG.FREQUENCY, 'Hz');
      return { success: true, frequency: CONFIG.FREQUENCY };
      
    } catch (err) {
      console.error('[SONIC] Broadcast start error:', err);
      return { success: false, reason: err.message };
    }
  }
  
  // ============================================
  // EMIT CHIRP
  // ============================================
  
  function emitChirp() {
    if (!audioContext || !currentGainNode || audioContext.state !== 'running') {
      return;
    }
    
    try {
      const durationSec = CONFIG.CHIRP_DURATION_MS / 1000;
      const sampleRate = audioContext.sampleRate;
      const samples = Math.floor(durationSec * sampleRate);
      const buffer = audioContext.createBuffer(1, samples, sampleRate);
      const data = buffer.getChannelData(0);
      
      const startFreq = CONFIG.FREQUENCY - 100;
      const endFreq = CONFIG.FREQUENCY + 100;
      
      for (let i = 0; i < samples; i++) {
        const t = i / sampleRate;
        const currentFreq = startFreq + (endFreq - startFreq) * (t / durationSec);
        
        let envelope = 1;
        const fadeTime = 0.01;
        if (t < fadeTime) envelope = t / fadeTime;
        else if (t > durationSec - fadeTime) envelope = (durationSec - t) / fadeTime;
        
        data[i] = Math.sin(2 * Math.PI * currentFreq * t) * envelope * 0.6;
      }
      
      const source = audioContext.createBufferSource();
      source.buffer = buffer;
      source.connect(currentGainNode);
      source.start();
      
      // Clean up source when done
      source.onended = () => {
        source.disconnect();
      };
      
    } catch (err) {
      console.warn('[SONIC] Chirp emission failed:', err);
    }
  }
  
  // ============================================
  // UPDATE SESSION ID
  // ============================================
  
  async function updateSessionId(sessionId) {
    if (!sessionId) {
      console.log('[SONIC] No session ID provided');
      return;
    }
    
    console.log('[SONIC] Updating session ID to:', sessionId);
    currentSessionId = sessionId;
    
    // Start the actual broadcast now that we have a session ID
    if (!isBroadcasting) {
      isBroadcasting = true;
      
      if (broadcastInterval) {
        clearInterval(broadcastInterval);
      }
      
      broadcastInterval = setInterval(() => {
        if (isBroadcasting && currentSessionId === sessionId) {
          emitChirp();
        }
      }, CONFIG.CHIRP_INTERVAL_MS);
    }
    
    // Store in memory
    activeBroadcasts.set(sessionId, {
      active: true,
      frequency: CONFIG.FREQUENCY,
      startedAt: Date.now()
    });
    
    // Try to store in Firebase (non-critical)
    try {
      if (typeof DB !== 'undefined' && DB.set) {
        await DB.set(`sonicBroadcast/${sessionId}`, {
          active: true,
          frequency: CONFIG.FREQUENCY,
          startedAt: Date.now()
        });
      }
    } catch (err) {
      console.warn('[SONIC] Firebase write skipped:', err.message);
    }
    
    console.log('[SONIC] Broadcast active for session:', sessionId);
  }
  
  // ============================================
  // CHECK IF BROADCAST ACTIVE
  // ============================================
  
  function isBroadcastActive(sessionId) {
    const broadcast = activeBroadcasts.get(sessionId);
    return broadcast && broadcast.active === true;
  }
  
  // ============================================
  // STOP BROADCAST
  // ============================================
  
  function stopBroadcast(sessionId) {
    console.log('[SONIC] Stopping broadcast for session:', sessionId || currentSessionId);
    
    isBroadcasting = false;
    
    if (broadcastInterval) {
      clearInterval(broadcastInterval);
      broadcastInterval = null;
    }
    
    if (currentGainNode) {
      try {
        currentGainNode.disconnect();
      } catch(e) {}
      currentGainNode = null;
    }
    
    if (audioContext) {
      try {
        audioContext.close();
      } catch(e) {}
      audioContext = null;
    }
    
    const targetId = sessionId || currentSessionId;
    if (targetId) {
      activeBroadcasts.delete(targetId);
      
      // Try to update Firebase (non-critical)
      try {
        if (typeof DB !== 'undefined' && DB.set) {
          DB.set(`sonicBroadcast/${targetId}`, { active: false });
        }
      } catch (err) {
        // Ignore
      }
    }
    
    currentSessionId = null;
    console.log('[SONIC] Broadcast stopped');
  }
  
  // ============================================
  // VERIFY PROXIMITY (Student side)
  // ============================================
  
  async function verifyProximity(sessionId) {
    console.log('[SONIC] Starting verification for session:', sessionId);
    
    // Check memory first (faster)
    if (!isBroadcastActive(sessionId)) {
      // Fallback to Firebase check
      try {
        if (typeof DB !== 'undefined' && DB.get) {
          const broadcastInfo = await DB.get(`sonicBroadcast/${sessionId}`);
          if (!broadcastInfo || !broadcastInfo.active) {
            return { 
              verified: false, 
              reason: 'No active ultrasonic broadcast. Please inform your lecturer.'
            };
          }
        }
      } catch (err) {
        // If Firebase fails but memory says active, trust memory
        console.warn('[SONIC] Firebase read failed, trusting memory');
      }
    }
    
    // Request microphone access
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
          sampleRate: { ideal: 44100 }
        }
      });
      console.log('[SONIC] Microphone access granted');
    } catch (err) {
      console.error('[SONIC] Microphone error:', err);
      let errorMessage = 'Microphone access required for ultrasonic verification.';
      if (err.name === 'NotAllowedError') {
        errorMessage = 'Microphone permission denied. Please grant microphone access in your browser settings and refresh.';
      } else if (err.name === 'NotFoundError') {
        errorMessage = 'No microphone found on this device. Ultrasonic verification requires a microphone.';
      }
      return { verified: false, reason: errorMessage, permissionError: true };
    }
    
    // Create audio context for analysis
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const source = ctx.createMediaStreamSource(stream);
    const analyzer = ctx.createAnalyser();
    analyzer.fftSize = 4096;
    analyzer.smoothingTimeConstant = 0.15;
    
    source.connect(analyzer);
    
    const bufferLength = analyzer.frequencyBinCount;
    const dataArray = new Uint8Array(bufferLength);
    const sampleRate = ctx.sampleRate;
    
    const targetBin = Math.floor(CONFIG.FREQUENCY * bufferLength / sampleRate);
    const toleranceBins = Math.floor(CONFIG.FREQUENCY_TOLERANCE * bufferLength / sampleRate);
    
    console.log('[SONIC] Listening for', CONFIG.FREQUENCY, 'Hz (±', CONFIG.FREQUENCY_TOLERANCE, 'Hz)');
    
    const result = await new Promise((resolve) => {
      let maxSignalStrength = 0;
      let chirpDetections = [];
      const startTime = Date.now();
      let animationId = null;
      
      function analyzeFrame() {
        const elapsed = Date.now() - startTime;
        
        if (elapsed >= CONFIG.LISTEN_DURATION_MS) {
          const hasMultipleDetections = chirpDetections.length >= CONFIG.REQUIRED_DETECTIONS;
          const hasStrongSignal = maxSignalStrength >= CONFIG.MIN_SIGNAL_STRENGTH;
          
          resolve({
            verified: hasMultipleDetections && hasStrongSignal,
            signalStrength: Math.round(maxSignalStrength * 100),
            detectionCount: chirpDetections.length,
            requiredDetections: CONFIG.REQUIRED_DETECTIONS,
            reason: hasMultipleDetections && hasStrongSignal ? 'Ultrasonic signal detected' : 'No ultrasonic signal detected'
          });
          return;
        }
        
        analyzer.getByteFrequencyData(dataArray);
        
        let maxInRange = 0;
        const startBin = Math.max(0, targetBin - toleranceBins);
        const endBin = Math.min(bufferLength - 1, targetBin + toleranceBins);
        
        for (let i = startBin; i <= endBin; i++) {
          const strength = dataArray[i] / 255;
          maxInRange = Math.max(maxInRange, strength);
        }
        
        if (maxInRange > maxSignalStrength) {
          maxSignalStrength = maxInRange;
        }
        
        if (maxInRange > CONFIG.MIN_SIGNAL_STRENGTH) {
          const lastDetection = chirpDetections[chirpDetections.length - 1];
          if (!lastDetection || (elapsed - lastDetection.timestamp) > 500) {
            chirpDetections.push({ timestamp: elapsed, strength: maxInRange });
            console.log('[SONIC] Chirp detected at', elapsed, 'ms, strength:', Math.round(maxInRange * 100) + '%');
          }
        }
        
        animationId = requestAnimationFrame(analyzeFrame);
      }
      
      analyzeFrame();
      
      // Cleanup on timeout
      setTimeout(() => {
        if (animationId) {
          cancelAnimationFrame(animationId);
        }
      }, CONFIG.LISTEN_DURATION_MS + 100);
    });
    
    // Cleanup
    try {
      source.disconnect();
      analyzer.disconnect();
      stream.getTracks().forEach(track => track.stop());
      await ctx.close();
    } catch(e) {
      console.warn('[SONIC] Cleanup error:', e);
    }
    
    console.log('[SONIC] Verification result:', result.verified ? 'PASSED' : 'FAILED', 
                'Strength:', result.signalStrength + '%', 
                'Detections:', result.detectionCount);
    
    return result;
  }
  
  // ============================================
  // CLEANUP
  // ============================================
  
  function cleanup() {
    stopBroadcast();
  }
  
  // ============================================
  // EXPORTS
  // ============================================
  
  return {
    startBroadcast,
    stopBroadcast,
    updateSessionId,
    verifyProximity,
    isBroadcastActive,
    checkAudioSupport,
    cleanup,
    CONFIG
  };
})();

window.SONIC_VERIFICATION = SONIC_VERIFICATION;
console.log('[SONIC_VERIFICATION] Module loaded (memory mode with Firebase fallback)');
