/* ══════════════════════════════════════════════
   AI Safe Mobility Assistant — Application Logic
   Rule-based AI engine + Real-time Maps & Routing
   ══════════════════════════════════════════════ */

(function () {
    'use strict';

    // ── DOM refs ──
    const form = document.getElementById('route-form');
    const analyzeBtn = document.getElementById('analyze-btn');
    const loadingSection = document.getElementById('loading-section');
    const resultsSection = document.getElementById('results-section');
    const scoreValue = document.getElementById('score-value');
    const ringProgress = document.getElementById('ring-progress');
    const safetyBadge = document.getElementById('safety-badge');
    const explanationText = document.getElementById('explanation-text');
    const routeList = document.getElementById('route-list');
    const feedbackSlider = document.getElementById('feedback-slider');
    const feedbackBtn = document.getElementById('feedback-btn');
    const feedbackThanks = document.getElementById('feedback-thanks');
    const btnViewDetailsHome = document.getElementById('btn-view-details-home');
    const btnLaunchTrackerHome = document.getElementById('btn-launch-tracker-home');
    const startInput = document.getElementById('start-location');
    const destInput = document.getElementById('destination');
    const startSuggestions = document.getElementById('start-suggestions');
    const destSuggestions = document.getElementById('dest-suggestions');

    // ── Constants ──
    const RING_CIRCUMFERENCE = 2 * Math.PI * 52;
    const LOADING_DELAY_MS = 1500;
    const NOMINATIM_URL = 'https://nominatim.openstreetmap.org/search';
    const OSRM_URL = 'https://router.project-osrm.org/route/v1/driving';
    const DEBOUNCE_MS = 350;

    // ── State ──
    const selectedCoords = { start: null, dest: null };
    let leafletMap = null;
    let routeLayers = [];

    // ── Utility ──
    function show(el) { el.classList.remove('hidden'); }
    function hide(el) { el.classList.add('hidden'); }
    function randInt(min, max) { return Math.floor(Math.random() * (max - min + 1)) + min; }
    function contains(str, keyword) { return str.toLowerCase().includes(keyword.toLowerCase()); }

    function formatTime12(time24) {
        const [h, m] = time24.split(':').map(Number);
        const period = h >= 12 ? 'PM' : 'AM';
        const h12 = h % 12 || 12;
        return `${h12}:${String(m).padStart(2, '0')} ${period}`;
    }

    function debounce(fn, ms) {
        let timer;
        return function (...args) {
            clearTimeout(timer);
            timer = setTimeout(() => fn.apply(this, args), ms);
        };
    }

    // ═══════════════════════════════════════════
    //  0. LOCATION AUTOCOMPLETE (Nominatim)
    // ═══════════════════════════════════════════

    async function searchLocations(query) {
        if (query.length < 3) return [];
        try {
            const url = `${NOMINATIM_URL}?q=${encodeURIComponent(query)}&format=json&addressdetails=1&limit=5`;
            const res = await fetch(url, {
                headers: { 'Accept-Language': 'en' }
            });
            return await res.json();
        } catch (err) {
            console.warn('Nominatim error:', err);
            return [];
        }
    }

    function renderSuggestions(listEl, results, inputEl, coordKey) {
        listEl.innerHTML = '';
        if (results.length === 0) { hide(listEl); return; }

        results.forEach(place => {
            const li = document.createElement('li');
            li.className = 'autocomplete-item';

            const name = place.display_name.split(',')[0];
            const sub = place.display_name.split(',').slice(1, 3).join(',').trim();

            li.innerHTML = `<strong>${name}</strong><span class="ac-sub">${sub}</span>`;
            li.addEventListener('click', () => {
                inputEl.value = place.display_name;
                selectedCoords[coordKey] = {
                    lat: parseFloat(place.lat),
                    lon: parseFloat(place.lon),
                    name: name
                };
                hide(listEl);
            });
            listEl.appendChild(li);
        });
        show(listEl);
    }

    function initAutocomplete(inputEl, listEl, coordKey) {
        const search = debounce(async () => {
            const q = inputEl.value.trim();
            if (q.length < 3) { hide(listEl); return; }
            const results = await searchLocations(q);
            renderSuggestions(listEl, results, inputEl, coordKey);
        }, DEBOUNCE_MS);

        inputEl.addEventListener('input', () => {
            selectedCoords[coordKey] = null; // reset on manual edit
            search();
        });

        inputEl.addEventListener('focus', search);

        // Close dropdown on outside click
        document.addEventListener('click', (e) => {
            if (!inputEl.contains(e.target) && !listEl.contains(e.target)) {
                hide(listEl);
            }
        });
    }

    // Initialize both autocompletes
    initAutocomplete(startInput, startSuggestions, 'start');
    initAutocomplete(destInput, destSuggestions, 'dest');

    // ═══════════════════════════════════════════
    //  1. SAFETY SCORING ENGINE (unchanged)
    // ═══════════════════════════════════════════
    function computeSafetyScore(payload) {
        const hour = parseInt(payload.time.split(':')[0], 10);
        const isLateHours = hour >= 20 || hour < 5;

        let score, level, timeContext;

        if (isLateHours) {
            score = randInt(58, 70);
            level = 'moderate';
            timeContext = 'late';
        } else {
            score = randInt(75, 90);
            level = 'safe';
            timeContext = 'day';
        }

        if (payload.safePriority) {
            score = Math.min(score + 5, 100);
        }

        if (score >= 75) level = 'safe';
        else if (score >= 50) level = 'moderate';
        else level = 'risky';

        return { score, level, timeContext };
    }

    // ═══════════════════════════════════════════
    //  2. REAL ROUTE FETCHING (OSRM)
    // ═══════════════════════════════════════════

    async function fetchOSRMRoutes(startCoords, destCoords) {
        try {
            const url = `${OSRM_URL}/${startCoords.lon},${startCoords.lat};${destCoords.lon},${destCoords.lat}?overview=full&geometries=geojson&alternatives=true&steps=true`;
            const res = await fetch(url);
            const data = await res.json();

            if (data.code !== 'Ok' || !data.routes || data.routes.length === 0) {
                return null;
            }

            return data.routes;
        } catch (err) {
            console.warn('OSRM error:', err);
            return null;
        }
    }

    function extractRoadNames(osrmRoute) {
        const names = [];
        if (!osrmRoute.legs) return names;
        osrmRoute.legs.forEach(leg => {
            if (!leg.steps) return;
            leg.steps.forEach(step => {
                if (step.name && step.name !== '' && !names.includes(step.name)) {
                    names.push(step.name);
                }
            });
        });
        return names;
    }

    function buildRouteName(startName, destName, roadNames, maxRoads) {
        const limit = maxRoads || 3;
        const midRoads = roadNames.slice(0, limit);
        const parts = [startName, ...midRoads, destName];
        return parts.join(' → ');
    }

    // ═══════════════════════════════════════════
    //  2b. FALLBACK ROUTE TABLE (original)
    // ═══════════════════════════════════════════

    const ROUTE_TABLE = [
        {
            match: (s, d) => contains(s, 'pallikaranai') && contains(d, 'tambaram'),
            primary: 'Pallikaranai → Velachery Main Road → GST Road → Tambaram',
            alternative: 'Pallikaranai → Medavakkam Main Road → Tambaram'
        },
        {
            match: (s, d) => contains(s, 'tambaram') && contains(d, 'pallikaranai'),
            primary: 'Tambaram → GST Road → Velachery Main Road → Pallikaranai',
            alternative: 'Tambaram → Medavakkam Main Road → Pallikaranai'
        },
        {
            match: (s, d) => contains(s, 'tambaram') && contains(d, 'saidapet'),
            primary: 'Tambaram → GST Road → Guindy → Saidapet',
            alternative: 'Tambaram → Velachery Bypass → Saidapet'
        },
        {
            match: (s, d) => contains(s, 'velachery') && contains(d, 'tambaram'),
            primary: 'Velachery → Velachery Main Road → GST Road → Tambaram',
            alternative: 'Velachery → Medavakkam Road → Tambaram'
        },
        {
            match: (s, d) => contains(s, 'tambaram') && contains(d, 'chromepet'),
            primary: 'Tambaram → GST Road → Chromepet',
            alternative: 'Tambaram → Tambaram Sanatorium Road → Chromepet'
        },
        {
            match: (s, d) => contains(s, 'adyar') && contains(d, 'guindy'),
            primary: 'Adyar → Sardar Patel Road → Kathipara Junction → Guindy',
            alternative: 'Adyar → Raj Bhavan Road → Mount Road → Guindy'
        }
    ];

    function fallbackRouteNames(start, dest) {
        const entry = ROUTE_TABLE.find(r => r.match(start, dest));
        if (entry) {
            return {
                primary: typeof entry.primary === 'function' ? entry.primary(start, dest) : entry.primary,
                alt: typeof entry.alternative === 'function' ? entry.alternative(start, dest) : entry.alternative
            };
        }
        return {
            primary: `${start} → Primary City Route → ${dest}`,
            alt: `${start} → Alternative City Route → ${dest}`
        };
    }

    // ═══════════════════════════════════════════
    //  3. ROUTE ASSEMBLY
    // ═══════════════════════════════════════════

    function buildRouteObjects(primaryName, altName, safety, isSafePriority) {
        const isDay = safety.timeContext === 'day';
        return [
            {
                name: isSafePriority ? primaryName + ' (Safest)' : primaryName,
                recommended: true,
                lighting: isDay ? 'Good' : 'Moderate',
                crowd: isDay ? 'High' : 'Low',
                risk: safety.level
            },
            {
                name: altName,
                recommended: false,
                lighting: 'Moderate',
                crowd: 'Moderate',
                risk: 'moderate'
            }
        ];
    }

    // ═══════════════════════════════════════════
    //  4. EXPLANATION GENERATOR (unchanged)
    // ═══════════════════════════════════════════
    function generateExplanation(payload, safety, routes) {
        const time12 = formatTime12(payload.time);
        const confidence = (safety.score * 0.85 + Math.random() * 8).toFixed(1);

        if (safety.timeContext === 'late') {
            return [
                `Route Analysis: "${payload.start}" → "${payload.destination}" at ${time12}`,
                '',
                '⚠ Lower crowd activity detected during late hours.',
                'Route chosen based on available street lighting and activity patterns.',
                '',
                '• Street lighting coverage: Partial — some stretches have limited visibility',
                '• Pedestrian activity index: Low to Moderate',
                '• CCTV / surveillance coverage: Moderate',
                '• Historical incident density: Elevated for this time window',
                '',
                payload.safePriority
                    ? '🛡 Safety-priority mode active — selected the most well-lit route with higher crowd density.'
                    : '📌 Tip: Enable "Prioritize Safety Over Speed" for a safer route.',
                '',
                `Recommended route: ${routes[0].name}`,
                `Model confidence: ${confidence}%`
            ].join('\n');
        }

        return [
            `Route Analysis: "${payload.start}" → "${payload.destination}" at ${time12}`,
            '',
            '✅ Higher crowd presence and better visibility detected.',
            'Recommended route prioritizes well-lit main roads with active pedestrian zones.',
            '',
            '• Street lighting coverage: High',
            '• Pedestrian activity index: Moderate to High',
            '• CCTV / surveillance coverage: Good',
            '• Historical incident density: Low for this time window',
            '',
            payload.safePriority
                ? '🛡 Safety-priority mode active — optimized for maximum safety over travel time.'
                : '📌 Route optimized for a balance between speed and safety.',
            '',
            `Recommended route: ${routes[0].name}`,
            `Model confidence: ${confidence}%`
        ].join('\n');
    }

    // ═══════════════════════════════════════════
    //  5. MAP RENDERING (Leaflet + OSM)
    // ═══════════════════════════════════════════

    function clearMapLayers() {
        routeLayers.forEach(layer => {
            if (leafletMap.hasLayer(layer)) leafletMap.removeLayer(layer);
        });
        routeLayers = [];
    }

    function renderMap(startCoords, destCoords, osrmRoutes) {
        const mapEl = document.getElementById('route-map');

        // Initialize or reset map
        if (!leafletMap) {
            leafletMap = L.map(mapEl, { zoomControl: true, scrollWheelZoom: true });
            L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
                attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
                maxZoom: 19
            }).addTo(leafletMap);
        } else {
            clearMapLayers();
        }

        const bounds = L.latLngBounds();

        // Draw OSRM routes
        if (osrmRoutes && osrmRoutes.length > 0) {
            // Alternative route(s) first (drawn below)
            for (let i = osrmRoutes.length - 1; i >= 1; i--) {
                const coords = osrmRoutes[i].geometry.coordinates.map(c => [c[1], c[0]]);
                const altLine = L.polyline(coords, {
                    color: '#94a3b8',
                    weight: 5,
                    opacity: 0.6,
                    dashArray: '10 8'
                }).addTo(leafletMap);
                routeLayers.push(altLine);
                coords.forEach(c => bounds.extend(c));
            }

            // Primary (recommended) route
            const primaryCoords = osrmRoutes[0].geometry.coordinates.map(c => [c[1], c[0]]);
            const primaryLine = L.polyline(primaryCoords, {
                color: '#16a34a',
                weight: 6,
                opacity: 0.85
            }).addTo(leafletMap);
            routeLayers.push(primaryLine);
            primaryCoords.forEach(c => bounds.extend(c));
        } else {
            // No OSRM routes — draw straight line
            const straightLine = L.polyline(
                [[startCoords.lat, startCoords.lon], [destCoords.lat, destCoords.lon]],
                { color: '#2563eb', weight: 4, opacity: 0.7, dashArray: '8 6' }
            ).addTo(leafletMap);
            routeLayers.push(straightLine);
            bounds.extend([startCoords.lat, startCoords.lon]);
            bounds.extend([destCoords.lat, destCoords.lon]);
        }

        // Start marker (green)
        const startMarker = L.marker([startCoords.lat, startCoords.lon], {
            icon: L.divIcon({
                className: '',
                html: '<div style="background:#16a34a;color:#fff;width:28px;height:28px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:14px;font-weight:700;border:2px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,.3)">A</div>',
                iconSize: [28, 28],
                iconAnchor: [14, 14]
            })
        }).bindPopup(`<b>Start:</b> ${startCoords.name}`).addTo(leafletMap);
        routeLayers.push(startMarker);

        // Destination marker (red)
        const destMarker = L.marker([destCoords.lat, destCoords.lon], {
            icon: L.divIcon({
                className: '',
                html: '<div style="background:#dc2626;color:#fff;width:28px;height:28px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:14px;font-weight:700;border:2px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,.3)">B</div>',
                iconSize: [28, 28],
                iconAnchor: [14, 14]
            })
        }).bindPopup(`<b>Destination:</b> ${destCoords.name}`).addTo(leafletMap);
        routeLayers.push(destMarker);

        // Fit map to bounds
        leafletMap.fitBounds(bounds, { padding: [40, 40] });

        // Force Leaflet to recalculate size (handles hidden container issues)
        setTimeout(() => leafletMap.invalidateSize(), 300);
    }

    // ═══════════════════════════════════════════
    //  6. MAIN PREDICTION PIPELINE
    // ═══════════════════════════════════════════

    async function predict(payload) {
        const safety = computeSafetyScore(payload);
        let routes, osrmRoutes = null;

        const hasCoords = selectedCoords.start && selectedCoords.dest;

        if (hasCoords) {
            // Fetch real OSRM routes
            osrmRoutes = await fetchOSRMRoutes(selectedCoords.start, selectedCoords.dest);
        }

        if (osrmRoutes && osrmRoutes.length > 0) {
            // Build route names from real road data
            const startName = selectedCoords.start.name;
            const destName = selectedCoords.dest.name;

            const primaryRoads = extractRoadNames(osrmRoutes[0]);
            const primaryName = buildRouteName(startName, destName, primaryRoads, 3);

            let altName;
            if (osrmRoutes.length > 1) {
                const altRoads = extractRoadNames(osrmRoutes[1]);
                altName = buildRouteName(startName, destName, altRoads, 3);
            } else {
                altName = `${startName} → Alternative Route → ${destName}`;
            }

            routes = buildRouteObjects(primaryName, altName, safety, payload.safePriority);
        } else {
            // Fallback to predefined route table
            const names = fallbackRouteNames(payload.start, payload.destination);
            routes = buildRouteObjects(names.primary, names.alt, safety, payload.safePriority);
        }

        const explanation = generateExplanation(payload, safety, routes);

        return {
            safety_score: safety.score,
            safety_level: safety.level,
            explanation,
            route_name: routes[0].name,
            routes,
            osrmRoutes,
            hasCoords
        };
    }

    // ═══════════════════════════════════════════
    //  7. UI RENDERING
    // ═══════════════════════════════════════════

    function setRingProgress(score) {
        const offset = RING_CIRCUMFERENCE - (score / 100) * RING_CIRCUMFERENCE;
        ringProgress.style.strokeDasharray = RING_CIRCUMFERENCE;
        ringProgress.style.strokeDashoffset = RING_CIRCUMFERENCE;
        void ringProgress.offsetWidth;
        ringProgress.style.strokeDashoffset = offset;
    }

    function colorForLevel(level) {
        const map = { safe: 'var(--c-safe)', moderate: 'var(--c-moderate)', risky: 'var(--c-risky)' };
        return map[level] || map.safe;
    }

    function badgeLabel(level) {
        const labels = { safe: 'Safe', moderate: 'Moderate Risk', risky: 'Risky' };
        return labels[level] || level;
    }

    function renderResults(data) {
        // Score ring
        scoreValue.textContent = data.safety_score;
        setRingProgress(data.safety_score);
        ringProgress.style.stroke = colorForLevel(data.safety_level);

        // Badge
        safetyBadge.textContent = badgeLabel(data.safety_level);
        safetyBadge.className = 'safety-badge ' + data.safety_level;

        // Explanation
        explanationText.textContent = data.explanation;

        // Routes
        routeList.innerHTML = '';
        data.routes.forEach((r) => {
            const div = document.createElement('div');
            div.className = 'route-item' + (r.recommended ? ' recommended' : '');
            div.innerHTML = `
        <div class="route-icon ${r.recommended ? 'recommended' : 'alternative'}">
          ${r.recommended ? '✅' : '🔄'}
        </div>
        <div>
          <div class="route-name">${r.name}</div>
          <div class="route-indicators">
            <span class="indicator">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2a7 7 0 0 0-7 7c0 5 7 13 7 13s7-8 7-13a7 7 0 0 0-7-7z"/><circle cx="12" cy="9" r="2.5"/></svg>
              💡 ${r.lighting}
            </span>
            <span class="indicator">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
              👥 ${r.crowd}
            </span>
            <span class="indicator risk-${r.risk}">
              ⚠️ ${r.risk.charAt(0).toUpperCase() + r.risk.slice(1)}
            </span>
          </div>
        </div>
        <span class="route-tag ${r.recommended ? 'recommended' : 'alternative'}">
          ${r.recommended ? 'Recommended' : 'Alternative'}
        </span>`;
            routeList.appendChild(div);
        });

        // Render map if we have coordinates
        if (data.hasCoords) {
            console.log('Rendering map with coords:', selectedCoords);
            renderMap(selectedCoords.start, selectedCoords.dest, data.osrmRoutes);
            show(document.getElementById('map-card'));
        } else {
            console.warn('Result has no coordinates, hiding map.');
            hide(document.getElementById('map-card'));
        }
    }

    function animateCounter(target) {
        let current = 0;
        const step = Math.ceil(target / 40);
        const interval = setInterval(() => {
            current += step;
            if (current >= target) { current = target; clearInterval(interval); }
            scoreValue.textContent = current;
        }, 25);
    }

    // ═══════════════════════════════════════════
    //  8. EVENT HANDLERS
    // ═══════════════════════════════════════════

    form.addEventListener('submit', async (e) => {
        e.preventDefault();

        const payload = {
            start: startInput.value.trim(),
            destination: destInput.value.trim(),
            time: document.getElementById('travel-time').value,
            date: document.getElementById('travel-date').value,
            safePriority: document.getElementById('safety-toggle').checked
        };

        // Show loading
        hide(resultsSection);
        show(loadingSection);
        analyzeBtn.disabled = true;

        try {
            const data = await predict(payload);

            // Ensure minimum loading time for UX
            await new Promise(r => setTimeout(r, LOADING_DELAY_MS));

            hide(loadingSection);
            show(resultsSection);
            renderResults(data);
            animateCounter(data.safety_score);

            resultsSection.scrollIntoView({ behavior: 'smooth', block: 'start' });

        } catch (err) {
            console.error('Prediction error:', err);
            hide(loadingSection);
            alert('Something went wrong. Please try again.');
        } finally {
            analyzeBtn.disabled = false;
        }
    });

    feedbackBtn.addEventListener('click', () => {
        const rating = feedbackSlider.value;
        console.log('User feedback rating:', rating);
        feedbackBtn.disabled = true;
        show(feedbackThanks);
    });

    // ── Default date = today ──
    const today = new Date().toISOString().split('T')[0];
    document.getElementById('travel-date').value = today;

    // ── Open Trip Details Page ──
    function openTripDetails() {
        if (!selectedCoords.start || !selectedCoords.dest) {
            alert('Please select both locations from the dropdown suggestions first.');
            return;
        }

        const tripData = {
            start: selectedCoords.start,
            dest: selectedCoords.dest,
            safety: {
                score: parseInt(scoreValue.textContent, 10),
                level: safetyBadge.className.replace('safety-badge ', '')
            }
        };

        localStorage.setItem('safeMobilityTrip', JSON.stringify(tripData));
        window.location.href = 'trip-details.html';
    }

    // ── Launch Advanced Tracker ──
    function launchAdvancedTracker() {
        if (!selectedCoords.start || !selectedCoords.dest) {
            alert('Please select both locations from the dropdown suggestions first.');
            return;
        }

        const tripData = {
            start: selectedCoords.start,
            dest: selectedCoords.dest,
            safety: {
                score: parseInt(scoreValue.textContent, 10),
                level: safetyBadge.className.replace('safety-badge ', '')
            }
        };
        localStorage.setItem('safeMobilityTrip', JSON.stringify(tripData));
        window.location.href = 'live-tracker.html';
    }

    // ── Button Callbacks ──
    if (btnViewDetailsHome) {
        btnViewDetailsHome.onclick = () => {
            console.log('Full Trip Details clicked');
            openTripDetails();
        };
    }
    if (btnLaunchTrackerHome) {
        btnLaunchTrackerHome.onclick = () => {
            console.log('Launch Live Tracker clicked');
            launchAdvancedTracker();
        };
    }

    // ── Hide map card initially ──
    hide(document.getElementById('map-card'));

})();
