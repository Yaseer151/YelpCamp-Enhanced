(function () {
    const dataEl = document.getElementById('show-map-data');
    const container = document.getElementById('map');
    if (!dataEl || !container || typeof maptilersdk === 'undefined') return;

    const payload = JSON.parse(dataEl.textContent);
    if (!payload.apiKey || !Array.isArray(payload.coordinates) || payload.coordinates.length !== 2) {
        return;
    }

    maptilersdk.config.apiKey = payload.apiKey;

    const map = new maptilersdk.Map({
        container: 'map',
        style: maptilersdk.MapStyle.BRIGHT,
        center: payload.coordinates,
        zoom: 8,
    });

    const popupContent = document.createElement('div');
    const heading = document.createElement('h6');
    heading.className = 'fw-bold mb-1';
    heading.textContent = payload.title || '';
    const loc = document.createElement('p');
    loc.className = 'mb-0 text-muted';
    loc.textContent = payload.location || '';
    popupContent.appendChild(heading);
    popupContent.appendChild(loc);

    new maptilersdk.Marker()
        .setLngLat(payload.coordinates)
        .setPopup(new maptilersdk.Popup({ offset: 25 }).setDOMContent(popupContent))
        .addTo(map);
})();
