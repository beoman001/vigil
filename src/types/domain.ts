export type UserRole = 'admin' | 'driver';

export type DriverAlertState = 'ALERT' | 'DISTRACTED' | 'DROWSY' | 'SLEEPING';

export type EscalationLevel = 'L0_NORMAL' | 'L1_DROWSY' | 'L2_DROWSY' | 'L3_SLEEPING';

export type TripMode = 'simulator' | 'gps';

export type TripStatus = 'active' | 'completed' | 'interrupted';

export type SafetyTier =
  | 'Gold'
  | 'Silver'
  | 'Standard'
  | 'Coaching Needed'
  | 'Safety Review'
  | 'Insufficient Data';

export type EventType =
  | 'drowsy_l1'
  | 'drowsy_l2'
  | 'sleep_l3'
  | 'yawn'
  | 'head_nod'
  | 'looking_away'
  | 'no_face'
  | 'speeding'
  | 'harsh_brake'
  | 'long_shift'
  | 'lockout_created'
  | 'lockout_override'
  | 'password_reset_request';

export interface Company {
  id: string;
  name: string;
  slug: string;
  is_demo: boolean;
  created_at: string;
}

export interface CompanySettings {
  company_id: string;
  speed_limit_kmh: number;
  ear_threshold: number;
  perclos_threshold: number;
  lockout_duration_minutes: number;
  max_daily_driving_hours: number;
  retention_days: number;
  updated_at: string;
}

export interface Profile {
  id: string;
  company_id: string;
  role: UserRole;
  full_name: string;
  email: string | null;
  driver_id: string | null;
  must_change_password: boolean;
  is_active: boolean;
  lockout_until: string | null;
  last_seen_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface Trip {
  id: string;
  company_id: string;
  driver_id: string;
  mode: TripMode;
  status: TripStatus;
  started_at: string;
  ended_at: string | null;
  distance_km: number;
  max_speed_kmh: number;
  avg_speed_kmh: number;
  avg_alertness: number;
  alert_seconds: number;
  distracted_seconds: number;
  drowsy_seconds: number;
  sleeping_seconds: number;
  speeding_seconds: number;
  sleep_events_count: number;
  harsh_brakes_count: number;
  points_earned: number;
  clean_trip_bonus: number;
  start_lat: number | null;
  start_lng: number | null;
  end_lat: number | null;
  end_lng: number | null;
  is_simulated_coords: boolean;
  created_at: string;
}

export interface TelemetryPoint {
  id?: string;
  company_id?: string;
  trip_id: string;
  driver_id?: string;
  idempotency_key: string;
  recorded_at: string;
  state: DriverAlertState;
  alertness: number;
  speed_kmh: number;
  latitude: number | null;
  longitude: number | null;
  is_simulated: boolean;
  ear: number | null;
  perclos: number | null;
}

export interface SafetyEvent {
  id: string;
  company_id: string;
  trip_id: string | null;
  driver_id: string;
  event_type: EventType;
  severity: 'info' | 'warning' | 'critical';
  incident_key: string | null;
  message: string;
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface LockoutRecord {
  id: string;
  company_id: string;
  driver_id: string;
  trip_id: string | null;
  incident_key: string | null;
  reason: string;
  locked_at: string;
  lockout_until: string;
  overridden_at: string | null;
  overridden_by: string | null;
  override_reason: string | null;
}

export interface MonthlyScore {
  id: string;
  company_id: string;
  driver_id: string;
  month_key: string;
  driving_hours: number;
  avg_alertness: number;
  sleep_score: number;
  speed_score: number;
  rest_score: number;
  workload_score: number;
  consistency_score: number;
  safety_score: number | null;
  tier: SafetyTier;
  eligible: boolean;
  total_points: number;
  trip_count: number;
  sleep_events: number;
  suggested_bonus_usd: number;
  computed_at: string;
}

export interface AuditLogEntry {
  id: string;
  company_id: string;
  actor_id: string | null;
  action: string;
  target_id: string | null;
  details: Record<string, unknown>;
  ip_address: string | null;
  created_at: string;
}
