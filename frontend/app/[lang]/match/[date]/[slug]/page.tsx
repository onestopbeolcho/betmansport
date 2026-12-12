import React from 'react';
import { Metadata } from 'next';
import { notFound } from 'next/navigation';
import Navbar from '../../../../components/Navbar';
import DeadlineBanner from '../../../../components/DeadlineBanner';
import ProAnalysisPanel from '../../../../components/ProAnalysisPanel';

// Since this is a server component, we use the absolute URL for backend calls
const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'https://scorenix-backend-n5dv44kdaa-du.a.run.app';
const SITE_URL = 'https://scorenix.com';
const OG_IMAGE_URL = `${SITE_URL}/og-image.png`;

interface MatchPageProps {
    params: Promise<{
        lang: string;
        date: string;       // e.g., "2026-12-02"
        slug: string;       // e.g., "arsenal-vs-chelsea"
    }>;
}

const LEAGUE_COUNTRY_KEYWORDS: Array<[string, string]> = [
    ['premier league', 'United Kingdom'],
    ['epl', 'United Kingdom'],
    ['championship', 'United Kingdom'],
    ['efl', 'United Kingdom'],
    ['fa cup', 'United Kingdom'],
    ['scotland', 'United Kingdom'],
    ['la liga', 'Spain'],
    ['segunda', 'Spain'],
    ['spain', 'Spain'],
    ['austria', 'Austria'],
    ['bundesliga', 'Germany'],
    ['germany', 'Germany'],
    ['brazil', 'Brazil'],
    ['brasileir', 'Brazil'],
    ['serie a', 'Italy'],
    ['italy', 'Italy'],
    ['ligue 1', 'France'],
    ['ligue_one', 'France'],
    ['france', 'France'],
    ['eredivisie', 'Netherlands'],
    ['netherlands', 'Netherlands'],
    ['portugal', 'Portugal'],
    ['primeira', 'Portugal'],
    ['belgium', 'Belgium'],
    ['turkey', 'Turkey'],
    ['super lig', 'Turkey'],
    ['switzerland', 'Switzerland'],
    ['denmark', 'Denmark'],
    ['norway', 'Norway'],
    ['sweden', 'Sweden'],
    ['greece', 'Greece'],
    ['czech', 'Czech Republic'],
    ['poland', 'Poland'],
    ['croatia', 'Croatia'],
    ['serbia', 'Serbia'],
    ['uefa', 'Europe'],
    ['champions league', 'Europe'],
    ['europa league', 'Europe'],
    ['k league', 'South Korea'],
    ['kleague', 'South Korea'],
    ['k리그', 'South Korea'],
    ['kbo', 'South Korea'],
    ['kbl', 'South Korea'],
    ['wkbl', 'South Korea'],
    ['j1 league', 'Japan'],
    ['jleague', 'Japan'],
    ['j리그', 'Japan'],
    ['npb', 'Japan'],
    ['china', 'China'],
    ['australia', 'Australia'],
    ['a-league', 'Australia'],
    ['saudi', 'Saudi Arabia'],
    ['india', 'India'],
    ['mlb', 'United States'],
    ['nba', 'United States'],
    ['nhl', 'United States'],
    ['nfl', 'United States'],
    ['mls', 'United States'],
    ['usa', 'United States'],
    ['liga mx', 'Mexico'],
    ['mexico', 'Mexico'],
    ['argentina', 'Argentina'],
    ['egypt', 'Egypt'],
];

const LEAGUE_ORGANIZER_MAP: Array<[string, string]> = [
    ['epl', 'Premier League'],
    ['premier league', 'Premier League'],
    ['championship', 'EFL Championship'],
    ['la liga 2', 'La Liga 2'],
    ['segunda', 'La Liga 2'],
    ['la liga', 'La Liga'],
    ['austria', 'Austrian Football Bundesliga'],
    ['bundesliga', 'Bundesliga'],
    ['brazil', 'Brasileirão Série A'],
    ['brasileir', 'Brasileirão Série A'],
    ['serie a', 'Serie A'],
    ['ligue 1', 'Ligue 1'],
    ['ligue_one', 'Ligue 1'],
    ['champions league', 'UEFA Champions League'],
    ['europa league', 'UEFA Europa League'],
    ['conference league', 'UEFA Conference League'],
    ['eredivisie', 'Eredivisie'],
    ['portugal', 'Liga Portugal'],
    ['k league', 'K League 1'],
    ['kleague', 'K League 1'],
    ['j1 league', 'J1 League'],
    ['jleague', 'J1 League'],
    ['mls', 'MLS'],
    ['liga mx', 'Liga MX'],
    ['mlb', 'MLB'],
    ['nba', 'NBA'],
    ['nhl', 'NHL'],
    ['kbl', 'KBL'],
    ['kbo', 'KBO'],
];

function resolveLeagueCountry(league?: string, sport?: string): string {
    const low = (league || '').toLowerCase();
    for (const [kw, country] of LEAGUE_COUNTRY_KEYWORDS) {
        if (low.includes(kw)) return country;
    }
    const sLow = (sport || '').toLowerCase();
    if (sLow === 'baseball' || sLow === 'basketball' || sLow === 'icehockey' || sLow === 'hockey') {
        return 'United States';
    }
    return 'International';
}

function cleanOrganizerName(league?: string, sport?: string): string {
    const raw = (league || '').trim();
    const low = raw.toLowerCase();
    for (const [kw, orgName] of LEAGUE_ORGANIZER_MAP) {
        if (low.includes(kw)) return orgName;
    }
    if (raw) {
        const cleaned = raw.replace(/\s*\([^)]*\)\s*$/, '').trim();
        return cleaned || raw;
    }
    return (sport || 'Global Sports League').trim();
}

function formatMmDd(dateStr: string): string {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr || '');
    if (m) return `${m[2]}/${m[3]}`;
    return dateStr || '';
}

function normalizeEventTimes(matchTime?: string, fallbackDate?: string) {
    let startDt: Date | null = null;
    const raw = (matchTime || '').trim();
    if (raw) {
        let candidate = raw.replace(' ', 'T');
        if (/^\d{4}-\d{2}-\d{2}$/.test(candidate)) {
            candidate = `${candidate}T12:00:00Z`;
        } else if (!/[zZ]$|[+-]\d{2}:?\d{2}$/.test(candidate)) {
            candidate = `${candidate}Z`;
        }
        const parsed = new Date(candidate);
        if (!Number.isNaN(parsed.getTime())) {
            startDt = parsed;
        }
    }
    if (!startDt) {
        const fallbackIso = /^\d{4}-\d{2}-\d{2}$/.test(fallbackDate || '')
            ? `${fallbackDate}T12:00:00Z`
            : new Date().toISOString();
        startDt = new Date(fallbackIso);
    }
    const endDt = new Date(startDt.getTime() + 2 * 60 * 60 * 1000);
    const startIso = startDt.toISOString().replace(/\.\d{3}Z$/, 'Z');
    const endIso = endDt.toISOString().replace(/\.\d{3}Z$/, 'Z');
    const isCompleted = endDt.getTime() < Date.now();
    return { startIso, endIso, isCompleted };
}

function buildLocalizedTitle(lang: string, homeName: string, awayName: string, dateStr: string): string {
    const mmDd = formatMmDd(dateStr);
    if (lang === 'ko') {
        return `${homeName} vs ${awayName} AI 승부예측·배당 분석 (${mmDd}) | Scorenix`;
    }
    if (lang === 'ja') {
        return `${homeName} vs ${awayName} AI勝敗予測・オッズ分析 (${mmDd}) | Scorenix`;
    }
    if (lang === 'zh') {
        return `${homeName} vs ${awayName} AI胜负预测与赔率分析 (${mmDd}) | Scorenix`;
    }
    return `${homeName} vs ${awayName} AI Prediction & Odds Analysis (${mmDd}) | Scorenix`;
}

function buildLocalizedDescription(lang: string, homeName: string, awayName: string, match: any): string {
    const orgName = cleanOrganizerName(match.league, match.sport);
    if (lang === 'ko') {
        const drawPart = match.draw_odds > 1.0 ? `, 무승부 ${match.draw_prob}%` : '';
        return `${match.date} ${orgName} ${homeName} vs ${awayName} 경기의 Scorenix 3-Pillar AI 승부예측(홈 ${match.home_prob}%${drawPart}, 원정 ${match.away_prob}%), 글로벌 배당 흐름, 포아송 기대득점(xG) 및 7-Factor 분석 리포트.`;
    }
    const drawPart = match.draw_odds > 1.0 ? `, Draw ${match.draw_prob}%` : '';
    return `Scorenix 3-Pillar AI prediction and odds analysis for ${homeName} vs ${awayName} (${orgName}, ${match.date}): Home ${match.home_prob}%${drawPart}, Away ${match.away_prob}%, expected goals (xG), and 7-Factor tactical insights.`;
}

function buildSportsEventJsonLd(lang: string, match: any, canonical: string, description: string) {
    const homeEn = match.home || 'Home Team';
    const awayEn = match.away || 'Away Team';
    const homeName = lang === 'ko' && match.home_ko ? match.home_ko : homeEn;
    const awayName = lang === 'ko' && match.away_ko ? match.away_ko : awayEn;

    const { startIso, endIso, isCompleted } = normalizeEventTimes(match.match_time, match.date);
    const eventStatus = isCompleted
        ? 'https://schema.org/EventCompleted'
        : 'https://schema.org/EventScheduled';

    const country = resolveLeagueCountry(match.league, match.sport);
    const venueName = (match.venue || '').trim();
    const venueAddress = (match.venue_address || '').trim();

    const placeName = venueName || `${homeEn} Home Stadium`;
    const placeAddress: Record<string, string> = {
        '@type': 'PostalAddress',
        addressCountry: country,
    };
    if (venueName && venueAddress) {
        placeAddress.addressLocality = venueAddress;
    }

    const homeTeamObj = lang === 'ko' && match.home_ko
        ? { '@type': 'SportsTeam', name: homeName, alternateName: homeEn }
        : { '@type': 'SportsTeam', name: homeEn };
    const awayTeamObj = lang === 'ko' && match.away_ko
        ? { '@type': 'SportsTeam', name: awayName, alternateName: awayEn }
        : { '@type': 'SportsTeam', name: awayEn };

    const organizerName = cleanOrganizerName(match.league, match.sport);

    return {
        '@context': 'https://schema.org',
        '@type': 'SportsEvent',
        name: lang === 'ko' && match.home_ko && match.away_ko
            ? `${homeName} vs ${awayName} (${homeEn} vs ${awayEn})`
            : `${homeEn} vs ${awayEn}`,
        startDate: startIso,
        endDate: endIso,
        eventStatus,
        location: {
            '@type': 'Place',
            name: placeName,
            address: placeAddress,
        },
        image: [OG_IMAGE_URL],
        description,
        url: canonical,
        homeTeam: homeTeamObj,
        awayTeam: awayTeamObj,
        performer: [homeTeamObj, awayTeamObj],
        organizer: {
            '@type': 'Organization',
            name: organizerName,
            url: SITE_URL,
        },
    };
}

async function getMatchData(date: string, slug: string) {
    try {
        const res = await fetch(`${API_BASE_URL}/api/ai/match-list`, { next: { revalidate: 3600 } });
        if (!res.ok) return null;
        const data = await res.json();
        const matches = data.matches || [];

        // Find matching by date and slug
        const match = matches.find((m: any) => m.date === date && m.slug === slug)
            || matches.find((m: any) => m.slug === slug);
        if (!match) return null;

        // Fetch detailed AI prediction & match details
        const [predRes, detailRes] = await Promise.all([
            fetch(`${API_BASE_URL}/api/ai/predictions/${encodeURIComponent(match.match_id)}`, { next: { revalidate: 3600 } }).catch(() => null),
            fetch(`${API_BASE_URL}/api/ai/match-detail/${encodeURIComponent(match.match_id)}`, { next: { revalidate: 3600 } }).catch(() => null),
        ]);

        const prediction = predRes?.ok ? await predRes.json() : null;
        const detail = detailRes?.ok ? await detailRes.json() : null;

        return { match, prediction, detail };
    } catch (e) {
        console.error('Match data fetch error:', e);
        return null;
    }
}

export async function generateStaticParams() {
    try {
        const res = await fetch(`${API_BASE_URL}/api/ai/match-list`);
        if (!res.ok) return [{ lang: 'ko', date: '2026-01-01', slug: 'demo' }];
        const data = await res.json();
        const matches = data.matches || [];

        const params: Array<{ lang: string; date: string; slug: string }> = [];
        for (const match of matches) {
            if (!match.date || !match.slug) continue;
            for (const lang of ['ko', 'en', 'ja', 'zh']) {
                params.push({
                    lang,
                    date: match.date,
                    slug: match.slug,
                });
            }
        }
        if (params.length === 0) return [{ lang: 'ko', date: '2026-01-01', slug: 'demo' }];
        return params;
    } catch (e) {
        console.error('generateStaticParams error:', e);
        return [{ lang: 'ko', date: '2026-01-01', slug: 'demo' }];
    }
}

export async function generateMetadata({ params }: MatchPageProps): Promise<Metadata> {
    const { lang, date, slug } = await params;
    const data = await getMatchData(date, slug);

    if (!data || !data.match) {
        return {
            title: { absolute: 'Match Not Found | Scorenix' },
            description: 'The requested match data could not be found.',
        };
    }

    const { match } = data;
    const homeName = lang === 'ko' && match.home_ko ? match.home_ko : match.home;
    const awayName = lang === 'ko' && match.away_ko ? match.away_ko : match.away;

    const title = buildLocalizedTitle(lang, homeName, awayName, match.date || date);
    const description = buildLocalizedDescription(lang, homeName, awayName, match);
    const canonical = `${SITE_URL}/${lang}/match/${match.date || date}/${match.slug || slug}`;

    return {
        title: { absolute: title },
        description,
        robots: {
            index: false,
            follow: true,
        },
        openGraph: {
            title,
            description,
            type: 'article',
            url: canonical,
            siteName: 'Scorenix',
            images: [
                {
                    url: OG_IMAGE_URL,
                    width: 1200,
                    height: 630,
                    alt: title,
                },
            ],
        },
        twitter: {
            card: 'summary_large_image',
            title,
            description,
            images: [OG_IMAGE_URL],
        },
        alternates: {
            canonical,
        },
    };
}

export default async function MatchDetailPage({ params }: MatchPageProps) {
    const { lang, date, slug } = await params;
    const data = await getMatchData(date, slug);

    if (!data || !data.match) {
        notFound();
    }

    const { match, prediction, detail } = data;
    const homeName = lang === 'ko' && match.home_ko ? match.home_ko : match.home;
    const awayName = lang === 'ko' && match.away_ko ? match.away_ko : match.away;
    const mmDd = formatMmDd(match.date || date);
    const canonical = `${SITE_URL}/${lang}/match/${match.date || date}/${match.slug || slug}`;
    const description = buildLocalizedDescription(lang, homeName, awayName, match);
    const sportsEventJsonLd = buildSportsEventJsonLd(lang, match, canonical, description);

    const safePrediction = prediction && !prediction.detail ? {
        ...prediction,
        confidence: Number(prediction.confidence ?? Math.max(match.home_prob || 45, match.away_prob || 30)),
        recommendation: prediction.recommendation || ((match.home_prob || 45) >= (match.away_prob || 30) ? 'HOME' : 'AWAY'),
        home_win_prob: Number(prediction.home_win_prob ?? match.home_prob ?? 45),
        draw_prob: Number(prediction.draw_prob ?? match.draw_prob ?? 0),
        away_win_prob: Number(prediction.away_win_prob ?? match.away_prob ?? 45),
        factors: Array.isArray(prediction.factors) ? prediction.factors : [],
        home_rank: Number(prediction.home_rank ?? 0),
        away_rank: Number(prediction.away_rank ?? 0),
        home_form: typeof prediction.home_form === 'string' ? prediction.home_form : '',
        away_form: typeof prediction.away_form === 'string' ? prediction.away_form : '',
        injuries_home: Array.isArray(prediction.injuries_home) ? prediction.injuries_home : [],
        injuries_away: Array.isArray(prediction.injuries_away) ? prediction.injuries_away : [],
    } : null;

    return (
        <div className="min-h-screen flex flex-col font-sans" style={{ background: 'var(--bg-primary)' }}>
            <script
                type="application/ld+json"
                dangerouslySetInnerHTML={{ __html: JSON.stringify(sportsEventJsonLd) }}
            />
            <DeadlineBanner />
            <Navbar />

            <main className="flex-grow max-w-5xl mx-auto px-4 sm:px-6 py-8 w-full">
                {/* Header Section */}
                <div className="mb-8 p-6 rounded-2xl border" style={{
                    background: 'var(--bg-card)',
                    borderColor: 'var(--border-color)',
                    boxShadow: '0 10px 30px rgba(0,0,0,0.2)',
                }}>
                    <div className="text-center mb-6">
                        <div className="inline-block px-3 py-1 text-xs font-bold rounded-full mb-3" style={{ background: 'rgba(139,92,246,0.15)', color: '#8b5cf6' }}>
                            {match.league || 'Sports'} • {match.date} ({mmDd})
                        </div>
                        <h1 className="text-2xl sm:text-4xl font-black text-white flex flex-col sm:flex-row items-center justify-center gap-3">
                            <span style={{ color: '#00d4ff' }}>{homeName}</span>
                            <span className="text-sm font-bold opacity-50 px-3">VS</span>
                            <span style={{ color: '#8b5cf6' }}>{awayName}</span>
                        </h1>
                    </div>

                    {/* Odds Display */}
                    <div className="flex flex-wrap justify-center gap-4 mt-6">
                        <div className="flex-1 min-w-[100px] text-center p-3 rounded-xl bg-white/5 border border-white/10">
                            <div className="text-xs text-white/50 mb-1">HOME</div>
                            <div className="text-xl font-bold" style={{ color: '#00d4ff' }}>{match.home_odds?.toFixed(2) || '-'}</div>
                            <div className="text-[10px] text-white/40 mt-1">{match.home_prob}%</div>
                        </div>
                        {match.draw_odds > 1.0 && (
                            <div className="flex-1 min-w-[100px] text-center p-3 rounded-xl bg-white/5 border border-white/10">
                                <div className="text-xs text-white/50 mb-1">DRAW</div>
                                <div className="text-xl font-bold font-mono text-white/80">{match.draw_odds?.toFixed(2) || '-'}</div>
                                <div className="text-[10px] text-white/40 mt-1">{match.draw_prob}%</div>
                            </div>
                        )}
                        <div className="flex-1 min-w-[100px] text-center p-3 rounded-xl bg-white/5 border border-white/10">
                            <div className="text-xs text-white/50 mb-1">AWAY</div>
                            <div className="text-xl font-bold" style={{ color: '#8b5cf6' }}>{match.away_odds?.toFixed(2) || '-'}</div>
                            <div className="text-[10px] text-white/40 mt-1">{match.away_prob}%</div>
                        </div>
                    </div>
                </div>

                {/* AI Prediction Section */}
                {safePrediction && (
                    <div className="mb-8 p-6 rounded-2xl border" style={{
                        background: 'linear-gradient(180deg, rgba(139,92,246,0.05) 0%, transparent 100%)',
                        borderColor: 'rgba(139,92,246,0.2)',
                    }}>
                        <ProAnalysisPanel
                            prediction={safePrediction}
                            homeTeam={homeName}
                            awayTeam={awayName}
                            historyData={Array.isArray(detail?.history) ? detail.history : []}
                            injuries={{
                                home: Array.isArray(detail?.injuries?.home) ? detail.injuries.home : [],
                                away: Array.isArray(detail?.injuries?.away) ? detail.injuries.away : [],
                            }}
                            userTier="free"
                        />

                        {/* Go to Market Button */}
                        <div className="mt-8 text-center">
                            <a href={`/${lang}/bets`} className="inline-flex items-center gap-2 px-6 py-3 rounded-xl font-bold bg-white/10 hover:bg-white/20 transition-colors text-white">
                                <span>{lang === 'ko' ? '전체 스코어닉스 분석 보기' : 'View Full Scorenix Analysis'}</span>
                                <span>→</span>
                            </a>
                        </div>
                    </div>
                )}
            </main>
        </div>
    );
}
