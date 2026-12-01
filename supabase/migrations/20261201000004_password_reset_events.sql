-- Allow password_reset_request events so drivers can notify admins from /forgot-password
alter table public.events drop constraint if exists events_event_type_check;
alter table public.events add constraint events_event_type_check check (
  event_type in (
    'drowsy_l1', 'drowsy_l2', 'sleep_l3', 'yawn', 'head_nod',
    'looking_away', 'no_face', 'speeding', 'harsh_brake',
    'long_shift', 'lockout_created', 'lockout_override',
    'password_reset_request'
  )
);
