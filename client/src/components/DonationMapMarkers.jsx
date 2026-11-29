import { useState } from 'react';
import { CircleMarker, Popup, useMapEvents } from 'react-leaflet';
import { Link } from 'react-router-dom';

export function clusterMarkers(records, zoom) {
  const size = 360 / (2 ** Math.min(zoom, 18)) / 5;
  const clusters = new Map();
  for (const record of records) {
    const [lat, lng] = record.position;
    const key = `${Math.floor(lat / size)}/${Math.floor(lng / size)}`;
    if (!clusters.has(key)) clusters.set(key, []);
    clusters.get(key).push(record);
  }
  return [...clusters.values()];
}
export default function DonationMapMarkers({ records, onViewport }) {
  const [zoom, setZoom] = useState(11);
  const map = useMapEvents({
    zoomend: () => setZoom(map.getZoom()),
    moveend: () => {
      if (!onViewport) return;
      const bounds = map.getBounds();
      onViewport({ west: Math.max(-180, bounds.getWest()), east: Math.min(180, bounds.getEast()),
        south: Math.max(-90, bounds.getSouth()), north: Math.min(90, bounds.getNorth()) });
    }
  });
  return clusterMarkers(records, zoom).map(group => {
    const position = group[0].position;
    return <CircleMarker key={group.map(item => item.donation._id).join('/')} center={position}
      radius={group.length > 1 ? 17 : 9} pathOptions={{ color: '#047857', fillOpacity: 0.8 }}
      eventHandlers={group.length > 1 ? { click: () => map.setView(position, Math.min(18, zoom + 2)) } : undefined}>
      <Popup>
        {group.length > 1 && <strong>{group.length} food listings in this area</strong>}
        <ul>{group.map(({ donation }) => <li key={donation._id}><Link to={`/donations/${donation._id}`}>{donation.title}</Link> · {donation.quantity.amount} {donation.quantity.unit}</li>)}</ul>
      </Popup>
    </CircleMarker>;
  });
}
