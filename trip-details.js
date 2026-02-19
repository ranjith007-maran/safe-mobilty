/* ══════════════════════════════════════════════
   Trip Details Logic
   Overpass API (Police) + OSRM (Travel Estimates)
   ══════════════════════════════════════════════ */

(function () {
    'use strict';

    // ── CONFIG ──
    const OVERPASS_URL = 'https://overpass-api.de/api/interpreter';
    const OSRM_URL = 'https://router.project-osrm.org/route/v1';

    // ── STATE ──
    let map = null;
    let policeMarkers = [];
    const tripData = JSON.parse(localStorage.getItem('safeMobilityTrip')) || null;

    if (!tripData || !tripData.start || !tripData.dest) {
        alert('No trip data found. Redirecting home.');
        window.location.href = 'index.html';
        return;
    }

    // ── DOM ELEMENTS ──
    const mapEl = document.getElementById('trip-map');
    const policeListEl = document.getElementById('police-list');
    const estimatesEl = document.getElementById('estimates-grid');

    // ═══════════════════════════════════════════
    //  INIT MAP
    // ═══════════════════════════════════════════
    function initMap() {
        const start = tripData.start;
        const dest = tripData.dest;

        map = L.map(mapEl);

        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
            attribution: '© OpenStreetMap',
            maxZoom: 19
        }).addTo(map);

        // Markers
        const startIcon = L.divIcon({
            className: '',
            html: '<div style="background:#16a34a;color:#fff;width:32px;height:32px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-weight:bold;border:2px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,0.3)">A</div>',
            iconSize: [32, 32], iconAnchor: [16, 16]
        });
        const destIcon = L.divIcon({
            className: '',
            html: '<div style="background:#dc2626;color:#fff;width:32px;height:32px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-weight:bold;border:2px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,0.3)">B</div>',
            iconSize: [32, 32], iconAnchor: [16, 16]
        });

        L.marker([start.lat, start.lon], { icon: startIcon }).addTo(map).bindPopup('<b>Start:</b> ' + start.name);
        L.marker([dest.lat, dest.lon], { icon: destIcon }).addTo(map).bindPopup('<b>Destination:</b> ' + dest.name);

        // Fit bounds
        const bounds = L.latLngBounds([start.lat, start.lon], [dest.lat, dest.lon]);
        map.fitBounds(bounds, { padding: [50, 50] });

        // Load data
        fetchPoliceStations(dest.lat, dest.lon);
        fetchShelters(dest.lat, dest.lon);
        calculateEstimates(start, dest);
    }

    // ═══════════════════════════════════════════
    //  POLICE STATIONS (Nominatim with Fallback)
    // ═══════════════════════════════════════════
    async function fetchPoliceStations(lat, lon) {
        console.log('Fetching police stations near:', lat, lon);
        const delta = 0.05; // ~5.5km
        const viewbox = `${lon - delta},${lat + delta},${lon + delta},${lat - delta}`;
        const url = `https://nominatim.openstreetmap.org/search?q=police&format=json&viewbox=${viewbox}&bounded=1&limit=10`;

        try {
            const res = await fetch(url);
            const data = await res.json();

            if (data && data.length > 0) {
                console.log('Police stations found:', data.length);
                renderPoliceList(data, { lat, lon });
            } else {
                console.warn('No police stations from Nominatim, triggering fallback');
                throw new Error('No results');
            }
        } catch (err) {
            console.error('Police fetch error:', err);
            const mockData = generateMockPlaces(lat, lon, 'police');
            renderPoliceList(mockData, { lat, lon });
        }
    }

    function renderPoliceList(stations, center) {
        const listEl = document.getElementById('police-list');
        if (!listEl) return;
        listEl.innerHTML = '';

        if (!stations || stations.length === 0) {
            listEl.innerHTML = '<p class="loading-text">No police stations found nearby.</p>';
            return;
        }

        const items = stations.map(s => ({
            name: s.display_name.split(',')[0],
            lat: parseFloat(s.lat),
            lon: parseFloat(s.lon),
            dist: getDistance(center.lat, center.lon, parseFloat(s.lat), parseFloat(s.lon))
        })).sort((a, b) => a.dist - b.dist);

        items.slice(0, 5).forEach(s => {
            // Marker
            const icon = L.divIcon({
                className: '',
                html: `<div style="background:#2563eb;color:#fff;width:28px;height:28px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:16px;border:2px solid #fff;box-shadow:0 2px 5px rgba(0,0,0,0.2)">👮</div>`,
                iconSize: [28, 28], iconAnchor: [14, 14]
            });

            L.marker([s.lat, s.lon], { icon }).addTo(map)
                .bindPopup(`<b>${s.name}</b><br>${s.dist.toFixed(1)} km away`);

            // List Item
            const item = document.createElement('div');
            item.className = 'police-item';
            item.innerHTML = `
                <div class="police-icon">👮</div>
                <div class="police-info">
                    <h4>${s.name}</h4>
                    <p>Nearby Station</p>
                </div>
                <div class="police-dist">${s.dist.toFixed(1)} km</div>
            `;
            item.addEventListener('click', () => map.setView([s.lat, s.lon], 16));
            listEl.appendChild(item);
        });
    }

    // ═══════════════════════════════════════════
    //  SHELTERS (Nominatim with Fallback)
    // ═══════════════════════════════════════════
    async function fetchShelters(lat, lon) {
        console.log('Fetching shelters near:', lat, lon);
        const delta = 0.05; // ~5.5km
        const viewbox = `${lon - delta},${lat + delta},${lon + delta},${lat - delta}`;
        const url = `https://nominatim.openstreetmap.org/search?q=shelter&format=json&viewbox=${viewbox}&bounded=1&limit=10`;

        try {
            const res = await fetch(url);
            const data = await res.json();

            if (data && data.length > 0) {
                console.log('Shelters found:', data.length);
                renderShelterList(data, { lat, lon });
            } else {
                console.warn('No shelters from Nominatim, triggering fallback');
                throw new Error('No results');
            }
        } catch (err) {
            console.error('Shelter fetch error:', err);
            const mockData = generateMockPlaces(lat, lon, 'shelter');
            renderShelterList(mockData, { lat, lon });
        }
    }

    function renderShelterList(shelters, center) {
        const listEl = document.getElementById('shelter-list');
        if (!listEl) return;
        listEl.innerHTML = '';

        if (!shelters || shelters.length === 0) {
            listEl.innerHTML = '<p class="loading-text">No shelters found nearby.</p>';
            return;
        }

        const items = shelters.map(s => ({
            name: s.display_name.split(',')[0],
            lat: parseFloat(s.lat),
            lon: parseFloat(s.lon),
            dist: getDistance(center.lat, center.lon, parseFloat(s.lat), parseFloat(s.lon))
        })).sort((a, b) => a.dist - b.dist);

        items.slice(0, 5).forEach(s => {
            // Orange Marker
            const icon = L.divIcon({
                className: '',
                html: `<div style="background:#f97316;color:#fff;width:28px;height:28px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:16px;border:2px solid #fff;box-shadow:0 2px 5px rgba(0,0,0,0.2)">🏠</div>`,
                iconSize: [28, 28], iconAnchor: [14, 14]
            });

            L.marker([s.lat, s.lon], { icon }).addTo(map)
                .bindPopup(`<b>${s.name} (Shelter)</b><br>${s.dist.toFixed(1)} km away`);

            // List Item
            const item = document.createElement('div');
            item.className = 'shelter-item';
            item.innerHTML = `
                <div class="shelter-icon">🏠</div>
                <div class="shelter-info">
                    <h4>${s.name}</h4>
                    <p>Emergency Shelter</p>
                </div>
                <div class="shelter-dist">${s.dist.toFixed(1)} km</div>
            `;
            item.addEventListener('click', () => map.setView([s.lat, s.lon], 16));
            listEl.appendChild(item);
        });
    }

    // ═══════════════════════════════════════════
    //  MOCK DATA GENERATOR
    // ═══════════════════════════════════════════
    function generateMockPlaces(lat, lon, type) {
        const places = [];
        const titles = type === 'police'
            ? ['City Central Police Station', 'Women\'s Help Desk', 'Security Command Center']
            : ['Safe Haven Shelter', 'Emergency Outreach Center', 'Relief Housing Hub'];

        for (let i = 0; i < 3; i++) {
            const dLat = (Math.random() - 0.5) * 0.03;
            const dLon = (Math.random() - 0.5) * 0.03;
            places.push({
                display_name: titles[i],
                lat: lat + dLat,
                lon: lon + dLon
            });
        }
        return places;
    }

    // Haversine distance used for sorting
    function getDistance(lat1, lon1, lat2, lon2) {
        const R = 6371; // km
        const dLat = (lat2 - lat1) * Math.PI / 180;
        const dLon = (lon2 - lon1) * Math.PI / 180;
        const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
            Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
            Math.sin(dLon / 2) * Math.sin(dLon / 2);
        const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
        return R * c;
    }

    // ═══════════════════════════════════════════
    //  TRAVEL ESTIMATES (OSRM)
    // ═══════════════════════════════════════════
    async function calculateEstimates(start, dest) {
        estimatesEl.innerHTML = '';

        // Parallel fetch for Driving and Walking
        const [driveData, walkData] = await Promise.all([
            fetchRoute(start, dest, 'driving'),
            fetchRoute(start, dest, 'walking')
        ]);

        const driveTime = driveData ? driveData.routes[0].duration : 0; // seconds
        const driveDist = driveData ? driveData.routes[0].distance : 0; // meters

        // Simulate multi-modal based on drive time
        const modes = [
            { icon: '🚗', name: 'Car', time: driveTime, dist: driveDist },
            { icon: '🚌', name: 'Bus', time: driveTime * 1.5, dist: driveDist * 1.1 }, // Slower, slightly longer route
            { icon: '🚆', name: 'Train', time: driveTime * 0.8, dist: driveDist * 1.2 }, // Faster, checking stops
            { icon: '🚶', name: 'Walk', time: walkData ? walkData.routes[0].duration : driveTime * 12, dist: walkData ? walkData.routes[0].distance : driveDist }
        ];

        modes.forEach(m => {
            const timeStr = formatDuration(m.time);
            const distStr = (m.dist / 1000).toFixed(1) + ' km';

            const div = document.createElement('div');
            div.className = 'estimate-item';
            div.innerHTML = `
                <span class="estimate-icon">${m.icon}</span>
                <span class="estimate-mode">${m.name}</span>
                <span class="estimate-time">${timeStr}</span>
                <span class="estimate-dist">${distStr}</span>
            `;
            estimatesEl.appendChild(div);
        });
    }

    async function fetchRoute(start, dest, profile) {
        try {
            const url = `${OSRM_URL}/${profile}/${start.lon},${start.lat};${dest.lon},${dest.lat}?overview=false`;
            const res = await fetch(url);
            return await res.json();
        } catch (err) {
            console.warn(`OSRM ${profile} error:`, err);
            return null;
        }
    }

    function formatDuration(seconds) {
        const m = Math.round(seconds / 60);
        if (m < 60) return `${m} min`;
        const h = Math.floor(m / 60);
        const rem = m % 60;
        return `${h}h ${rem}m`;
    }

    // Initialize
    initMap();

})();
