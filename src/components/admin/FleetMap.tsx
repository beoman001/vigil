'use client';

import 'leaflet/dist/leaflet.css';
import { MapContainer, TileLayer, CircleMarker, Popup, Polyline } from 'react-leaflet';
import type { DriverAlertState } from '@/types/domain';
import { StateBadge } from '@/components/ui/StateBadge';

export interface MapDriverMarker {
  id: string;
  driverId: string | null;
  fullName: string;
  status: string;
  currentState: DriverAlertState;
  currentSpeed: number;
  currentAlertness: number;
  latitude: number | null;
  longitude: number | null;
  isSimulatedCoords: boolean;
  activeRoute: Array<[number, number]>;
}

const STATE_HEX: Record<DriverAlertState, string> = {
  ALERT: '#34D399',
  DISTRACTED: '#FBBF24',
  DROWSY: '#FB923C',
  SLEEPING: '#F43F5E',
};

export default function FleetMap({ drivers }: { drivers: MapDriverMarker[] }) {
  const located = drivers.filter(
    (d) => d.latitude !== null && d.longitude !== null
  );

  const center: [number, number] =
    located.length > 0 && located[0].latitude !== null && located[0].longitude !== null
      ? [located[0].latitude, located[0].longitude]
      : [37.7749, -122.4194];

  return (
    <div className="vigil-dark-map relative h-[380px] w-full overflow-hidden rounded-xl border border-white/10">
      <MapContainer
        center={center}
        zoom={11}
        scrollWheelZoom={true}
        className="h-full w-full"
      >
        <TileLayer
          attribution='&copy; OpenStreetMap contributors'
          url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
        />

        {located.map((drv) => {
          if (drv.latitude === null || drv.longitude === null) return null;
          const color = STATE_HEX[drv.currentState] || '#22D3EE';
          return (
            <div key={drv.id}>
              {drv.activeRoute.length > 1 && (
                <Polyline
                  positions={drv.activeRoute}
                  pathOptions={{ color, weight: 3, opacity: 0.7 }}
                />
              )}
              <CircleMarker
                center={[drv.latitude, drv.longitude]}
                radius={9}
                pathOptions={{
                  color,
                  fillColor: color,
                  fillOpacity: 0.75,
                  weight: 2,
                }}
              >
                <Popup>
                  <div className="min-w-[180px] space-y-1.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-semibold text-vigil-cyan">
                        {drv.driverId}
                      </span>
                      <StateBadge state={drv.currentState} />
                    </div>
                    <div className="font-medium text-white">{drv.fullName}</div>
                    <div className="grid grid-cols-2 gap-1 pt-1 font-mono text-[11px] text-slate-300">
                      <span>Speed: {Math.round(drv.currentSpeed)} km/h</span>
                      <span>Alert: {Math.round(drv.currentAlertness)}</span>
                    </div>
                    <div className="text-[10px] uppercase tracking-wider text-slate-400">
                      {drv.isSimulatedCoords ? 'Simulated Coordinates' : 'Live GPS Coordinates'}
                    </div>
                  </div>
                </Popup>
              </CircleMarker>
            </div>
          );
        })}
      </MapContainer>

      {located.length === 0 && (
        <div className="pointer-events-none absolute inset-0 z-[500] flex items-center justify-center bg-vigil-bg/60">
          <p className="rounded-lg border border-white/10 bg-vigil-surface px-4 py-2 text-xs text-slate-300">
            No driver coordinates reported yet. Start a Simulator or GPS trip to view live pins.
          </p>
        </div>
      )}
    </div>
  );
}
