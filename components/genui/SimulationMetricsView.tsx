import {
  Building2,
  Car,
  CircleCheck,
  CloudRain,
  Droplets,
  Footprints,
  Navigation,
  OctagonAlert,
  Route,
  TrafficCone,
  TriangleAlert,
  Waves,
  type LucideIcon,
} from 'lucide-react';
import { ROUTE_METRIC_KEYS, type MetricKey, type SimulationMetricsSpec } from '@/lib/genui/catalog';
import { readMetric, routeFor, shelterDisplayName } from '@/lib/genui/metrics';
import { MapButton } from './parts';
import type { GenUIViewProps } from './types';

const ICONS: Record<MetricKey, LucideIcon> = {
  flood_depth: Droplets,
  rain_intensity: CloudRain,
  exposed_buildings: Building2,
  flooded_roads: Waves,
  blocked_roads: OctagonAlert,
  traffic_level: TrafficCone,
  route_status: Route,
  route_distance: Navigation,
  route_walk_time: Footprints,
  route_drive_time: Car,
};

export default function SimulationMetricsView({ spec, bindings, caps, dispatch }: GenUIViewProps<SimulationMetricsSpec>) {
  const route = spec.metrics.some((key) => ROUTE_METRIC_KEYS.includes(key))
    ? routeFor(bindings.snapshot, spec.shelterId)
    : null;
  return (
    <>
      <dl className="genui-metrics">
        {spec.metrics.map((key) => {
          const reading = readMetric(key, bindings.snapshot, spec.shelterId);
          const Icon = ICONS[key];
          const StatusIcon = reading.status === 'caution' ? TriangleAlert : reading.status === 'clear' ? CircleCheck : null;
          return (
            <div key={key} className="genui-metric" data-status={caps.preview ? undefined : reading.status}>
              <dt>
                <Icon size={14} aria-hidden="true" />
                {reading.label}
              </dt>
              <dd>
                {caps.preview ? (
                  <span className="genui-metric__pending">Calculating…</span>
                ) : (
                  <>
                    <strong>
                      {StatusIcon && <StatusIcon size={12} aria-hidden="true" />}
                      {reading.value}
                    </strong>
                    {reading.note && <small>{reading.note}</small>}
                  </>
                )}
              </dd>
            </div>
          );
        })}
      </dl>
      {route && !caps.preview && (
        <p className="genui-block__note">Route readings describe the simulated route to {shelterDisplayName(route.shelterName)}.</p>
      )}
      {spec.why && <p className="genui-block__why">{spec.why}</p>}
      <p className="genui-block__note">Calculated by the simulation from the current scene, not live measurements.</p>
      {spec.shelterId && caps.focusMap && (
        <div className="genui-block__actions">
          <MapButton focus={{ kind: 'shelter', shelterId: spec.shelterId }} bindings={bindings} dispatch={dispatch} />
        </div>
      )}
    </>
  );
}
