import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { LoginForm } from '@/components/auth/LoginForm';
import { DriverWorkspace } from '@/components/drive/DriverWorkspace';

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: vi.fn(),
    refresh: vi.fn(),
  }),
}));

vi.mock('@mediapipe/tasks-vision', () => ({
  FilesetResolver: {
    forVisionTasks: vi.fn(async () => ({})),
  },
  FaceLandmarker: {
    createFromOptions: vi.fn(async () => ({
      detectForVideo: () => ({ faceLandmarks: [], facialTransformationMatrixes: [] }),
      close: vi.fn(),
    })),
  },
}));

describe('UI Components & Resilience', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('renders Driver and Fleet Admin login tabs cleanly', () => {
    render(<LoginForm initialTab="driver" />);
    expect(screen.getByLabelText(/Driver ID/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Fleet Admin/i }));
    expect(screen.getByLabelText(/Administrator Email/i)).toBeInTheDocument();
  });

  it('TEST 8 & TEST 3: Camera permission denial does not crash DriverWorkspace and server lockout disables Start Trip', async () => {
    const deniedErr = new Error('Permission denied');
    deniedErr.name = 'NotAllowedError';

    Object.defineProperty(globalThis.navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: vi.fn().mockRejectedValue(deniedErr),
      },
    });

    const futureLockout = new Date(Date.now() + 20 * 60_000).toISOString();

    render(
      <DriverWorkspace
        profile={{
          id: 'drv-1',
          company_id: 'comp-1',
          role: 'driver',
          full_name: 'Marcus Chen',
          email: null,
          driver_id: 'VGL-0001',
          must_change_password: false,
          is_active: true,
          lockout_until: futureLockout,
          last_seen_at: null,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        }}
        company={{
          id: 'comp-1',
          name: 'Apex Fleet',
          slug: 'apex',
          is_demo: false,
          created_at: new Date().toISOString(),
        }}
        settings={{
          company_id: 'comp-1',
          speed_limit_kmh: 80,
          ear_threshold: 0.21,
          perclos_threshold: 0.3,
          lockout_duration_minutes: 30,
          max_daily_driving_hours: 9,
          retention_days: 90,
          updated_at: new Date().toISOString(),
        }}
        initialActiveTrip={null}
        initialRecentTrips={[]}
        initialMonthlyScore={null}
        initialLockoutUntil={futureLockout}
        serverNow={new Date().toISOString()}
      />
    );

    await waitFor(() => {
      expect(screen.getByText(/Camera permission was denied/i)).toBeInTheDocument();
    });

    expect(screen.getByText(/Safety Lockout Active/i)).toBeInTheDocument();
    const startBtn = screen.getByRole('button', { name: /Start Trip/i });
    expect(startBtn).toBeDisabled();
  });
});
