import type { DriverAlertState, EscalationLevel } from '@/types/domain';

export interface EscalationStatus {
  level: EscalationLevel;
  bannerText: string | null;
  bannerTone: 'none' | 'amber' | 'red';
  screenFlash: boolean;
  hazardLights: boolean;
  disableDrivingInput: boolean;
  autoDecelerateKmhPerSec: number;
  shouldPlaySoftBeep: boolean;
  shouldPlayLoudAlarm: boolean;
  shouldPlayContinuousAlarm: boolean;
  newSleepIncidentKey: string | null;
  newEscalationEvent: {
    level: EscalationLevel;
    eventType: 'drowsy_l1' | 'drowsy_l2' | 'sleep_l3';
    message: string;
  } | null;
}

export class EscalationEngine {
  private level: EscalationLevel = 'L0_NORMAL';
  private drowsySinceMs: number | null = null;
  private lastSoftBeepMs = 0;
  private activeIncidentKey: string | null = null;
  private l1LoggedForEpisode = false;
  private l2LoggedForEpisode = false;
  private sleepIncidentDispatched = false;

  reset(): void {
    this.level = 'L0_NORMAL';
    this.drowsySinceMs = null;
    this.lastSoftBeepMs = 0;
    this.activeIncidentKey = null;
    this.l1LoggedForEpisode = false;
    this.l2LoggedForEpisode = false;
    this.sleepIncidentDispatched = false;
  }

  getLevel(): EscalationLevel {
    return this.level;
  }

  step(
    nowMs: number,
    state: DriverAlertState,
    alertness: number
  ): EscalationStatus {
    let newSleepIncidentKey: string | null = null;
    let newEscalationEvent: EscalationStatus['newEscalationEvent'] = null;

    if (state === 'SLEEPING') {
      if (!this.activeIncidentKey) {
        this.activeIncidentKey = `sleep-${Math.floor(nowMs)}`;
      }
      if (!this.sleepIncidentDispatched) {
        this.sleepIncidentDispatched = true;
        newSleepIncidentKey = this.activeIncidentKey;
        newEscalationEvent = {
          level: 'L3_SLEEPING',
          eventType: 'sleep_l3',
          message: 'L3 Sleeping detected — hazard lights active, auto-deceleration & lockout triggered',
        };
      }
      this.level = 'L3_SLEEPING';
      return {
        level: 'L3_SLEEPING',
        bannerText: 'SLEEPING DETECTED — PULL OVER IMMEDIATELY. SAFETY LOCKOUT ACTIVE.',
        bannerTone: 'red',
        screenFlash: true,
        hazardLights: true,
        disableDrivingInput: true,
        autoDecelerateKmhPerSec: 8,
        shouldPlaySoftBeep: false,
        shouldPlayLoudAlarm: false,
        shouldPlayContinuousAlarm: true,
        newSleepIncidentKey,
        newEscalationEvent,
      };
    }

    // If previously in L3_SLEEPING and server lockout is still enforced externally,
    // reset episode tracking only when recovering out of SLEEPING/DROWSY.
    if (state === 'DROWSY') {
      if (this.drowsySinceMs === null) {
        this.drowsySinceMs = nowMs;
      }
      const drowsyMs = nowMs - this.drowsySinceMs;

      if (drowsyMs >= 10_000 || alertness < 40) {
        this.level = 'L2_DROWSY';
        if (!this.l2LoggedForEpisode) {
          this.l2LoggedForEpisode = true;
          newEscalationEvent = {
            level: 'L2_DROWSY',
            eventType: 'drowsy_l2',
            message: 'L2 Drowsiness escalation — pull over safely',
          };
        }
        return {
          level: 'L2_DROWSY',
          bannerText: 'Pull over safely.',
          bannerTone: 'red',
          screenFlash: true,
          hazardLights: false,
          disableDrivingInput: false,
          autoDecelerateKmhPerSec: 0,
          shouldPlaySoftBeep: false,
          shouldPlayLoudAlarm: true,
          shouldPlayContinuousAlarm: false,
          newSleepIncidentKey: null,
          newEscalationEvent,
        };
      }

      if (drowsyMs >= 3_000) {
        this.level = 'L1_DROWSY';
        let shouldPlaySoftBeep = false;
        if (nowMs - this.lastSoftBeepMs >= 2000) {
          this.lastSoftBeepMs = nowMs;
          shouldPlaySoftBeep = true;
        }
        if (!this.l1LoggedForEpisode) {
          this.l1LoggedForEpisode = true;
          newEscalationEvent = {
            level: 'L1_DROWSY',
            eventType: 'drowsy_l1',
            message: 'L1 Drowsiness advisory — stay alert',
          };
        }
        return {
          level: 'L1_DROWSY',
          bannerText: 'Stay alert.',
          bannerTone: 'amber',
          screenFlash: false,
          hazardLights: false,
          disableDrivingInput: false,
          autoDecelerateKmhPerSec: 0,
          shouldPlaySoftBeep,
          shouldPlayLoudAlarm: false,
          shouldPlayContinuousAlarm: false,
          newSleepIncidentKey: null,
          newEscalationEvent,
        };
      }

      // Drowsy for < 3s (still L0)
      this.level = 'L0_NORMAL';
      return {
        level: 'L0_NORMAL',
        bannerText: null,
        bannerTone: 'none',
        screenFlash: false,
        hazardLights: false,
        disableDrivingInput: false,
        autoDecelerateKmhPerSec: 0,
        shouldPlaySoftBeep: false,
        shouldPlayLoudAlarm: false,
        shouldPlayContinuousAlarm: false,
        newSleepIncidentKey: null,
        newEscalationEvent: null,
      };
    }

    // ALERT or DISTRACTED -> return to L0_NORMAL
    this.level = 'L0_NORMAL';
    this.drowsySinceMs = null;
    this.l1LoggedForEpisode = false;
    this.l2LoggedForEpisode = false;
    this.activeIncidentKey = null;
    this.sleepIncidentDispatched = false;

    return {
      level: 'L0_NORMAL',
      bannerText: null,
      bannerTone: 'none',
      screenFlash: false,
      hazardLights: false,
      disableDrivingInput: false,
      autoDecelerateKmhPerSec: 0,
      shouldPlaySoftBeep: false,
      shouldPlayLoudAlarm: false,
      shouldPlayContinuousAlarm: false,
      newSleepIncidentKey: null,
      newEscalationEvent: null,
    };
  }
}
