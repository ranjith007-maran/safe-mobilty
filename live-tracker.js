(function () {
    'use strict';

    // ── CONFIG & STATE ──
    let map = null;
    let userMarker = null;
    let trackerActive = true;
    const tripData = JSON.parse(localStorage.getItem('safeMobilityTrip')) || null;

    if (!tripData) {
        window.location.href = 'index.html';
        return;
    }

    // ── DOM ELEMENTS ──
    const crowdStatus = document.getElementById('crowd-status');
    const currentTimeEl = document.getElementById('current-time');
    const locationText = document.getElementById('location-text');
    const btnShare = document.getElementById('btn-share');
    const btnSOS = document.getElementById('btn-sos-trigger');
    const shareModal = document.getElementById('share-modal');
    const shareUrl = document.getElementById('share-url');
    const btnCopy = document.getElementById('btn-copy');
    const btnCloseShare = document.getElementById('btn-close-share');

    // ═══════════════════════════════════════════
    //  INIT
    // ═══════════════════════════════════════════
    function init() {
        initMap();
        startClock();
        updateCrowdLevel();
        setupShare();
        setupSOS();
        startTracking();
        renderSafetyZones();
    }

    function initMap() {
        const center = tripData.dest;
        map = L.map('tracker-map', {
            zoomControl: false,
            attributionControl: false
        }).setView([center.lat, center.lon], 15);

        L.tileLayer('https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png', {
            subdomains: 'abcd',
            maxZoom: 20
        }).addTo(map);

        // Add Destination Marker
        const destIcon = L.divIcon({
            className: '',
            html: '<div style="background:#dc2626;width:24px;height:24px;border-radius:50%;border:4px solid white;box-shadow:0 0 10px rgba(0,0,0,0.3)"></div>',
            iconSize: [24, 24], iconAnchor: [12, 12]
        });
        L.marker([tripData.dest.lat, tripData.dest.lon], { icon: destIcon }).addTo(map).bindPopup('<b>Destination</b>');

        // User Marker (Simulated)
        const userIcon = L.divIcon({
            className: 'marker-user',
            iconSize: [20, 20], iconAnchor: [10, 10]
        });
        userMarker = L.marker([tripData.start.lat, tripData.start.lon], { icon: userIcon }).addTo(map);
    }

    // ═══════════════════════════════════════════
    //  SAFETY ZONES (Simulated Overlays)
    // ═══════════════════════════════════════════
    function renderSafetyZones() {
        const dest = tripData.dest;

        // Green Zone (Very Safe)
        L.circle([dest.lat, dest.lon], {
            color: '#16a34a', fillColor: '#16a34a', fillOpacity: 0.15, radius: 400
        }).addTo(map).bindPopup('Safe Zone: High Police Presence');

        // Yellow Zone (Moderate)
        L.circle([dest.lat + 0.005, dest.lon + 0.005], {
            color: '#f59e0b', fillColor: '#f59e0b', fillOpacity: 0.2, radius: 300
        }).addTo(map).bindPopup('Caution: Low Lighting Area');

        // Red Zone (Alert)
        L.circle([dest.lat - 0.008, dest.lon + 0.003], {
            color: '#dc2626', fillColor: '#dc2626', fillOpacity: 0.2, radius: 250
        }).addTo(map).bindPopup('Alert: Historically Isolated Zone');
    }

    // ═══════════════════════════════════════════
    //  TRACKING & SIMULATION
    // ═══════════════════════════════════════════
    function startTracking() {
        let step = 0;
        const totalSteps = 100;
        const start = tripData.start;
        const dest = tripData.dest;

        // Simulate movement from Start to Destination
        const interval = setInterval(() => {
            if (!trackerActive) return;

            step++;
            const progress = step / totalSteps;
            const curLat = start.lat + (dest.lat - start.lat) * progress + (Math.random() * 0.0001);
            const curLon = start.lon + (dest.lon - start.lon) * progress + (Math.random() * 0.0001);

            userMarker.setLatLng([curLat, curLon]);
            locationText.innerText = `Approaching ${tripData.dest.name.split(',')[0]}...`;

            if (progress >= 1) clearInterval(interval);
        }, 3000);

        // Geolocation attempt
        if ("geolocation" in navigator) {
            navigator.geolocation.watchPosition((pos) => {
                console.log('Real location detected, but simulating for safety demo.');
            }, err => console.warn(err));
        }
    }

    // ═══════════════════════════════════════════
    //  ANALYTICS (Crowd, Time)
    // ═══════════════════════════════════════════
    function startClock() {
        setInterval(() => {
            const now = new Date();
            currentTimeEl.innerText = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        }, 1000);
    }

    function updateCrowdLevel() {
        const hour = new Date().getHours();
        let level = "Medium";
        let color = "#f59e0b";

        if (hour >= 8 && hour <= 20) {
            level = "High";
            color = "#4ade80";
        } else if (hour > 22 || hour < 5) {
            level = "Low";
            color = "#94a3b8";
        }

        crowdStatus.innerText = level;
        document.querySelector('.pulse-icon').style.background = color;
    }

    // ═══════════════════════════════════════════
    //  INTERACTIONS (Share, SOS)
    // ═══════════════════════════════════════════
    function setupShare() {
        btnShare.onclick = () => {
            const baseUrl = window.location.href.split('?')[0];
            const url = `${baseUrl}?share=true&to=${encodeURIComponent(tripData.dest.name)}`;
            shareUrl.value = url;
            shareModal.classList.remove('hidden');
        };

        btnCopy.onclick = () => {
            shareUrl.select();
            document.execCommand('copy');
            btnCopy.innerText = 'Copied!';
            setTimeout(() => btnCopy.innerText = 'Copy', 2000);
        };

        btnCloseShare.onclick = () => shareModal.classList.add('hidden');
    }

    function setupSOS() {
        btnSOS.onclick = () => {
            if (confirm('🚨 EMERGENCY SOS ACTIVATED!\n\nThis will send your current location to nearest police station and emergency contacts. Proceed?')) {
                alert('SOS Signal Sent. Police dispatched to your current coordinates.');
            }
        };
    }

    init();

})();
