import { supabase } from './supabase';
import { getAuditClientIp, getAuditDeviceInfo } from './auditLogger';

let lastRecordedTime = 0;

export async function getClientIp(): Promise<string> {
  return getAuditClientIp();
}

export function getDeviceInfo(): string {
  return getAuditDeviceInfo();
}

export type LoginEventType = 'login' | 'session_resume' | 'logout' | 'failed_login';

export async function recordLoginLog(params: {
  organization_id?: string | null;
  user_id?: string | null;
  user_email: string;
  user_name?: string | null;
  status?: 'success' | 'failed';
  event_type?: LoginEventType;
  platform?: 'web' | 'mobile';
  force?: boolean;
}): Promise<void> {
  const now = Date.now();
  const status = params.status || 'success';
  const eventType: LoginEventType =
    params.event_type || (status === 'failed' ? 'failed_login' : 'login');

  // Don't flood identical login logs within 5 minutes unless forced or failed/logout
  if (
    !params.force &&
    status === 'success' &&
    eventType !== 'logout' &&
    now - lastRecordedTime < 300000
  ) {
    return;
  }

  try {
    const ip = await getClientIp();
    const device = getDeviceInfo();
    const orgId = params.organization_id || '13b8da90-27d1-440d-a8f4-eb50dadd6391';
    const platform = params.platform || 'web';

    await supabase.from('user_login_logs').insert({
      organization_id: orgId,
      user_id: params.user_id || null,
      user_email: params.user_email,
      user_name: params.user_name || null,
      ip_address: ip,
      device_info: device,
      user_agent: typeof navigator !== 'undefined' ? navigator.userAgent : null,
      status,
      event_type: eventType,
      platform,
      created_at: new Date().toISOString(),
    });

    if (status === 'success') {
      lastRecordedTime = now;
    }
  } catch (err) {
    console.warn('Giriş logu kaydedilemedi:', err);
  }
}

/**
 * Records a 'Beni Hatırla' automatic session resume at most once per browser tab session
 * (and throttled per 2 hours across tabs in localStorage) so refreshes never spam logs.
 */
export function recordSessionResumeOnce(user: {
  id?: string | null;
  email: string;
  name?: string | null;
  organizationId?: string | null;
}): void {
  if (typeof window === 'undefined' || !user?.email) return;
  try {
    const userKey = (user.id || user.email).toLowerCase();
    const sessionFlag = `dars_web_session_logged_${userKey}`;
    if (sessionStorage.getItem(sessionFlag) === '1') return;

    const lastResumeKey = `dars_web_last_resume_ts_${userKey}`;
    const lastTs = Number(localStorage.getItem(lastResumeKey) || '0');
    const now = Date.now();
    sessionStorage.setItem(sessionFlag, '1');

    // Within 2 hours of an explicit login or another tab opening, skip duplicate resume log
    if (lastTs > 0 && now - lastTs < 2 * 60 * 60 * 1000) {
      return;
    }

    localStorage.setItem(lastResumeKey, String(now));
    void recordLoginLog({
      organization_id: user.organizationId,
      user_id: user.id || null,
      user_email: user.email,
      user_name: user.name || user.email,
      status: 'success',
      event_type: 'session_resume',
      platform: 'web',
      force: true,
    });
  } catch {}
}

export function markExplicitLoginSessionTimestamp(user: { id?: string | null; email: string }): void {
  if (typeof window === 'undefined' || !user?.email) return;
  try {
    const userKey = (user.id || user.email).toLowerCase();
    sessionStorage.setItem(`dars_web_session_logged_${userKey}`, '1');
    localStorage.setItem(`dars_web_last_resume_ts_${userKey}`, String(Date.now()));
  } catch {}
}
