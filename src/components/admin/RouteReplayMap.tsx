'use client';

import 'leaflet/dist/leaflet.css';
import { useState } from 'react';
import { MapContainer, TileLayer, Polyline, CircleMarker, Popup } from 'react-leaflet';

export interface ReplayPoint {
  lat: number;
  lng: number;
  speed: number;
  alertness: number;
  state: string;
  recorded_at: string;
  is_simulated: boolean;
}

export default function RouteReplayMap({ points }: { points: ReplayPoint[] }) {
  const [cursor, setCursor] = useState(Math.max(0, points.length - 1));

  if (points.length === 0) {
    return (
      <div className="flex h-64 items-center justify-center rounded-xl border border-white/10 bg-vigil-surface/60 text-xs text-slate-400">
        No GPS or simulated route coordinates recorded for this trip.
      </div>
    );
  }

  const safeIndex = Math.min(cursor, points.length - 1);
  const current = points[safeIndex];
  const poly: Array<[number, number]> = points.map((p) => [p.lat, p.lng]);

  return (
    <div className="space-y-3">
      <div className="h-72 w-full overflow-hidden rounded-xl border border-white/10">
        <MapContainer
          center={[current.lat, current.lng]}
          zoom={13}
          scrollWheelZoom={true}
          className="h-full w-full"
        >
          <TileLayer
            attribution='&copy; OpenStreetMap &copy; CARTO'
            url="https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png"
          />
          <Polyline
            positions={poly}
            pathOptions={{ color: '#22D3EE', weight: 3, opacity: 0.7 }}
          />
          <CircleMarker
            center={[current.lat, current.lng]}
            radius={8}
            pathOptions={{
              color: '#34D399',
              fillColor: '#34D399',
              fillOpacity: 0.9,
            }}
          >
            <Popup>
              <div className="font-mono text-xs space-y-1">
                <div>{new Date(current.recorded_at).toLocaleTimeString()}</div>
                <div>State: {current.state}</div>
                <div>Speed: {Math.round(current.speed)} km/h</div>
                <div>Alertness: {Math.round(current.alertness)}</div>
                <div className="text-[10px] text-slate-400">
                  {current.is_simulated ? 'Simulated' : 'Real GPS'}
                </div>
              </div>
            </Popup>
          </CircleMarker>
        </MapContainer>
      </div>

      <div className="flex flex-wrap items-center gap-4 rounded-lg border border-white/10 bg-vigil-surface px-4 py-2.5 text-xs">
        <span className="font-mono text-slate-400">Replay</span>
        <input
          type="range"
          min={0}
          max={points.length - 1}
          value={safeIndex}
          onChange={(e) => setCursor(Number(e.target.value))}
          className="flex-1 accent-vigil-cyan"
        />
        <div className="font-mono text-slate-200">
          {new Date(current.recorded_at).toLocaleTimeString()} &middot; {Math.round(current.speed)} km/h
          &middot; {current.state} ({Math.round(current.alertness)})
        </div>
      </div>
    </div>
  );
}
