(function () {
    const dataEl = document.getElementById('cluster-map-data');
    const container = document.getElementById('cluster-map');
    if (!dataEl || !container || typeof maptilersdk === 'undefined') return;

    const payload = JSON.parse(dataEl.textContent);
    if (!payload.apiKey) return;

    maptilersdk.config.apiKey = payload.apiKey;
    const campgrounds = payload.campgrounds || { type: 'FeatureCollection', features: [] };

    const map = new maptilersdk.Map({
        container: 'cluster-map',
        style: maptilersdk.MapStyle.BRIGHT,
        center: [-103.59179687498357, 40.66995747013945],
        zoom: 4,
    });

    map.on('load', function () {
        map.addSource('campgrounds', {
            type: 'geojson',
            data: campgrounds,
            cluster: true,
            clusterMaxZoom: 14,
            clusterRadius: 50,
        });

        map.addLayer({
            id: 'clusters',
            type: 'circle',
            source: 'campgrounds',
            filter: ['has', 'point_count'],
            paint: {
                'circle-color': [
                    'step',
                    ['get', 'point_count'],
                    '#00BCD4',
                    10,
                    '#2196F3',
                    30,
                    '#3F51B5',
                ],
                'circle-radius': [
                    'step',
                    ['get', 'point_count'],
                    15,
                    10,
                    20,
                    30,
                    25,
                ],
            },
        });

        map.addLayer({
            id: 'cluster-count',
            type: 'symbol',
            source: 'campgrounds',
            filter: ['has', 'point_count'],
            layout: {
                'text-field': '{point_count_abbreviated}',
                'text-font': ['DIN Offc Pro Medium', 'Arial Unicode MS Bold'],
                'text-size': 12,
            },
        });

        map.addLayer({
            id: 'unclustered-point',
            type: 'circle',
            source: 'campgrounds',
            filter: ['!', ['has', 'point_count']],
            paint: {
                'circle-color': '#11b4da',
                'circle-radius': 6,
                'circle-stroke-width': 2,
                'circle-stroke-color': '#fff',
            },
        });

        map.on('click', 'clusters', async (e) => {
            const features = map.queryRenderedFeatures(e.point, {
                layers: ['clusters'],
            });
            if (!features.length) return;
            const clusterId = features[0].properties.cluster_id;
            const zoom = await map.getSource('campgrounds').getClusterExpansionZoom(clusterId);
            map.easeTo({
                center: features[0].geometry.coordinates,
                zoom,
            });
        });

        map.on('click', 'unclustered-point', function (e) {
            if (!e.features || !e.features.length) return;
            const props = e.features[0].properties || {};
            const coordinates = e.features[0].geometry.coordinates.slice();

            while (Math.abs(e.lngLat.lng - coordinates[0]) > 180) {
                coordinates[0] += e.lngLat.lng > coordinates[0] ? 360 : -360;
            }

            const wrapper = document.createElement('div');
            const strong = document.createElement('strong');
            const link = document.createElement('a');
            link.href = `/campgrounds/${encodeURIComponent(props.id || '')}`;
            link.textContent = props.title || 'Campground';
            strong.appendChild(link);

            const summary = document.createElement('p');
            summary.className = 'mb-0 mt-1';
            summary.textContent = props.snippet || '';

            wrapper.appendChild(strong);
            wrapper.appendChild(summary);

            new maptilersdk.Popup()
                .setLngLat(coordinates)
                .setDOMContent(wrapper)
                .addTo(map);
        });

        map.on('mouseenter', 'clusters', () => {
            map.getCanvas().style.cursor = 'pointer';
        });
        map.on('mouseleave', 'clusters', () => {
            map.getCanvas().style.cursor = '';
        });
        map.on('mouseenter', 'unclustered-point', () => {
            map.getCanvas().style.cursor = 'pointer';
        });
        map.on('mouseleave', 'unclustered-point', () => {
            map.getCanvas().style.cursor = '';
        });
    });
})();
