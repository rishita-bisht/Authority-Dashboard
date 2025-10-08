// Configuration
const BACKEND_URL = 'https://emergency-mesh-server.onrender.com';
const AUTO_REFRESH_INTERVAL = 10000;
const WEATHER_API_KEY = 'YOUR_OPENWEATHER_API_KEY'; // Get free key from openweathermap.org

// State management
let acknowledgedSOS = new Set();
let previousSOSIds = new Set();
let map, markersLayer;
let markers = [];
let autoRefreshTimer = null;

// Initialize map
function initMap() {
    map = L.map('map').setView([20.5937, 78.9629], 5);
    
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '© OpenStreetMap contributors',
        maxZoom: 19
    }).addTo(map);

    markersLayer = L.layerGroup().addTo(map);
}

// Fetch weather data
async function fetchWeather(lat, lon) {
    try {
        const response = await fetch(
            `https://api.openweathermap.org/data/2.5/weather?lat=${lat}&lon=${lon}&appid=${WEATHER_API_KEY}&units=metric`
        );
        
        if (!response.ok) return null;
        
        const data = await response.json();
        return {
            temp: Math.round(data.main.temp),
            description: data.weather[0].description,
            icon: data.weather[0].icon
        };
    } catch (error) {
        console.error('Weather fetch error:', error);
        return null;
    }
}

// Calculate time since SOS
function getTimeSince(timestamp) {
    const now = Date.now();
    const diff = now - new Date(timestamp).getTime();
    const minutes = Math.floor(diff / 60000);
    const hours = Math.floor(minutes / 60);
    const days = Math.floor(hours / 24);

    if (days > 0) return `${days}d ${hours % 24}h ago`;
    if (hours > 0) return `${hours}h ${minutes % 60}m ago`;
    return `${minutes}m ago`;
}

// Format timestamp
function formatTimestamp(timestamp) {
    if (!timestamp) return 'Unknown';
    const date = new Date(timestamp);
    return date.toLocaleString();
}

// Acknowledge SOS
function acknowledgeSOS(id) {
    acknowledgedSOS.add(id);
    updateDashboard(window.currentSOSData || []);
}

// Zoom to SOS location
function zoomToSOS(lat, lon) {
    map.setView([lat, lon], 15);
}

// Fetch and display SOS data
async function fetchSOSData() {
    try {
        const response = await fetch(`${BACKEND_URL}/sync`);
        
        if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status}`);
        }
        
        const data = await response.json();
        window.currentSOSData = data;
        
        // Detect new SOS messages
        const currentIds = new Set(data.map(sos => sos.id));
        const newSOSCount = [...currentIds].filter(id => !previousSOSIds.has(id)).length;
        
        if (newSOSCount > 0) {
            animateNewSOS(newSOSCount);
        }
        
        previousSOSIds = currentIds;
        
        await updateDashboard(data);
        updateStatus(true);
    } catch (error) {
        console.error('Error fetching SOS data:', error);
        updateStatus(false);
    }
}

// Animate new SOS counter
function animateNewSOS(count) {
    const card = document.getElementById('newSOSCard');
    const counter = document.getElementById('newSOS');
    
    // Add pulse animation
    card.style.animation = 'none';
    setTimeout(() => {
        card.style.animation = 'pulse 1s ease';
    }, 10);
    
    // Animate counter
    let current = parseInt(counter.textContent) || 0;
    const target = current + count;
    const duration = 1000;
    const steps = 20;
    const increment = (target - current) / steps;
    let step = 0;
    
    const timer = setInterval(() => {
        step++;
        current += increment;
        counter.textContent = Math.round(current);
        
        if (step >= steps) {
            counter.textContent = target;
            clearInterval(timer);
        }
    }, duration / steps);
}

// Update dashboard with new data
async function updateDashboard(data) {
    // Update statistics
    document.getElementById('totalSOS').textContent = data.length;
    const acknowledgedCount = data.filter(sos => acknowledgedSOS.has(sos.id)).length;
    document.getElementById('acknowledgedSOS').textContent = acknowledgedCount;

    // Update SOS list
    const sosList = document.getElementById('sosList');
    if (data.length === 0) {
        sosList.innerHTML = '<p class="empty-state">No SOS messages yet</p>';
    } else {
        const sosItemsHTML = await Promise.all(data.map(async (sos, index) => {
            const weather = await fetchWeather(sos.latitude, sos.longitude);
            const isAcknowledged = acknowledgedSOS.has(sos.id);
            const isNew = !previousSOSIds.has(sos.id) && previousSOSIds.size > 0;
            const timeSince = getTimeSince(sos.timestamp);
            
            return `
                <div class="sos-item ${isAcknowledged ? 'acknowledged' : ''} ${isNew ? 'new' : ''}" data-id="${sos.id}">
                    <div class="sos-header">
                        <span class="sos-id">SOS #${sos.id || index + 1}</span>
                        <span class="sos-time">${formatTimestamp(sos.timestamp)}</span>
                    </div>
                    <div class="sos-meta">
                        <div class="sos-location">
                            📍 ${sos.latitude.toFixed(4)}, ${sos.longitude.toFixed(4)}
                        </div>
                        <div class="sos-duration">
                            ⏱️ Active for ${timeSince}
                        </div>
                        ${weather ? `
                            <div class="sos-weather">
                                🌡️ ${weather.temp}°C, ${weather.description}
                            </div>
                        ` : ''}
                    </div>
                    <div class="sos-actions">
                        <button class="ack-btn primary" onclick="acknowledgeSOS('${sos.id}')" ${isAcknowledged ? 'disabled' : ''}>
                            ${isAcknowledged ? '✓ Acknowledged' : '✓ Acknowledge'}
                        </button>
                        <button class="ack-btn secondary" onclick="zoomToSOS(${sos.latitude}, ${sos.longitude})">
                            📍 Locate
                        </button>
                    </div>
                </div>
            `;
        }));
        
        sosList.innerHTML = sosItemsHTML.join('');
    }

    // Update map markers
    updateMarkers(data);
}

// Update markers view
function updateMarkers(data) {
    markersLayer.clearLayers();
    markers = [];

    data.forEach((sos, index) => {
        const isAcknowledged = acknowledgedSOS.has(sos.id);
        const color = isAcknowledged ? '#48bb78' : '#ef4444';
        const icon = isAcknowledged ? '✓' : '🚨';
        
        const marker = L.marker([sos.latitude, sos.longitude], {
            icon: L.divIcon({
                className: 'custom-marker',
                html: `<div style="
                    background: ${color};
                    width: 30px;
                    height: 30px;
                    border-radius: 50%;
                    border: 3px solid white;
                    box-shadow: 0 2px 10px rgba(0,0,0,0.3);
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    color: white;
                    font-weight: bold;
                    font-size: 16px;
                ">${icon}</div>`,
                iconSize: [30, 30],
                iconAnchor: [15, 15]
            })
        });

        const timeSince = getTimeSince(sos.timestamp);
        
        marker.bindPopup(`
            <div style="min-width: 220px;">
                <h3 style="margin: 0 0 10px 0; color: #2d3748;">
                    SOS Alert #${sos.id || index + 1}
                    ${isAcknowledged ? '<span style="color: #48bb78;">✓</span>' : ''}
                </h3>
                <p style="margin: 5px 0; color: #4a5568;"><strong>Location:</strong><br>
                ${sos.latitude.toFixed(6)}, ${sos.longitude.toFixed(6)}</p>
                <p style="margin: 5px 0; color: #4a5568;"><strong>Time:</strong><br>
                ${formatTimestamp(sos.timestamp)}</p>
                <p style="margin: 5px 0; color: #f59e0b;"><strong>Active for:</strong> ${timeSince}</p>
                ${!isAcknowledged ? `
                    <button onclick="acknowledgeSOS('${sos.id}')" style="
                        width: 100%;
                        margin-top: 10px;
                        padding: 8px;
                        background: #48bb78;
                        color: white;
                        border: none;
                        border-radius: 6px;
                        font-weight: 600;
                        cursor: pointer;
                    ">✓ Acknowledge</button>
                ` : ''}
            </div>
        `);

        marker.addTo(markersLayer);
        markers.push(marker);
    });

    if (markers.length > 0) {
        const group = L.featureGroup(markers);
        map.fitBounds(group.getBounds().pad(0.1));
    }
}

// Update connection status
function updateStatus(isOnline) {
    const statusDot = document.getElementById('statusDot');
    const statusText = document.getElementById('statusText');
    
    if (isOnline) {
        statusDot.className = 'status-dot online';
        statusText.textContent = 'System Online';
    } else {
        statusDot.className = 'status-dot offline';
        statusText.textContent = 'Connection Error';
    }
}

// Set up auto-refresh
function setupAutoRefresh() {
    const checkbox = document.getElementById('autoRefresh');
    
    function startAutoRefresh() {
        if (autoRefreshTimer) clearInterval(autoRefreshTimer);
        autoRefreshTimer = setInterval(fetchSOSData, AUTO_REFRESH_INTERVAL);
    }
    
    function stopAutoRefresh() {
        if (autoRefreshTimer) {
            clearInterval(autoRefreshTimer);
            autoRefreshTimer = null;
        }
    }
    
    checkbox.addEventListener('change', (e) => {
        if (e.target.checked) {
            startAutoRefresh();
        } else {
            stopAutoRefresh();
        }
    });
    
    if (checkbox.checked) {
        startAutoRefresh();
    }
}

// Theme toggle
function setupThemeToggle() {
    const themeToggle = document.getElementById('themeToggle');
    const html = document.documentElement;
    
    let currentTheme = 'light';
    
    themeToggle.addEventListener('click', () => {
        currentTheme = currentTheme === 'light' ? 'dark' : 'light';
        html.setAttribute('data-theme', currentTheme);
        themeToggle.textContent = currentTheme === 'light' ? '🌙' : '☀️';
    });
}

// Initialize
initMap();
fetchSOSData();
setupAutoRefresh();
setupThemeToggle();

// Event listeners
document.getElementById('refreshBtn').addEventListener('click', fetchSOSData);

// Make functions globally accessible
window.acknowledgeSOS = acknowledgeSOS;
window.zoomToSOS = zoomToSOS;

// Update time since every minute
setInterval(() => {
    if (window.currentSOSData) {
        updateDashboard(window.currentSOSData);
    }
}, 60000);
