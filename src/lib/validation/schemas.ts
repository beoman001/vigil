import { z } from 'zod';

export const registerCompanySchema = z.object({
  companyName: z.string().trim().min(2, 'Company name must be at least 2 characters').max(120),
  fullName: z.string().trim().min(2, 'Full name must be at least 2 characters').max(120),
  email: z.string().trim().email('Valid email required').toLowerCase(),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(128)
    .regex(/[A-Z]/, 'Password must include an uppercase letter')
    .regex(/[a-z]/, 'Password must include a lowercase letter')
    .regex(/[0-9]/, 'Password must include a digit'),
});

export const adminLoginSchema = z.object({
  email: z.string().trim().email('Valid email required').toLowerCase(),
  password: z.string().min(1, 'Password is required').max(128),
});

export const driverLoginSchema = z.object({
  driverId: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^VGL-\d{4,}$/, 'Driver ID must match format VGL-0001'),
  password: z.string().min(1, 'Password is required').max(128),
});

export const changePasswordSchema = z.object({
  newPassword: z
    .string()
    .min(8, 'New password must be at least 8 characters')
    .max(128)
    .regex(/[A-Z]/, 'Password must include an uppercase letter')
    .regex(/[a-z]/, 'Password must include a lowercase letter')
    .regex(/[0-9]/, 'Password must include a digit'),
});

export const forgotPasswordSchema = z.discriminatedUnion('mode', [
  z.object({
    mode: z.literal('admin'),
    email: z.string().trim().email('Valid email required').toLowerCase(),
  }),
  z.object({
    mode: z.literal('driver'),
    driverId: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^VGL-\d{4,}$/, 'Driver ID must match format VGL-0001'),
    note: z.string().trim().max(240).optional(),
  }),
]);

export const createDriverSchema = z.object({
  fullName: z.string().trim().min(2, 'Driver name must be at least 2 characters').max(120),
});

export const driverActionSchema = z.object({
  action: z.enum(['reset_password', 'deactivate', 'reactivate', 'override_lockout']),
  reason: z.string().trim().max(300).optional(),
});

export const companySettingsSchema = z.object({
  speed_limit_kmh: z.number().int().min(20).max(160),
  ear_threshold: z.number().min(0.1).max(0.4),
  perclos_threshold: z.number().min(0.05).max(0.8),
  lockout_duration_minutes: z.number().int().min(5).max(240),
  max_daily_driving_hours: z.number().min(4).max(16),
  retention_days: z.number().int().min(7).max(365),
});

export const startTripSchema = z.object({
  mode: z.enum(['simulator', 'gps']),
  startLat: z.number().min(-90).max(90).nullable().optional(),
  startLng: z.number().min(-180).max(180).nullable().optional(),
  isSimulatedCoords: z.boolean().optional(),
});

export const endTripSchema = z.object({
  tripId: z.string().uuid(),
  status: z.enum(['completed', 'interrupted']).optional().default('completed'),
  distanceKm: z.number().min(0).max(50000),
  maxSpeedKmh: z.number().min(0).max(300),
  avgSpeedKmh: z.number().min(0).max(300),
  avgAlertness: z.number().min(0).max(100),
  alertSeconds: z.number().int().min(0),
  distractedSeconds: z.number().int().min(0),
  drowsySeconds: z.number().int().min(0),
  sleepingSeconds: z.number().int().min(0),
  speedingSeconds: z.number().int().min(0),
  harshBrakesCount: z.number().int().min(0),
  endLat: z.number().min(-90).max(90).nullable().optional(),
  endLng: z.number().min(-180).max(180).nullable().optional(),
});

export const telemetryItemSchema = z.object({
  trip_id: z.string().uuid(),
  idempotency_key: z.string().min(8).max(128),
  recorded_at: z.string().datetime(),
  state: z.enum(['ALERT', 'DISTRACTED', 'DROWSY', 'SLEEPING']),
  alertness: z.number().min(0).max(100),
  speed_kmh: z.number().min(0).max(300),
  latitude: z.number().min(-90).max(90).nullable(),
  longitude: z.number().min(-180).max(180).nullable(),
  is_simulated: z.boolean(),
  ear: z.number().min(0).max(1).nullable(),
  perclos: z.number().min(0).max(1).nullable(),
});

export const telemetryBatchSchema = z.object({
  items: z.array(telemetryItemSchema).min(1).max(200),
});

export const recordEventSchema = z.object({
  tripId: z.string().uuid().nullable().optional(),
  eventType: z.enum([
    'drowsy_l1',
    'drowsy_l2',
    'sleep_l3',
    'yawn',
    'head_nod',
    'looking_away',
    'no_face',
    'speeding',
    'harsh_brake',
    'long_shift',
  ]),
  severity: z.enum(['info', 'warning', 'critical']),
  incidentKey: z.string().min(4).max(128).nullable().optional(),
  message: z.string().trim().min(2).max(400),
  metadata: z.record(z.unknown()).optional(),
});
