/**
 * Scorenix 유입 출처(Attribution) 자동 캡처 유틸리티
 * - 최초 방문(First-Touch) 및 최근 캠페인(Last-Touch) UTM / Referrer를 localStorage에 보존
 * - 회원가입(/api/auth/*) 및 결제 검증(/api/payments/verify) 시 백엔드로 함께 전송
 */

export interface AttributionData {
    acquisition_source: string;
    utm_source: string;
    utm_medium: string;
    utm_campaign: string;
    referrer: string;
    landing_path: string;
    last_source?: string;
    captured_at?: string;
}

const FIRST_TOUCH_KEY = 'scorenix_attribution_first';
const LAST_TOUCH_KEY = 'scorenix_attribution_last';

function classifyReferrer(ref: string): string {
    if (!ref) return 'direct';
    try {
        const host = new URL(ref).hostname.toLowerCase();
        if (host.includes('scorenix.com') || host.includes('localhost') || host.includes('127.0.0.1') || host.includes('smart-proto-inv-2026')) {
            return '';
        }
        if (host.includes('threads.net') || host.includes('threads.com')) return 'threads';
        if (host.includes('instagram.com')) return 'instagram';
        if (host.includes('youtube.com') || host.includes('youtu.be')) return 'youtube';
        if (host.includes('blogspot.com')) return 'blogger';
        if (host.includes('naver.com')) return 'naver';
        if (host.includes('google.')) return 'google';
        if (host.includes('daum.net') || host.includes('kakao')) return 'daum_kakao';
        if (host.includes('twitter.com') || host.includes('x.com') || host === 't.co') return 'twitter';
        if (host.includes('facebook.com') || host.includes('fb.com')) return 'facebook';
        if (host.includes('bing.com')) return 'bing';
        if (host.includes('perplexity.ai')) return 'perplexity';
        if (host.includes('chatgpt.com') || host.includes('openai.com')) return 'chatgpt';
        return `referral:${host.replace(/^www\./, '')}`;
    } catch {
        return 'direct';
    }
}

export function captureAttribution(): AttributionData | null {
    if (typeof window === 'undefined') return null;

    try {
        const params = new URLSearchParams(window.location.search);
        const utmSource = (params.get('utm_source') || '').trim().toLowerCase();
        const utmMedium = (params.get('utm_medium') || '').trim().toLowerCase();
        const utmCampaign = (params.get('utm_campaign') || '').trim();
        const fromParam = (params.get('from') || '').trim().toLowerCase();
        const rawRef = (document.referrer || '').trim();
        const refChannel = classifyReferrer(rawRef);

        const resolvedSource = utmSource
            || (fromParam === 'pseo' ? 'pseo_hub' : '')
            || refChannel
            || 'direct';

        const currentVisit: AttributionData = {
            acquisition_source: resolvedSource,
            utm_source: utmSource || resolvedSource,
            utm_medium: utmMedium || (utmSource ? 'utm' : (refChannel ? 'referral' : 'direct')),
            utm_campaign: utmCampaign,
            referrer: rawRef.slice(0, 300),
            landing_path: (window.location.pathname + window.location.search).slice(0, 200),
            captured_at: new Date().toISOString(),
        };

        // First-Touch 저장: 기존 기록이 없거나 기존이 'direct'였는데 이번에 실제 외부/UTM 유입이면 업그레이드
        const rawFirst = localStorage.getItem(FIRST_TOUCH_KEY);
        let firstTouch: AttributionData | null = null;
        if (rawFirst) {
            try { firstTouch = JSON.parse(rawFirst); } catch { firstTouch = null; }
        }
        if (!firstTouch || (firstTouch.acquisition_source === 'direct' && resolvedSource !== 'direct')) {
            firstTouch = currentVisit;
            localStorage.setItem(FIRST_TOUCH_KEY, JSON.stringify(firstTouch));
        }

        // Last-Touch 저장: 외부 유입이나 UTM이 있는 경우 항상 최신화
        if (resolvedSource !== 'direct' || !localStorage.getItem(LAST_TOUCH_KEY)) {
            localStorage.setItem(LAST_TOUCH_KEY, JSON.stringify(currentVisit));
        }

        return firstTouch;
    } catch {
        return null;
    }
}

export function getAttributionPayload(): AttributionData {
    if (typeof window === 'undefined') {
        return {
            acquisition_source: 'direct',
            utm_source: 'direct',
            utm_medium: 'direct',
            utm_campaign: '',
            referrer: '',
            landing_path: '/',
        };
    }

    try {
        const rawFirst = localStorage.getItem(FIRST_TOUCH_KEY);
        const rawLast = localStorage.getItem(LAST_TOUCH_KEY);
        const first: AttributionData | null = rawFirst ? JSON.parse(rawFirst) : captureAttribution();
        const last: AttributionData | null = rawLast ? JSON.parse(rawLast) : null;

        const base = first || {
            acquisition_source: 'direct',
            utm_source: 'direct',
            utm_medium: 'direct',
            utm_campaign: '',
            referrer: '',
            landing_path: window.location.pathname,
        };
        return {
            ...base,
            last_source: last?.acquisition_source || base.acquisition_source,
        };
    } catch {
        return {
            acquisition_source: 'direct',
            utm_source: 'direct',
            utm_medium: 'direct',
            utm_campaign: '',
            referrer: '',
            landing_path: '/',
        };
    }
}
