"use client";
import React, { useEffect, useState, useMemo } from "react";
import Link from "next/link";
import { useAuth } from "../context/AuthContext";
import {
    fetchProtoRoundWithFallback,
    DEFAULT_BETMAN_CATALOG,
    BetmanGameCatalogItem,
} from "../lib/protoFallback";
import CommunityAndStoreLounge from "./CommunityAndStoreLounge";

interface W5LAnalysis {
    win_prob: number;
    close5_prob: number;
    lose_prob: number;
    expected_margin: number;
    primary_code: string;
    primary_label: string;
    primary_prob: number;
    secondary_code: string;
    secondary_prob: number;
    multi_recommend: string;
}

interface ScoreBracketItem {
    bracket_no: number;
    label: string;
    prob_pct: number;
    rank: number;
}

interface SpecialBrackets {
    expected_home_pts: number;
    expected_away_pts: number;
    expected_total_pts: number;
    home_top1_bracket: string;
    home_top1_prob: number;
    home_top2_bracket: string;
    home_top2_prob: number;
    away_top1_bracket: string;
    away_top1_prob: number;
    away_top2_bracket: string;
    away_top2_prob: number;
    home_brackets: ScoreBracketItem[];
    away_brackets: ScoreBracketItem[];
    half_expected_home_pts: number;
    half_expected_away_pts: number;
    half_home_top_bracket: string;
    half_away_top_bracket: string;
}

interface AiDetailReport {
    headline: string;
    tactical_summary: string;
    metric_pills?: string[];
    pillar_weights: {
        market_probability_pct: number;
        poisson_pythagorean_pct: number;
        tactical_momentum_pct: number;
    };
    seven_factors: {
        name: string;
        score: number;
        comment: string;
    }[];
}

interface ProtoMatch {
    game_no: number;
    game_no_label: string;
    fixture_id: string;
    league: string;
    sport: string;
    stadium?: string;
    proto_market_type?: string;
    betman_home: string;
    betman_away: string;
    home_ko: string;
    away_ko: string;
    cutoff_time: string;
    kickoff_display: string;
    betman_home_odds: number;
    betman_draw_odds: number;
    betman_away_odds: number;
    global_home_odds: number;
    global_draw_odds: number;
    global_away_odds: number;
    ai_home_prob: number;
    ai_draw_prob: number;
    ai_away_prob: number;
    vote_total?: number;
    vote_home_pct?: number;
    vote_mid_pct?: number;
    vote_away_pct?: number;
    w5l_analysis?: W5LAnalysis | null;
    special_brackets?: SpecialBrackets | null;
    ai_detail_report?: AiDetailReport;
    ai_pick_code: string;
    ai_pick_label: string;
    ai_pick_full_label: string;
    ai_pick_prob: number;
    ai_pick_odds: number;
    ai_confidence: number;
    payout_efficiency: number;
    expected_value_pct: number;
    is_killer_pick: boolean;
    is_trap_candidate: boolean;
    trap_risk_score: number;
    upset_or_draw_prob: number;
    trap_reason: string;
    value_reason: string;
}

interface ProtoReportData {
    game_key?: string;
    gm_id?: string;
    gm_ts?: string;
    game_name?: string;
    game_category?: string;
    game_type?: string;
    sport?: string;
    rule_summary?: string;
    selection_guide?: string;
    round_id: string;
    display_round_no: string;
    round_title: string;
    published_at: string;
    published_date: string;
    sale_end_display?: string;
    forward_amount?: number;
    total_sell_amount?: number;
    total_matches: number;
    killer_picks_count: number;
    available_games?: BetmanGameCatalogItem[];
    recent_5_rounds_banner: {
        headline: string;
        combo_accuracy_pct: number;
        single_pick_accuracy_pct: number;
        hit_rounds: number;
        total_rounds: number;
        avg_hit_odds: number;
    };
    section_a_combos: {
        main_2folder: {
            title: string;
            badge: string;
            folder_count: number;
            total_odds: number;
            hit_probability_pct: number;
            recommended_weight_pct: number;
            summary: string;
            picks: ProtoMatch[];
        };
        value_3folder: {
            title: string;
            badge: string;
            folder_count: number;
            total_odds: number;
            hit_probability_pct: number;
            recommended_weight_pct: number;
            summary: string;
            picks: ProtoMatch[];
        };
    };
    section_b_value_top5: ProtoMatch[];
    section_c_traps: ProtoMatch[];
    matches: ProtoMatch[];
}

type SimulationModelId = "MODEL_CONSERVATIVE" | "MODEL_STANDARD" | "MODEL_EXTENDED" | "MODEL_DEFENSIVE";

interface MatchMarkingStrategy {
    match: ProtoMatch;
    role: "BANKER" | "DUAL" | "TRIPLE_TRAP";
    roleBadge: string;
    primaryMark: "승" | "무" | "5" | "패";
    secondaryMark: "승" | "무" | "5" | "패" | null;
    tertiaryMark: "승" | "무" | "5" | "패" | null;
    activeMarks: ("승" | "무" | "5" | "패")[];
    voteGapComment: string;
    strategyReason: string;
}

export default function ProtoRoundDashboard() {
    const { user } = useAuth();
    const [data, setData] = useState<ProtoReportData | null>(null);
    const [selectedGameKey, setSelectedGameKey] = useState<string>("current");
    const [gameCatFilter, setGameCatFilter] = useState<string>("ALL");
    const [showAllGames, setShowAllGames] = useState<boolean>(false);
    const [loading, setLoading] = useState(true);
    const [switchingGame, setSwitchingGame] = useState(false);
    const [simModel, setSimModel] = useState<SimulationModelId>("MODEL_STANDARD");
    const [filterTab, setFilterTab] = useState<"ALL" | "KILLER" | "VALUE" | "TRAP">("ALL");
    const [searchQuery, setSearchQuery] = useState("");
    const [previewGameNo, setPreviewGameNo] = useState<number | null>(null);
    const [unlockReasonBanner, setUnlockReasonBanner] = useState<string | null>(null);
    const [pseoContext, setPseoContext] = useState<{
        label: string;
        hub?: string;
        league?: string;
        team?: string;
        intent?: string;
    } | null>(null);
    const [activeReportMatch, setActiveReportMatch] = useState<ProtoMatch | null>(null);
    const [verifiedStats, setVerifiedStats] = useState<{
        total_graded: number;
        hits: number;
        single_hits?: number;
        dual_shield_hits?: number;
        accuracy_pct: number;
    } | null>(null);

    // 🏪 판매점(점주) 전용 모드 & 매장 PC 전광판 상태
    const [isStoreMode, setIsStoreMode] = useState(false);
    const [storeName, setStoreName] = useState("역삼 행운복권방");
    const [kioskMode, setKioskMode] = useState(false);
    const [autoRotateGames, setAutoRotateGames] = useState(false);

    const isPaidUser = useMemo(() => {
        if (isStoreMode) return true;
        if (!user) return false;
        const role = (user.role || "").toLowerCase();
        const tier = (user.tier || "").toLowerCase();
        return (
            ["pro", "vip", "premium", "admin", "round_pass", "store_b2b"].includes(role) ||
            ["pro", "vip", "premium", "admin", "round_pass", "store_b2b"].includes(tier)
        );
    }, [user, isStoreMode]);

    const loadGameReport = async (gameKey: string, isInitial = false) => {
        if (isInitial) setLoading(true);
        else setSwitchingGame(true);
        try {
            const json = await fetchProtoRoundWithFallback(gameKey);
            setData(json);
            if (json.game_key) {
                setSelectedGameKey(json.game_key);
            }
        } finally {
            setLoading(false);
            setSwitchingGame(false);
        }
    };

    useEffect(() => {
        if (typeof window !== "undefined") {
            // 이전 데모 테스트로 남아있던 영구 무료 잠금해제 플래그 정리 (유료 상품 보호)
            localStorage.removeItem("scorenix_round_pass_unlocked");
            const params = new URLSearchParams(window.location.search);
            if (params.get("utm_source") === "b2b_qr") {
                setUnlockReasonBanner("🏪 판매점 벽보 QR로 접속하셨습니다! 아래에서 핵심 경기 1경기 무료 체험 및 마감 직전 AI 2·3경기 핵심 조합을 확인하세요.");
            }

            // PSEO 상설 허브 → 본체 앱 컨텍스트 유지 딥링크 수신기
            const fromParam = params.get("from");
            const hubParam = params.get("hub") || "";
            const leagueParam = params.get("league") || "";
            const teamParam = params.get("team") || "";
            const intentParam = params.get("intent") || "";
            if (fromParam === "pseo" || intentParam === "unlock" || hubParam || leagueParam || teamParam) {
                const HUB_LABELS: Record<string, string> = {
                    "directory": "전체 AI 분석 허브",
                    "proto-latest": "프로토 승부식 최신 회차",
                    "toto-wdl-latest": "축구토토 승무패 14경기",
                    "underdog-value-picks": "+EV 기대가치 · 함정 경보",
                    "over-under-trends": "포아송 xG · 언더오버 트렌드",
                    "ai-accuracy-report": "AI 실측 적중 성적표",
                };
                const LEAGUE_LABELS: Record<string, string> = {
                    "epl-ai-analysis": "EPL 프리미어리그",
                    "la-liga-ai-analysis": "스페인 라리가",
                    "bundesliga-ai-analysis": "독일 분데스리가",
                    "serie-a-ai-analysis": "이탈리아 세리에A",
                    "ligue-1-ai-analysis": "프랑스 리그앙",
                    "ucl-ai-analysis": "UEFA 챔피언스리그",
                    "nba-ai-analysis": "NBA 프로농구",
                    "mlb-ai-analysis": "MLB 메이저리그",
                    "kbl-kbo-ai-analysis": "KBL · KBO",
                };

                if (teamParam) {
                    setSearchQuery(teamParam);
                }
                if (hubParam === "toto-wdl-latest") {
                    setGameCatFilter("WDL");
                } else if (hubParam === "proto-latest") {
                    setGameCatFilter("PROTO");
                } else if (hubParam === "underdog-value-picks") {
                    setFilterTab("VALUE");
                } else if (leagueParam === "nba-ai-analysis") {
                    setGameCatFilter("SPECIAL_N");
                } else if (leagueParam === "kbl-kbo-ai-analysis") {
                    setGameCatFilter("SPECIAL_KBL");
                }

                const labelParts = [
                    teamParam ? `${teamParam}` : "",
                    leagueParam ? (LEAGUE_LABELS[leagueParam] || leagueParam) : "",
                    hubParam ? (HUB_LABELS[hubParam] || hubParam) : "",
                ].filter(Boolean);
                const contextLabel = labelParts.length > 0 ? `${labelParts.join(" · ")} AI 분석` : "최신 회차 AI 상세 분석";
                setPseoContext({
                    label: contextLabel,
                    hub: hubParam || undefined,
                    league: leagueParam || undefined,
                    team: teamParam || undefined,
                    intent: intentParam || undefined,
                });
            }

            const syncStore = () => {
                const stMode = localStorage.getItem("scorenix_store_mode") === "true";
                const stName = localStorage.getItem("scorenix_b2b_store_name") || "공식 제휴 판매점";
                const stKiosk = localStorage.getItem("scorenix_store_kiosk") === "true";
                setIsStoreMode(stMode);
                setStoreName(stName);
                setKioskMode(stMode && stKiosk);
            };
            syncStore();
            window.addEventListener("scorenix-store-mode-change", syncStore);
            return () => window.removeEventListener("scorenix-store-mode-change", syncStore);
        }
    }, []);

    useEffect(() => {
        loadGameReport("current", true);
        const apiBase = process.env.NEXT_PUBLIC_API_URL || "https://scorenix-backend-n5dv44kdaa-du.a.run.app";
        fetch(`${apiBase}/api/ai/recent-results?days_back=3&limit=6`)
            .then((res) => (res.ok ? res.json() : null))
            .then((json) => {
                if (json?.summary?.total_graded > 0) {
                    setVerifiedStats(json.summary);
                }
            })
            .catch(() => {});
    }, []);

    const catalogGames: BetmanGameCatalogItem[] = useMemo(() => {
        if (data?.available_games && data.available_games.length > 0) {
            return data.available_games;
        }
        return DEFAULT_BETMAN_CATALOG;
    }, [data]);

    // 매장 PC 전광판 자동 순환 타이머 (20초 간격)
    useEffect(() => {
        if (!isStoreMode || !autoRotateGames || catalogGames.length <= 1) return;
        const timer = setInterval(() => {
            const idx = catalogGames.findIndex((g) => g.game_key === selectedGameKey);
            const nextIdx = (idx + 1) % catalogGames.length;
            loadGameReport(catalogGames[nextIdx].game_key);
        }, 20000);
        return () => clearInterval(timer);
    }, [isStoreMode, autoRotateGames, catalogGames, selectedGameKey]);

    const filteredCatalogGames = useMemo(() => {
        if (gameCatFilter === "ALL") return catalogGames;
        if (gameCatFilter === "WDL") return catalogGames.filter((g) => g.gm_id === "G011");
        if (gameCatFilter === "W5L") return catalogGames.filter((g) => g.gm_id === "G027");
        if (gameCatFilter === "SPECIAL_N") return catalogGames.filter((g) => g.gm_id === "G055" || g.gm_id === "G056");
        if (gameCatFilter === "SPECIAL_KBL") return catalogGames.filter((g) => g.gm_id === "G025" || g.gm_id === "G005" || g.gm_id === "G015");
        if (gameCatFilter === "PROTO") return catalogGames.filter((g) => g.gm_id === "G101" || g.gm_id === "G102");
        return catalogGames;
    }, [catalogGames, gameCatFilter]);

    const currentGameType = data?.game_type || "SOCCER_WDL";
    const is14PoolGame = currentGameType === "SOCCER_WDL" || currentGameType === "BASKETBALL_W5L";
    const isW5LGame = currentGameType === "BASKETBALL_W5L";
    const isSpecialGame = currentGameType.includes("SPECIAL") || currentGameType === "BASKETBALL_MATCH";

    // ─── 14경기 패키지 게임(축구 승무패 / 농구 승5패) 전용 통합 밸런스 시뮬레이션 엔진 ───
    const pool14Strategies: MatchMarkingStrategy[] = useMemo(() => {
        if (!data?.matches || !is14PoolGame) return [];
        const midCode: "무" | "5" = isW5LGame ? "5" : "무";

        const dualCountTarget =
            simModel === "MODEL_CONSERVATIVE"
                ? 3
                : simModel === "MODEL_STANDARD"
                ? 4
                : simModel === "MODEL_EXTENDED"
                ? 5
                : 4;
        const tripleCountTarget = simModel === "MODEL_DEFENSIVE" ? 1 : 0;

        const evaluated = data.matches.map((m) => {
            const pHome = isW5LGame && m.w5l_analysis ? m.w5l_analysis.win_prob : m.ai_home_prob;
            const pMid = isW5LGame && m.w5l_analysis ? m.w5l_analysis.close5_prob : m.ai_draw_prob;
            const pAway = isW5LGame && m.w5l_analysis ? m.w5l_analysis.lose_prob : m.ai_away_prob;

            const rawCandidates: { code: "승" | "무" | "5" | "패"; prob: number }[] = [
                { code: "승", prob: pHome },
                { code: midCode, prob: pMid },
                { code: "패", prob: pAway },
            ];
            const candidates = rawCandidates.sort((a, b) => b.prob - a.prob);

            const primary = candidates[0];
            const secondary = candidates[1];
            const tertiary = candidates[2];

            const voteHome = m.vote_home_pct || 0;
            const voteAway = m.vote_away_pct || 0;
            const maxVote = Math.max(voteHome, voteAway);
            const correspAi = voteHome >= voteAway ? pHome : pAway;
            const voteOverheat = maxVote - correspAi;

            const gap12 = primary.prob - secondary.prob;
            const bankerScore = primary.prob * 1.2 + gap12 - (m.is_trap_candidate ? 18 : 0) - Math.max(0, voteOverheat * 0.4);

            return {
                match: m,
                primary,
                secondary,
                tertiary,
                gap12,
                voteOverheat,
                bankerScore,
            };
        });

        const sortedByRisk = [...evaluated].sort((a, b) => a.bankerScore - b.bankerScore);
        const tripleSet = new Set<number>();
        const dualSet = new Set<number>();

        for (let i = 0; i < sortedByRisk.length; i++) {
            const gno = sortedByRisk[i].match.game_no;
            if (tripleSet.size < tripleCountTarget) {
                tripleSet.add(gno);
            } else if (dualSet.size < dualCountTarget) {
                dualSet.add(gno);
            }
        }

        return evaluated.map((item) => {
            const { match: m, primary, secondary, tertiary, voteOverheat } = item;
            const isTriple = tripleSet.has(m.game_no);
            const isDual = dualSet.has(m.game_no);

            let role: "BANKER" | "DUAL" | "TRIPLE_TRAP" = "BANKER";
            let roleBadge = "📌 단독 우위 (1순위)";
            let activeMarks: ("승" | "무" | "5" | "패")[] = [primary.code];
            let strategyReason = "";

            if (isTriple) {
                role = "TRIPLE_TRAP";
                roleBadge = "⚠️ 혼전 경보 (3방향 검토)";
                activeMarks = ["승", midCode, "패"];
                strategyReason = `대중 선호도 대비 AI 이변·${midCode} 지수가 가장 높은 최대 혼전 경기입니다. 3방향 전수 검토로 변수에 대비합니다.`;
            } else if (isDual) {
                role = "DUAL";
                roleBadge = "🛡️ 경합 주의 (1·2순위 병행)";
                activeMarks = [primary.code, secondary.code];
                strategyReason = `1순위 [${primary.code}](${primary.prob}%)와 2순위 [${secondary.code}](${secondary.prob}%) 격차가 좁아 [${primary.code}+${secondary.code}] 병행 검토가 필요한 구간입니다.`;
            } else {
                role = "BANKER";
                roleBadge = "📌 단독 우위 (1순위)";
                activeMarks = [primary.code];
                strategyReason = `AI 1순위 [${primary.code}](${primary.prob}%) 우위가 뚜렷하여 단독 우위(안정권)로 분류된 경기입니다.`;
            }

            const voteGapComment =
                voteOverheat >= 10
                    ? `⚠️ 대중 선호 과열 (+${voteOverheat.toFixed(0)}%p 괴리)`
                    : voteOverheat <= -10
                    ? `💡 데이터 저평가 구간 (AI 우위 +${Math.abs(voteOverheat).toFixed(0)}%p)`
                    : `선호도·AI 확률 일치 안정권`;

            return {
                match: m,
                role,
                roleBadge,
                primaryMark: primary.code,
                secondaryMark: isDual || isTriple ? secondary.code : null,
                tertiaryMark: isTriple ? tertiary.code : null,
                activeMarks,
                voteGapComment,
                strategyReason,
            };
        });
    }, [data, is14PoolGame, isW5LGame, simModel]);

    const poolSummary = useMemo(() => {
        if (!is14PoolGame || pool14Strategies.length === 0) {
            return { bankers: 0, duals: 0, triples: 0 };
        }
        const bankers = pool14Strategies.filter((s) => s.role === "BANKER").length;
        const duals = pool14Strategies.filter((s) => s.role === "DUAL").length;
        const triples = pool14Strategies.filter((s) => s.role === "TRIPLE_TRAP").length;
        return { bankers, duals, triples };
    }, [is14PoolGame, pool14Strategies]);

    const filteredMatches = useMemo(() => {
        if (!data?.matches) return [];
        return data.matches.filter((m) => {
            if (filterTab === "KILLER" && !m.is_killer_pick) return false;
            if (filterTab === "VALUE" && !data.section_b_value_top5.some((v) => v.game_no === m.game_no)) return false;
            if (filterTab === "TRAP" && !m.is_trap_candidate) return false;
            if (searchQuery.trim()) {
                const q = searchQuery.trim().toLowerCase();
                const text = `${m.game_no_label} ${m.betman_home} ${m.betman_away} ${m.home_ko} ${m.away_ko} ${m.league}`.toLowerCase();
                if (!text.includes(q)) return false;
            }
            return true;
        });
    }, [data, filterTab, searchQuery]);

    const topValueGameNos = useMemo(() => {
        return new Set((data?.section_b_value_top5 || []).map((m) => m.game_no));
    }, [data]);

    const lockedTrapGameNos = useMemo(() => {
        return new Set((data?.section_c_traps || []).slice(1).map((m) => m.game_no));
    }, [data]);

    const isMatchLockedForUser = (m: ProtoMatch, poolRole?: "BANKER" | "DUAL" | "TRIPLE_TRAP") => {
        if (isPaidUser) return false;
        if (previewGameNo !== null && previewGameNo === m.game_no) return false;
        if (poolRole) {
            return poolRole !== "BANKER" || m.is_killer_pick || m.ai_confidence >= 80;
        }
        return (
            m.is_killer_pick ||
            m.ai_confidence >= 80 ||
            topValueGameNos.has(m.game_no) ||
            lockedTrapGameNos.has(m.game_no)
        );
    };

    const handleUnlockReward = (reason: string) => {
        // 커뮤니티/판매점 참여 보상은 '회차 전체 해금'이 아닌 '잠긴 핵심 경기 중 1경기 체험 열람권'으로 제한
        const firstLocked = (data?.matches || []).find((m) => isMatchLockedForUser(m));
        if (firstLocked) {
            setPreviewGameNo(firstLocked.game_no);
            setUnlockReasonBanner(
                `✅ [${reason}] 혜택으로 잠긴 핵심 경기 중 [${firstLocked.game_no_label} ${firstLocked.betman_home} vs ${firstLocked.betman_away}] 1경기가 체험 공개되었습니다! 나머지 전체 핵심 경기와 AI 2·3경기 조합은 3,900원 열람권에서 즉시 확인하세요.`
            );
        } else {
            setUnlockReasonBanner(
                `✅ [${reason}] 참여가 완료되었습니다! 전체 회차 AI 핵심 조합과 전 경기 상세 지표는 3,900원 열람권에서 확인하세요.`
            );
        }
    };

    const toggleStoreKiosk = () => {
        const next = !kioskMode;
        setKioskMode(next);
        try {
            localStorage.setItem("scorenix_store_kiosk", next ? "true" : "false");
        } catch {
            // ignore
        }
    };

    if (loading) {
        return (
            <div className="min-h-[70vh] flex flex-col items-center justify-center px-4 text-center bg-[#f4f6f9]">
                <div className="w-11 h-11 rounded-full border-4 border-[#0046b8] border-t-transparent animate-spin mb-4" />
                <p className="text-slate-900 font-extrabold text-lg">베트맨 공식 대상 경기 및 AI 통합 분석 리포트를 불러오는 중입니다...</p>
                <p className="text-slate-500 text-xs mt-1">승무패 14경기 통합 분석표 · 승5패 · 스페셜N 득점구간 · 프로토 승부식 데이터 동기화</p>
            </div>
        );
    }

    if (!data) return null;

    const qrTargetUrl = `https://scorenix.com/ko?utm_source=b2b_qr&round=${data.round_id || "current"}`;
    const qrImgUrl = `https://api.qrserver.com/v1/create-qr-code/?size=140x140&margin=2&data=${encodeURIComponent(qrTargetUrl)}`;

    return (
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6 text-slate-900">
            {/* ═══════════════════════════════════════════════════════════════════════════
                🏪 판매점(점주) 전용 컨트롤 바 & 매장 PC 모니터 전광판 헤더
               ═══════════════════════════════════════════════════════════════════════════ */}
            {isStoreMode ? (
                <div className="rounded-2xl bg-[#003996] text-white p-5 sm:p-6 shadow-lg border-2 border-amber-400 space-y-4">
                    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                        <div className="space-y-1.5">
                            <div className="flex flex-wrap items-center gap-2">
                                <span className="px-2.5 py-1 rounded bg-amber-400 text-slate-950 text-xs font-black">
                                    🏪 판매점(점주) 전용 모드 작동 중
                                </span>
                                <span className="px-2.5 py-1 rounded bg-white/15 text-white text-xs font-bold">
                                    전 경기 잠금 100% 해제됨
                                </span>
                                {kioskMode && (
                                    <span className="px-2.5 py-1 rounded bg-emerald-400 text-slate-950 text-xs font-black">
                                        🖥️ 매장 PC 모니터 전광판 뷰 활성화
                                    </span>
                                )}
                            </div>
                            <h2 className="text-xl sm:text-2xl font-black tracking-tight">
                                [{storeName}] 방문 고객 전용 — 베트맨 전 게임 AI 통합 분석 전광판
                            </h2>
                            <p className="text-xs sm:text-sm text-blue-100">
                                매장 PC 모니터에 이 화면을 띄워두시거나, 우측 <strong>[🖨️ A4 벽보 원클릭 인쇄]</strong> 버튼으로 출력하여 매장 게시판에 부착해 두세요.
                            </p>
                        </div>

                        {/* 우측 매장 방문객 스마트폰 연동 QR + 컨트롤 버튼 */}
                        <div className="flex flex-wrap items-center gap-3 shrink-0">
                            <div className="flex items-center gap-2.5 bg-white text-slate-900 rounded-xl p-2.5 shadow-sm">
                                <img
                                    src={qrImgUrl}
                                    alt="매장 방문객 무료 열람 QR"
                                    className="w-14 h-14 rounded border border-slate-200"
                                />
                                <div className="text-xs pr-1">
                                    <div className="font-black text-[#003996]">📱 매장 손님 전용 QR</div>
                                    <div className="text-[11px] text-slate-600 leading-tight mt-0.5">
                                        AI 3경기 핵심 조합 &amp;
                                        <br />
                                        마감 직전 급변동 확인!
                                    </div>
                                </div>
                            </div>

                            <div className="flex flex-col gap-1.5">
                                <button
                                    type="button"
                                    onClick={toggleStoreKiosk}
                                    className={`px-4 py-2 rounded-lg text-xs font-black transition cursor-pointer ${
                                        kioskMode
                                            ? "bg-emerald-400 text-slate-950"
                                            : "bg-white text-[#003996] hover:bg-blue-50"
                                    }`}
                                >
                                    {kioskMode ? "🖥️ PC 전광판 모드 켜짐" : "🖥️ PC 전광판 모드 켜기"}
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setAutoRotateGames(!autoRotateGames)}
                                    className={`px-4 py-2 rounded-lg text-xs font-black transition cursor-pointer ${
                                        autoRotateGames
                                            ? "bg-amber-400 text-slate-950"
                                            : "bg-white/15 text-white hover:bg-white/25"
                                    }`}
                                >
                                    {autoRotateGames ? "🔄 20초 게임 자동순환 중" : "🔄 전 게임 자동순환 켜기"}
                                </button>
                                <Link
                                    href={`/ko/store/print-report/${data.game_key || data.round_id}`}
                                    className="px-4 py-2 rounded-lg bg-amber-400 hover:bg-amber-300 !text-slate-950 text-xs font-black text-center transition"
                                >
                                    🖨️ 현재 게임 A4 벽보 인쇄
                                </Link>
                            </div>
                        </div>
                    </div>
                </div>
            ) : null}

            {pseoContext && !isPaidUser && (
                <div className="rounded-2xl bg-gradient-to-r from-[#0f172a] via-[#003996] to-[#0f172a] text-white p-4 sm:p-5 border-2 border-amber-400 shadow-md flex flex-col md:flex-row md:items-center justify-between gap-3">
                    <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                            <span className="px-2.5 py-0.5 rounded-full bg-amber-400 text-slate-950 text-[11px] font-black">
                                🎯 컨텍스트 딥링크 연결됨
                            </span>
                            <span className="px-2.5 py-0.5 rounded-full bg-white/15 text-blue-100 text-[11px] font-bold">
                                {pseoContext.label}
                            </span>
                        </div>
                        <h3 className="text-sm sm:text-base font-black text-white">
                            [{pseoContext.label}] 관련 최신 회차 잠금 픽 · 2·3경기 핵심 조합을 바로 열람하세요
                        </h3>
                        <p className="text-xs text-blue-100">
                            {pseoContext.team
                                ? `검색 필터에 '${pseoContext.team}'이(가) 자동 적용되었습니다. `
                                : ""}
                            3,900원 1회차 열람권 결제 시 이번 회차 전 경기 블러 픽, +EV Top 3, 함정 정배 경보가 즉시 열립니다.
                        </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <Link
                            href={`/ko/payment/request?plan=round_pass&billing=once&from=pseo&context=${encodeURIComponent(pseoContext.label)}`}
                            className="px-4 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 !text-slate-950 text-xs font-black text-center shadow-sm transition whitespace-nowrap"
                        >
                            🔓 3,900원 즉시 잠금 해제 →
                        </Link>
                        <button
                            type="button"
                            onClick={() => setPseoContext(null)}
                            className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold text-blue-100 cursor-pointer"
                        >
                            닫기
                        </button>
                    </div>
                </div>
            )}

            {unlockReasonBanner && (
                <div className="rounded-xl bg-emerald-50 border border-emerald-300 px-4 py-3 text-xs sm:text-sm font-extrabold text-emerald-900 flex items-center justify-between">
                    <span>{unlockReasonBanner}</span>
                    <button
                        type="button"
                        onClick={() => setUnlockReasonBanner(null)}
                        className="text-xs text-emerald-700 hover:underline cursor-pointer"
                    >
                        닫기
                    </button>
                </div>
            )}

            {/* 1회차 열람권(3,900원) 구매 고객 전용: 3,900원 100% 페이백 차감 → 차액 26,000원 월 무제한 패스 업그레이드 배너 */}
            {user?.subscription_plan === "round_pass" && (
                <div className="rounded-2xl bg-gradient-to-r from-slate-900 via-[#003996] to-slate-900 text-white p-4 sm:p-5 border-2 border-amber-400 shadow-md flex flex-col md:flex-row md:items-center justify-between gap-3">
                    <div className="space-y-1">
                        <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-400 text-slate-950 text-[11px] font-black">
                            🎁 1회차 열람권 회원 전용 · 3,900원 100% 전액 차감 특전
                        </div>
                        <h3 className="text-sm sm:text-base font-black text-white">
                            이미 결제하신 3,900원을 전액 빼드립니다! <span className="text-amber-300">차액 26,000원</span>으로 30일 전 회차 무제한 패스로 업그레이드하세요
                        </h3>
                        <p className="text-xs text-blue-100">
                            한 달(약 14회차) 매번 3,900원씩 결제하면 54,600원 → 지금 차액만 결제 시 30일간 축구 승무패·농구 승5패·프로토 전 회차 무제한 열람!
                        </p>
                    </div>
                    <div className="flex flex-col sm:flex-row gap-2 shrink-0">
                        <Link
                            href="/ko/payment/request?plan=pro&upgrade=round_credit"
                            className="px-4 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 !text-slate-950 text-xs font-black text-center shadow-sm transition whitespace-nowrap"
                        >
                            ⚡ 차액 26,000원으로 월 무제한 전환 →
                        </Link>
                        <Link
                            href="/ko/payment/request?plan=vip&upgrade=round_credit"
                            className="px-3.5 py-2.5 rounded-xl bg-white/15 hover:bg-white/25 !text-white border border-white/25 text-xs font-extrabold text-center transition whitespace-nowrap"
                        >
                            👑 VIP 퀀트 전환 (차액 35,100원)
                        </Link>
                    </div>
                </div>
            )}

            {/* 1. 베트맨 공식 운영 게임 선택 섹션 (핵심 4개 게임 우선 노출 + 더보기 접기/펼치기) */}
            <section className="rounded-xl bg-white border border-slate-200 border-t-4 border-t-[#0046b8] p-4 sm:p-5 shadow-xs space-y-3.5">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-slate-100 pb-3">
                    <div className="flex items-center gap-2.5">
                        <span className="px-2.5 py-1 rounded-md bg-[#0046b8] text-white text-xs font-extrabold">
                            회차 선택
                        </span>
                        <div>
                            <h2 className="text-base sm:text-lg font-black text-slate-900 leading-tight">
                                베트맨 발매 회차별 AI 분석 리포트
                            </h2>
                        </div>
                    </div>

                    {/* 게임 카테고리 필터 탭 */}
                    <div className="flex flex-wrap gap-1.5">
                        {[
                            { id: "ALL", label: "주요 회차" },
                            { id: "WDL", label: "⚽ 축구 승무패" },
                            { id: "PROTO", label: "⚡ 프로토 승부식" },
                            { id: "W5L", label: "🏀 농구 승5패" },
                            { id: "SPECIAL_N", label: "🏀 스페셜N" },
                            { id: "SPECIAL_KBL", label: "🏀 스페셜·매치" },
                        ].map((cat) => (
                            <button
                                key={cat.id}
                                onClick={() => {
                                    setGameCatFilter(cat.id);
                                    if (cat.id !== "ALL") setShowAllGames(true);
                                }}
                                className={`px-3 py-1.5 rounded-lg text-xs font-extrabold transition-all border cursor-pointer ${
                                    gameCatFilter === cat.id
                                        ? "bg-[#0046b8] text-white border-[#0046b8] shadow-xs"
                                        : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100"
                                }`}
                            >
                                {cat.label}
                            </button>
                        ))}
                    </div>
                </div>

                {/* 베트맨 게임 카드 그리드 (기본 4개 핵심 종목만 노출하여 가독성 극대화) */}
                {(() => {
                    const activeKey = data.game_key || selectedGameKey;
                    let visibleGames = filteredCatalogGames;
                    if (gameCatFilter === "ALL" && !showAllGames && filteredCatalogGames.length > 4) {
                        const priorityGmIds = ["G011", "G101", "G027", "G055"];
                        const picked: BetmanGameCatalogItem[] = [];
                        for (const pid of priorityGmIds) {
                            const found = filteredCatalogGames.find((g) => g.gm_id === pid);
                            if (found && !picked.some((p) => p.game_key === found.game_key)) {
                                picked.push(found);
                            }
                        }
                        for (const g of filteredCatalogGames) {
                            if (picked.length >= 4) break;
                            if (!picked.some((p) => p.game_key === g.game_key)) {
                                picked.push(g);
                            }
                        }
                        const currentSelectedObj = filteredCatalogGames.find((g) => g.game_key === activeKey);
                        if (currentSelectedObj && !picked.some((p) => p.game_key === currentSelectedObj.game_key)) {
                            picked[picked.length - 1] = currentSelectedObj;
                        }
                        visibleGames = picked;
                    }

                    return (
                        <>
                            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-2.5">
                                {visibleGames.map((g) => {
                                    const isSelected = g.game_key === activeKey;
                                    return (
                                        <button
                                            key={g.game_key}
                                            onClick={() => loadGameReport(g.game_key)}
                                            className={`text-left rounded-xl p-2.5 sm:p-3.5 transition-all border relative cursor-pointer ${
                                                isSelected
                                                    ? "bg-blue-50/80 border-2 border-[#0046b8] shadow-xs"
                                                    : "bg-white hover:bg-slate-50 border-slate-200 hover:border-slate-300"
                                            }`}
                                        >
                                            <div className="flex items-center justify-between gap-1 mb-1">
                                                <span
                                                    className={`inline-flex items-center gap-0.5 px-1.5 sm:px-2 py-0.5 rounded text-[10px] sm:text-[11px] font-extrabold truncate ${
                                                        isSelected
                                                            ? "bg-[#0046b8] text-white"
                                                            : "bg-slate-100 text-slate-700"
                                                    }`}
                                                >
                                                    {g.icon} {g.category}
                                                </span>
                                                <span
                                                    className={`shrink-0 px-1.5 py-0.5 rounded text-[9px] sm:text-[10px] font-extrabold ${
                                                        g.status_label === "발매중"
                                                            ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                                                            : "bg-slate-100 text-slate-600"
                                                    }`}
                                                >
                                                    {g.status_label}
                                                </span>
                                            </div>
                                            <div className="font-black text-slate-900 text-xs sm:text-base tracking-tight truncate">
                                                {g.full_title}
                                            </div>
                                            <div className="text-[10px] sm:text-[11px] text-slate-500 mt-1 flex items-center justify-between">
                                                <span className="font-bold text-slate-700 shrink-0">{g.match_count}경기</span>
                                                <span className="text-slate-500 truncate ml-1">{g.sale_end_display}</span>
                                            </div>
                                        </button>
                                    );
                                })}
                            </div>

                            {gameCatFilter === "ALL" && filteredCatalogGames.length > 4 && (
                                <div className="pt-1 text-center">
                                    <button
                                        type="button"
                                        onClick={() => setShowAllGames(!showAllGames)}
                                        className="px-4 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-extrabold transition cursor-pointer"
                                    >
                                        {showAllGames
                                            ? "▲ 주요 4개 회차만 간략히 보기"
                                            : `▼ 기타 발매 회차 더보기 (+${filteredCatalogGames.length - 4}개 게임)`}
                                    </button>
                                </div>
                            )}
                        </>
                    );
                })()}
            </section>

            {/* 2. 선택된 게임 핵심 타이틀 & 빠른 액션 바 */}
            <section className="rounded-xl bg-white border border-slate-200 p-4 sm:p-5 shadow-xs relative overflow-hidden">
                {switchingGame && (
                    <div className="absolute inset-0 bg-white/85 backdrop-blur-xs z-20 flex items-center justify-center">
                        <div className="flex items-center gap-3 px-5 py-3 rounded-xl bg-white border border-slate-300 text-slate-900 font-bold text-sm shadow-lg">
                            <div className="w-5 h-5 rounded-full border-2 border-[#0046b8] border-t-transparent animate-spin" />
                            <span>선택하신 회차의 통합 AI 데이터 리포트를 불러오는 중...</span>
                        </div>
                    </div>
                )}

                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                    <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                            <span className="px-2.5 py-0.5 rounded bg-blue-50 border border-blue-200 text-[#0046b8] text-xs font-extrabold">
                                {data.gm_id || "G011"} · 제 {data.display_round_no}회차
                            </span>
                            {data.sale_end_display && (
                                <span className="px-2.5 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800 text-xs font-bold">
                                    ⏰ {data.sale_end_display}
                                </span>
                            )}
                        </div>
                        <h1 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">
                            {data.round_title}{" "}
                            <span className="text-[#0046b8]">
                                {is14PoolGame
                                    ? "14경기 AI 전력 분석표"
                                    : isSpecialGame
                                    ? "6구간 득점 분포 리포트"
                                    : "AI 핵심 우위 & 전력 분석표"}
                            </span>
                        </h1>
                    </div>

                    {/* 우측 간편 버튼 */}
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {!isPaidUser ? (
                            <>
                                <Link
                                    href={`/ko/payment/request?plan=round_pass&billing=once&round=${data.round_id}`}
                                    className="px-4 py-2.5 rounded-lg bg-[#0046b8] hover:bg-[#00358e] !text-white text-xs font-extrabold transition shadow-xs"
                                >
                                    🔓 이번 회차 전체 + AI 조합 열기 (3,900원)
                                </Link>
                                <Link
                                    href="/ko/pricing"
                                    className="px-3.5 py-2.5 rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-800 text-xs font-extrabold transition"
                                >
                                    💎 월 무제한 패스 안내
                                </Link>
                                <Link
                                    href="/ko/login?mode=store"
                                    className="px-3.5 py-2.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 text-emerald-900 text-xs font-extrabold transition"
                                >
                                    🏪 판매점 무료 인쇄
                                </Link>
                            </>
                        ) : (
                            <>
                                <span className="px-3 py-2 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 font-extrabold text-xs">
                                    ✅ 전 경기 잠금 해제됨
                                </span>
                                <Link
                                    href={`/ko/store/print-report/${data.game_key || data.round_id}`}
                                    className="px-4 py-2 rounded-lg bg-[#0046b8] hover:bg-[#00358e] !text-white text-xs font-extrabold transition"
                                >
                                    🖨️ A4 한장 인쇄뷰
                                </Link>
                            </>
                        )}
                    </div>
                </div>
            </section>

            {/* ═══════════════════════════════════════════════════════════════════════════
                💎 실전 AI 핵심 전략 리포트 (3,900원 유료 핵심 3종 + 실시간 검증 성적표 CTA)
                1) AI 추천 2경기 안정형 & 3경기 고효율 핵심 조합
                2) 시장 배당 대비 AI 기대가치(+EV) Top 3 핵심 매치
                3) 대중 쏠림 함정 정배 경보 (1경기 무료 공개 미끼 + 나머지 잠금)
               ═══════════════════════════════════════════════════════════════════════════ */}
            {!isSpecialGame && data.section_a_combos && (
                <section className="rounded-2xl bg-white border-2 border-[#0046b8] p-4 sm:p-6 shadow-sm space-y-5">
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-2 border-b border-slate-200 pb-3.5">
                        <div>
                            <div className="flex flex-wrap items-center gap-2">
                                <span className="px-2.5 py-0.5 rounded bg-[#0046b8] text-white text-[11px] font-black">
                                    💎 3-Pillar 실전 핵심 전략 리포트
                                </span>
                                <span className="text-xs font-bold text-slate-500">
                                    단순 승률표가 아닌 「2·3경기 핵심 조합 + 기대가치(+EV) Top 3 + 함정 경기 경보」
                                </span>
                            </div>
                            <h2 className="text-lg sm:text-xl font-black text-slate-900 mt-1">
                                [{data.round_title}] 이번 회차 AI 핵심 조합 &amp; 기대가치·함정 진단
                            </h2>
                        </div>
                        <span
                            className={`self-start md:self-center px-3 py-1 rounded-full text-xs font-black border ${
                                isPaidUser
                                    ? "bg-emerald-50 text-emerald-800 border-emerald-300"
                                    : "bg-amber-50 text-amber-900 border-amber-300"
                            }`}
                        >
                            {isPaidUser ? "✅ 유료 핵심 리포트 전체 열람 중" : "🔒 유료 핵심 전략 (함정 경보 1경기 무료)"}
                        </span>
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                        {/* 카드 1: AI 추천 2·3경기 핵심 조합 (안정형 / 고효율형) */}
                        <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 flex flex-col justify-between space-y-3">
                            <div className="space-y-2.5">
                                <div className="flex items-center justify-between">
                                    <span className="px-2 py-0.5 rounded bg-[#0046b8] text-white text-[11px] font-black">
                                        ① AI 핵심 조합 구성
                                    </span>
                                    <span className="text-[11px] font-extrabold text-[#0046b8]">안정 2경기 · 고효율 3경기</span>
                                </div>
                                <h3 className="text-sm font-black text-slate-900">
                                    🎯 AI 추천 2경기 안정형 &amp; 3경기 고효율 핵심 조합
                                </h3>

                                {isPaidUser ? (
                                    <div className="space-y-2.5">
                                        {[data.section_a_combos.main_2folder, data.section_a_combos.value_3folder]
                                            .filter(Boolean)
                                            .map((combo, cIdx) => (
                                                <div
                                                    key={cIdx}
                                                    className="rounded-lg bg-white border border-blue-200 p-2.5 space-y-1.5"
                                                >
                                                    <div className="flex items-center justify-between text-[11px] font-black">
                                                        <span className="text-[#0046b8]">{combo.title}</span>
                                                        <span className="text-emerald-700">종합확률 {combo.hit_probability_pct}%</span>
                                                    </div>
                                                    {(combo.picks || []).map((p) => (
                                                        <div
                                                            key={p.game_no}
                                                            className="flex items-center justify-between text-xs bg-slate-50 rounded px-2 py-1"
                                                        >
                                                            <span className="font-bold text-slate-800 truncate">
                                                                [{p.game_no_label}] {p.betman_home} vs {p.betman_away}
                                                            </span>
                                                            <span className="font-black text-[#0046b8] shrink-0 ml-1">
                                                                {p.ai_pick_label} ({p.ai_pick_prob}%)
                                                            </span>
                                                        </div>
                                                    ))}
                                                </div>
                                            ))}
                                    </div>
                                ) : (
                                    <div className="space-y-2">
                                        <div className="rounded-lg bg-white border border-blue-200 p-3 space-y-1.5">
                                            <div className="flex items-center justify-between text-xs font-black">
                                                <span className="text-[#0046b8]">📌 안정형 2경기 핵심 구성</span>
                                                <span className="text-emerald-700">
                                                    기대확률 {data.section_a_combos.main_2folder?.hit_probability_pct || 62}%
                                                </span>
                                            </div>
                                            <div className="select-none blur-[4px] opacity-60 text-xs font-bold text-slate-700 space-y-1">
                                                <div>[000번] 핵심 주력 매치 A → 1순위 단독 우위</div>
                                                <div>[000번] 핵심 주력 매치 B → 1순위 단독 우위</div>
                                            </div>
                                        </div>
                                        <div className="rounded-lg bg-white border border-indigo-200 p-3 space-y-1.5">
                                            <div className="flex items-center justify-between text-xs font-black">
                                                <span className="text-indigo-700">⚡ 고효율 3경기 가치 구성</span>
                                                <span className="text-indigo-700">
                                                    기대확률 {data.section_a_combos.value_3folder?.hit_probability_pct || 44}%
                                                </span>
                                            </div>
                                            <div className="select-none blur-[4px] opacity-60 text-xs font-bold text-slate-700 space-y-1">
                                                <div>[000번] +EV 가치 매치 A · B · C 3경기 구성</div>
                                            </div>
                                        </div>
                                    </div>
                                )}
                            </div>
                            {!isPaidUser && (
                                <Link
                                    href={`/ko/payment/request?plan=round_pass&billing=once&round=${data.round_id}`}
                                    className="block w-full py-2 rounded-lg bg-[#0046b8] hover:bg-[#00358e] !text-white text-xs font-black text-center transition"
                                >
                                    🔒 2·3경기 핵심 조합 확인하기 →
                                </Link>
                            )}
                        </div>

                        {/* 카드 2: 시장 배당 대비 AI 기대가치(+EV) Top 3 */}
                        <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 flex flex-col justify-between space-y-3">
                            <div className="space-y-2.5">
                                <div className="flex items-center justify-between">
                                    <span className="px-2 py-0.5 rounded bg-emerald-700 text-white text-[11px] font-black">
                                        ② 기대가치(+EV) Top 3
                                    </span>
                                    <span className="text-[11px] font-extrabold text-emerald-700">시장 대비 저평가 구간</span>
                                </div>
                                <h3 className="text-sm font-black text-slate-900">
                                    📈 시장 배당 대비 AI 데이터 우위 Top 3
                                </h3>

                                <div className="space-y-2">
                                    {(data.section_b_value_top5 || []).slice(0, 3).map((vm, vIdx) => (
                                        <div
                                            key={vm.game_no}
                                            className="rounded-lg bg-white border border-emerald-200 p-2.5 space-y-1"
                                        >
                                            <div className="flex items-center justify-between text-[11px] font-extrabold">
                                                <span className="text-slate-700">
                                                    TOP {vIdx + 1} · {vm.league}
                                                </span>
                                                <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                                                    신뢰도 {vm.ai_confidence}%
                                                </span>
                                            </div>
                                            {isPaidUser ? (
                                                <>
                                                    <div className="text-xs font-black text-slate-900">
                                                        [{vm.game_no_label}] {vm.betman_home} vs {vm.betman_away} →{" "}
                                                        <span className="text-[#0046b8]">{vm.ai_pick_label}</span> ({vm.ai_pick_prob}%)
                                                    </div>
                                                    <p className="text-[11px] text-slate-600 line-clamp-2">{vm.value_reason}</p>
                                                </>
                                            ) : (
                                                <div className="flex items-center justify-between pt-0.5">
                                                    <span className="select-none blur-[4px] opacity-60 text-xs font-black text-slate-800">
                                                        [000번] 핵심 밸류 팀A vs 팀B
                                                    </span>
                                                    <span className="text-[11px] font-black text-amber-800 bg-amber-50 px-2 py-0.5 rounded border border-amber-200">
                                                        🔒 픽·확률 잠금
                                                    </span>
                                                </div>
                                            )}
                                        </div>
                                    ))}
                                </div>
                            </div>
                            {!isPaidUser && (
                                <Link
                                    href={`/ko/payment/request?plan=round_pass&billing=once&round=${data.round_id}`}
                                    className="block w-full py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 !text-white text-xs font-black text-center transition"
                                >
                                    🔒 +EV 기대가치 Top 3 열기 →
                                </Link>
                            )}
                        </div>

                        {/* 카드 3: 대중 쏠림 함정 정배 경보 (1경기 무료 공개 미끼 + 나머지 잠금) */}
                        <div className="rounded-xl bg-rose-50/50 border border-rose-200 p-4 flex flex-col justify-between space-y-3">
                            <div className="space-y-2.5">
                                <div className="flex items-center justify-between">
                                    <span className="px-2 py-0.5 rounded bg-rose-600 text-white text-[11px] font-black">
                                        ③ 함정 정배 경보
                                    </span>
                                    <span className="text-[11px] font-extrabold text-rose-700">1경기 무료 체험 공개</span>
                                </div>
                                <h3 className="text-sm font-black text-slate-900">
                                    ⚠️ 대중은 몰리지만 부러질 위험이 큰 함정 경기
                                </h3>

                                <div className="space-y-2">
                                    {(data.section_c_traps || []).slice(0, 3).map((tm, tIdx) => {
                                        const isFreeTeaser = tIdx === 0;
                                        const showTrap = isPaidUser || isFreeTeaser;
                                        return (
                                            <div
                                                key={tm.game_no}
                                                className="rounded-lg bg-white border border-rose-200 p-2.5 space-y-1"
                                            >
                                                <div className="flex items-center justify-between gap-1 text-[11px] font-extrabold">
                                                    <span className="px-1.5 py-0.5 rounded bg-rose-600 text-white">
                                                        {isFreeTeaser ? "🎁 무료 공개" : `🔒 함정 #${tIdx + 1}`}
                                                    </span>
                                                    <span className="text-rose-700">
                                                        이변·무승부 위험 {tm.upset_or_draw_prob}%
                                                    </span>
                                                </div>
                                                {showTrap ? (
                                                    <>
                                                        <div className="text-xs font-black text-slate-900">
                                                            [{tm.game_no_label}] {tm.home_ko} vs {tm.away_ko}
                                                        </div>
                                                        <p className="text-[11px] text-slate-700 leading-snug line-clamp-2">
                                                            {tm.trap_reason}
                                                        </p>
                                                    </>
                                                ) : (
                                                    <div className="flex items-center justify-between pt-0.5">
                                                        <span className="select-none blur-[4px] opacity-60 text-xs font-black text-slate-800">
                                                            [{tm.league}] 대중 쏠림 위험 경기
                                                        </span>
                                                        <span className="text-[11px] font-black text-rose-800 bg-rose-50 px-2 py-0.5 rounded border border-rose-200">
                                                            🔒 열람권 공개
                                                        </span>
                                                    </div>
                                                )}
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                            {!isPaidUser && (
                                <Link
                                    href={`/ko/payment/request?plan=round_pass&billing=once&round=${data.round_id}`}
                                    className="block w-full py-2 rounded-lg bg-rose-600 hover:bg-rose-700 !text-white text-xs font-black text-center transition"
                                >
                                    🔒 나머지 함정 정배 경보 모두 보기 →
                                </Link>
                            )}
                        </div>
                    </div>

                    {/* 결제 버튼 바로 위: 실시간 ESPN 공식 스코어 검증 성적표 스트립 + 통합 CTA */}
                    {!isPaidUser && (
                        <div className="rounded-xl bg-gradient-to-r from-slate-900 via-[#003996] to-slate-900 text-white p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                            <div className="space-y-1.5">
                                <div className="flex flex-wrap items-center gap-2">
                                    <span className="px-2.5 py-0.5 rounded-full bg-emerald-400 text-slate-950 text-[11px] font-black">
                                        🎯 ESPN 공식 종료 스코어 실측 검증
                                    </span>
                                    <Link
                                        href="/ko/archive/history"
                                        className="text-xs font-extrabold text-amber-300 underline hover:text-amber-200"
                                    >
                                        성적표 &amp; 오답노트 원본 확인 →
                                    </Link>
                                </div>
                                <div className="text-sm sm:text-base font-black text-white">
                                    {verifiedStats ? (
                                        <>
                                            최근 72시간 실측 {verifiedStats.total_graded}경기 중{" "}
                                            <span className="text-emerald-300">{verifiedStats.hits}경기 방어 성공</span> · 실전 마킹 종합 적중률{" "}
                                            <span className="text-amber-300">{verifiedStats.accuracy_pct}%</span>
                                        </>
                                    ) : (
                                        <>
                                            실제 종료 경기 스코어 기반 <span className="text-amber-300">주력 단통 + 복수 방어</span> 실측 검증 공개 중
                                        </>
                                    )}
                                </div>
                                <p className="text-xs text-blue-100">
                                    이번 회차 잠긴 핵심 경기 확률·AI 2·3경기 핵심 조합·+EV Top 3·함정 정배 경보를 3,900원으로 지금 즉시 열어보세요. (이용 중 월 패스 전환 시 3,900원 100% 차감)
                                </p>
                            </div>
                            <div className="flex flex-col sm:flex-row gap-2 shrink-0">
                                <Link
                                    href={`/ko/payment/request?plan=round_pass&billing=once&round=${data.round_id}`}
                                    className="px-5 py-3 rounded-xl bg-amber-400 hover:bg-amber-300 !text-slate-950 text-xs sm:text-sm font-black text-center shadow-sm transition whitespace-nowrap"
                                >
                                    🔓 이번 회차 전체 열기 (3,900원) →
                                </Link>
                                <Link
                                    href="/ko/payment/request?plan=pro&billing=monthly"
                                    className="px-4 py-3 rounded-xl bg-white/15 hover:bg-white/25 !text-white border border-white/25 text-xs font-extrabold text-center transition whitespace-nowrap"
                                >
                                    💎 30일 전 회차 무제한 (29,900원)
                                </Link>
                            </div>
                        </div>
                    )}
                </section>
            )}

            {/* ═══════════════════════════════════════════════════════════════════════════
                MODE A: 축구토토 승무패(G011) / 농구토토 승5패(G027) — 14경기 통합 밸런스 리포트
               ═══════════════════════════════════════════════════════════════════════════ */}
            {is14PoolGame && (
                <>
                    {/* A-2. 14경기 전체 통합 시뮬레이션 지표 표 (상단 모델 선택 스위치 통합) */}
                    <section className="rounded-xl bg-white border border-slate-300 overflow-hidden shadow-xs">
                        <div className="p-4 sm:p-5 bg-slate-50 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                            <div className="space-y-1">
                                <div className="flex flex-wrap items-center gap-2">
                                    <span className="px-2.5 py-1 rounded bg-[#0046b8] text-white text-xs font-extrabold">
                                        📌 단독 우위 {poolSummary.bankers}경기
                                    </span>
                                    <span className="px-2.5 py-1 rounded bg-amber-500 text-white text-xs font-extrabold">
                                        🛡️ 경합 주의 {poolSummary.duals}경기
                                    </span>
                                    <span className="px-2.5 py-1 rounded bg-rose-600 text-white text-xs font-extrabold">
                                        ⚠️ 이변 주의보 {data.section_c_traps.length}경기
                                    </span>
                                </div>
                                <p className="text-xs text-slate-600 pt-1">
                                    파란색(<strong className="text-[#0046b8]">● 1순위 주력</strong>)과 주황색(<strong className="text-amber-600">● 2순위 복수검토</strong>)으로 14경기 전체 밸런스를 한눈에 확인하세요.
                                </p>
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                                {(
                                    [
                                        { id: "MODEL_CONSERVATIVE", title: "안정형 (복수3)" },
                                        { id: "MODEL_STANDARD", title: "표준형 (복수4)" },
                                        { id: "MODEL_EXTENDED", title: "정밀형 (복수5)" },
                                        { id: "MODEL_DEFENSIVE", title: "방어형 (복수4+혼전1)" },
                                    ] as const
                                ).map((p) => (
                                    <button
                                        key={p.id}
                                        onClick={() => setSimModel(p.id)}
                                        className={`px-3 py-1.5 rounded-lg text-xs font-extrabold border transition cursor-pointer ${
                                            simModel === p.id
                                                ? "bg-[#0046b8] text-white border-[#0046b8]"
                                                : "bg-white text-slate-700 border-slate-300 hover:bg-slate-100"
                                        }`}
                                    >
                                        {p.title}
                                    </button>
                                ))}
                            </div>
                        </div>

                        {/* 모바일 전용: 가로 스크롤 없는 14경기 고대비 카드 리스트 */}
                        <div className="md:hidden divide-y divide-slate-200">
                            {pool14Strategies.map((item) => {
                                const m = item.match;
                                const midLabel: "무" | "5" = isW5LGame ? "5" : "무";
                                const pHome = isW5LGame && m.w5l_analysis ? m.w5l_analysis.win_prob : m.ai_home_prob;
                                const pMid = isW5LGame && m.w5l_analysis ? m.w5l_analysis.close5_prob : m.ai_draw_prob;
                                const pAway = isW5LGame && m.w5l_analysis ? m.w5l_analysis.lose_prob : m.ai_away_prob;
                                const isLockedRow = isMatchLockedForUser(m, item.role);

                                return (
                                    <div
                                        key={m.game_no}
                                        className={`p-3.5 space-y-2.5 ${
                                            item.role === "TRIPLE_TRAP"
                                                ? "bg-rose-50/40"
                                                : item.role === "DUAL"
                                                ? "bg-amber-50/30"
                                                : "bg-white"
                                        }`}
                                    >
                                        {/* 상단: 경기번호 + 대회/일시 + 구간 배지 */}
                                        <div className="flex items-center justify-between gap-2">
                                            <div className="flex items-center gap-1.5 min-w-0">
                                                <span className="shrink-0 px-2 py-0.5 rounded bg-slate-900 text-white font-black text-xs">
                                                    {m.game_no}번
                                                </span>
                                                <span className="text-[11px] font-bold text-slate-600 truncate">
                                                    {m.league} · {m.kickoff_display}
                                                </span>
                                            </div>
                                            <span
                                                className={`shrink-0 px-2 py-0.5 rounded text-[10px] font-extrabold border ${
                                                    item.role === "TRIPLE_TRAP"
                                                        ? "bg-rose-100 text-rose-800 border-rose-300"
                                                        : item.role === "DUAL"
                                                        ? "bg-amber-100 text-amber-900 border-amber-300"
                                                        : "bg-blue-50 text-[#0046b8] border-blue-200"
                                                }`}
                                            >
                                                {item.roleBadge}
                                            </span>
                                        </div>

                                        {/* 중단: 홈 vs 원정 팀명 + 우측 [승][무][패] 마킹 박스 */}
                                        <div className="flex items-center justify-between gap-2">
                                            <div className="min-w-0">
                                                <div className="font-black text-slate-950 text-base leading-tight">
                                                    <span className="text-[#0046b8]">{m.betman_home}</span>
                                                    <span className="text-slate-400 text-xs font-normal mx-1.5">vs</span>
                                                    <span>{m.betman_away}</span>
                                                </div>
                                                {(m.home_ko !== m.betman_home || m.away_ko !== m.betman_away) && (
                                                    <div className="text-[11px] text-slate-500 mt-0.5 truncate">
                                                        {m.home_ko} vs {m.away_ko}
                                                    </div>
                                                )}
                                            </div>

                                            <div className="shrink-0">
                                                {isLockedRow ? (
                                                    <Link
                                                        href={`/ko/payment/request?plan=round_pass&billing=once&round=${data.round_id}`}
                                                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0046b8] hover:bg-[#00358e] !text-white font-extrabold text-[11px]"
                                                    >
                                                        🔒 3,900원 열기
                                                    </Link>
                                                ) : (
                                                    <div className="inline-flex items-center gap-1">
                                                        {(["승", midLabel, "패"] as ("승" | "무" | "5" | "패")[]).map((code) => {
                                                            const isPrimary = item.primaryMark === code;
                                                            const isSecondary = item.secondaryMark === code || item.tertiaryMark === code;
                                                            return (
                                                                <span
                                                                    key={code}
                                                                    className={`w-9 h-8 rounded-md flex items-center justify-center font-black text-xs border ${
                                                                        isPrimary
                                                                            ? "bg-[#0046b8] text-white border-[#0046b8]"
                                                                            : isSecondary
                                                                            ? "bg-amber-500 text-white border-amber-600"
                                                                            : "bg-slate-50 text-slate-300 border-slate-200"
                                                                    }`}
                                                                >
                                                                    {code}
                                                                </span>
                                                            );
                                                        })}
                                                    </div>
                                                )}
                                            </div>
                                        </div>

                                        {/* 확률 게이지 바 (잠긴 경기는 확률 수치까지 완전 블러 마스킹) */}
                                        {isLockedRow ? (
                                            <div className="relative bg-slate-100 rounded-lg p-2.5 border border-slate-200 overflow-hidden">
                                                <div className="select-none blur-[4px] opacity-40 space-y-1">
                                                    <div className="flex justify-between text-[11px] font-extrabold">
                                                        <span>홈승 62%</span>
                                                        <span>{midLabel} 21%</span>
                                                        <span>원정승 17%</span>
                                                    </div>
                                                    <div className="w-full h-2 rounded-full bg-slate-300" />
                                                </div>
                                                <div className="absolute inset-0 flex items-center justify-center">
                                                    <span className="px-2.5 py-0.5 rounded-full bg-white/95 border border-slate-300 text-[11px] font-black text-slate-800 shadow-2xs">
                                                        🔒 AI 기대 확률·복수 마킹 비공개 (열람권 해금)
                                                    </span>
                                                </div>
                                            </div>
                                        ) : (
                                            <div className="bg-slate-50 rounded-lg p-2 border border-slate-200/80 space-y-1">
                                                <div className="flex justify-between text-[11px] font-extrabold">
                                                    <span className="text-[#0046b8]">홈승 {pHome}%</span>
                                                    <span className="text-amber-700">{midLabel} {pMid}%</span>
                                                    <span className="text-slate-700">원정승 {pAway}%</span>
                                                </div>
                                                <div className="w-full h-2 rounded-full bg-slate-200 overflow-hidden flex">
                                                    <div style={{ width: `${pHome}%` }} className="bg-[#0046b8]" />
                                                    <div style={{ width: `${pMid}%` }} className="bg-amber-500" />
                                                    <div style={{ width: `${pAway}%` }} className="bg-slate-600" />
                                                </div>
                                            </div>
                                        )}

                                        {/* 하단: 핵심 배지 + 1줄 요약 */}
                                        {isLockedRow ? (
                                            <p className="text-[11px] text-slate-600 font-semibold">
                                                🔒 경합·핵심 승부처 확률 및 복수 마킹 근거는{" "}
                                                <Link href={`/ko/payment/request?plan=round_pass&billing=once&round=${data.round_id}`} className="text-[#0046b8] underline font-black">
                                                    이번 회차 열람권(3,900원)
                                                </Link>
                                                에서 즉시 공개됩니다.
                                            </p>
                                        ) : (
                                            <div className="space-y-1">
                                                {m.ai_detail_report?.metric_pills && m.ai_detail_report.metric_pills.length > 0 && (
                                                    <div className="flex flex-wrap gap-1">
                                                        {m.ai_detail_report.metric_pills.map((pill, pIdx) => (
                                                            <span
                                                                key={pIdx}
                                                                className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-[10px] font-bold text-slate-700"
                                                            >
                                                                {pill}
                                                            </span>
                                                        ))}
                                                    </div>
                                                )}
                                                <p className="text-xs font-bold text-slate-800 leading-snug">
                                                    {m.ai_detail_report?.tactical_summary || item.strategyReason}
                                                </p>
                                            </div>
                                        )}
                                    </div>
                                );
                            })}
                        </div>

                        {/* 데스크톱/태블릿 전용: 7열 통합 테이블 */}
                        <div className="hidden md:block overflow-x-auto">
                            <table className="w-full text-left border-collapse">
                                <thead>
                                    <tr className="bg-[#1e293b] text-white text-xs font-bold">
                                        <th className="py-3 px-2.5 text-center w-16 border-r border-slate-700">번호</th>
                                        <th className="py-3 px-3 w-36 border-r border-slate-700">대회 / 경기일시</th>
                                        <th className="py-3 px-3 w-64 border-r border-slate-700">홈팀 vs 원정팀</th>
                                        <th className="py-3 px-3 w-60 border-r border-slate-700 text-center">
                                            AI 확률 vs 투표 선호도 비교
                                        </th>
                                        <th className="py-3 px-3 w-36 border-r border-slate-700 text-center">구간 분류</th>
                                        <th className="py-3 px-3 w-48 border-r border-slate-700 text-center bg-[#003996]">
                                            AI 시뮬레이션 지표 ({isW5LGame ? "승 / 5 / 패" : "승 / 무 / 패"})
                                        </th>
                                        <th className="py-3 px-3">AI 통합 분석 근거 &amp; 전술 핵심</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-200 text-xs">
                                    {pool14Strategies.map((item, idx) => {
                                        const m = item.match;
                                        const midLabel: "무" | "5" = isW5LGame ? "5" : "무";
                                        const pHome = isW5LGame && m.w5l_analysis ? m.w5l_analysis.win_prob : m.ai_home_prob;
                                        const pMid = isW5LGame && m.w5l_analysis ? m.w5l_analysis.close5_prob : m.ai_draw_prob;
                                        const pAway = isW5LGame && m.w5l_analysis ? m.w5l_analysis.lose_prob : m.ai_away_prob;

                                        // 유료 핵심 경기 및 경합 승부처(DUAL/TRIPLE_TRAP/고신뢰)는 확률·마킹·해설을 모두 잠금 처리
                                        const isLockedRow = isMatchLockedForUser(m, item.role);

                                        return (
                                            <tr
                                                key={m.game_no}
                                                className={`${
                                                    item.role === "TRIPLE_TRAP"
                                                        ? "bg-rose-50/40"
                                                        : item.role === "DUAL"
                                                        ? "bg-amber-50/30"
                                                        : idx % 2 === 0
                                                        ? "bg-white"
                                                        : "bg-slate-50/60"
                                                } hover:bg-blue-50/40 transition-colors`}
                                            >
                                                {/* 1. 경기번호 */}
                                                <td className="py-3 px-2.5 text-center border-r border-slate-200 font-black text-slate-900">
                                                    <span className="inline-block px-2 py-1 rounded bg-slate-100 border border-slate-300 text-xs">
                                                        {m.game_no}번
                                                    </span>
                                                </td>

                                                {/* 2. 대회 / 경기일시 */}
                                                <td className="py-3 px-3 border-r border-slate-200 whitespace-nowrap">
                                                    <div className="font-extrabold text-slate-800">{m.league}</div>
                                                    <div className="text-[11px] text-slate-500 mt-0.5">{m.kickoff_display}</div>
                                                </td>

                                                {/* 3. 홈팀 vs 원정팀 */}
                                                <td className="py-3 px-3 border-r border-slate-200">
                                                    <div className="font-black text-slate-900 text-sm flex items-center gap-1.5">
                                                        <span className="text-[#0046b8]">{m.betman_home}</span>
                                                        <span className="text-slate-400 text-xs font-normal">vs</span>
                                                        <span className="text-slate-800">{m.betman_away}</span>
                                                    </div>
                                                    {(m.home_ko !== m.betman_home || m.away_ko !== m.betman_away) && (
                                                        <div className="text-[11px] text-slate-500 mt-0.5">
                                                            {m.home_ko} vs {m.away_ko}
                                                        </div>
                                                    )}
                                                </td>

                                                {/* 4. AI 확률 vs 투표 선호도 (잠긴 경기는 AI 확률 완전 블러 처리) */}
                                                <td className="py-3 px-3 border-r border-slate-200">
                                                    {isLockedRow ? (
                                                        <div className="relative rounded-lg bg-slate-100 border border-slate-200 p-2 overflow-hidden">
                                                            <div className="select-none blur-[4px] opacity-40 space-y-1">
                                                                <div className="flex justify-between text-[11px] font-bold">
                                                                    <span>AI: 승 64%</span>
                                                                    <span>{midLabel} 20%</span>
                                                                    <span>패 16%</span>
                                                                </div>
                                                                <div className="w-full h-2 rounded-full bg-slate-300" />
                                                            </div>
                                                            <div className="absolute inset-0 flex items-center justify-center">
                                                                <span className="px-2 py-0.5 rounded bg-white/95 border border-slate-300 text-[10px] font-black text-slate-800">
                                                                    🔒 AI 확률 비공개
                                                                </span>
                                                            </div>
                                                        </div>
                                                    ) : (
                                                        <div className="space-y-1">
                                                            <div className="flex justify-between text-[11px] font-bold">
                                                                <span className="text-[#0046b8]">AI: 승 {pHome}%</span>
                                                                <span className="text-amber-700">
                                                                    {midLabel} {pMid}%
                                                                </span>
                                                                <span className="text-slate-700">패 {pAway}%</span>
                                                            </div>
                                                            <div className="w-full h-2 rounded-full bg-slate-200 overflow-hidden flex">
                                                                <div style={{ width: `${pHome}%` }} className="bg-[#0046b8]" />
                                                                <div style={{ width: `${pMid}%` }} className="bg-amber-500" />
                                                                <div style={{ width: `${pAway}%` }} className="bg-slate-600" />
                                                            </div>
                                                            {m.vote_total && m.vote_total > 0 ? (
                                                                <div className="flex justify-between text-[10px] text-slate-500 font-semibold">
                                                                    <span>선호비율:</span>
                                                                    <span>
                                                                        승 {m.vote_home_pct}% · {midLabel} {m.vote_mid_pct}% · 패 {m.vote_away_pct}%
                                                                    </span>
                                                                </div>
                                                            ) : null}
                                                        </div>
                                                    )}
                                                </td>

                                                {/* 5. 구간 분류 배지 */}
                                                <td className="py-3 px-3 border-r border-slate-200 text-center whitespace-nowrap">
                                                    <span
                                                        className={`inline-block px-2.5 py-1 rounded-md text-[11px] font-extrabold border ${
                                                            item.role === "TRIPLE_TRAP"
                                                                ? "bg-rose-100 text-rose-800 border-rose-300"
                                                                : item.role === "DUAL"
                                                                ? "bg-amber-100 text-amber-900 border-amber-300"
                                                                : "bg-blue-50 text-[#0046b8] border-blue-200"
                                                        }`}
                                                    >
                                                        {item.roleBadge}
                                                    </span>
                                                    <div className="text-[10px] text-slate-500 mt-1 font-semibold">
                                                        {item.voteGapComment}
                                                    </div>
                                                </td>

                                                {/* 6. AI 시뮬레이션 지표 ([승] [무/5] [패]) */}
                                                <td className="py-3 px-3 border-r border-slate-200 text-center bg-blue-50/20">
                                                    {isLockedRow ? (
                                                        <div className="flex flex-col items-center gap-1">
                                                            <Link
                                                                href={`/ko/payment/request?plan=round_pass&billing=once&round=${data.round_id}`}
                                                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-[#0046b8] hover:bg-[#00358e] !text-white font-extrabold text-[11px] transition"
                                                            >
                                                                🔓 3,900원 열기 →
                                                            </Link>
                                                        </div>
                                                    ) : (
                                                        <div className="inline-flex items-center gap-1.5">
                                                            {(["승", midLabel, "패"] as ("승" | "무" | "5" | "패")[]).map((code) => {
                                                                const isPrimary = item.primaryMark === code;
                                                                const isSecondary = item.secondaryMark === code || item.tertiaryMark === code;
                                                                return (
                                                                    <span
                                                                        key={code}
                                                                        className={`w-10 h-8 rounded-md flex flex-col items-center justify-center font-black text-xs border ${
                                                                            isPrimary
                                                                                ? "bg-[#0046b8] text-white border-[#0046b8] shadow-xs"
                                                                                : isSecondary
                                                                                ? "bg-amber-500 text-white border-amber-600 shadow-xs"
                                                                                : "bg-white text-slate-300 border-slate-200"
                                                                        }`}
                                                                    >
                                                                        <span>{code}</span>
                                                                    </span>
                                                                );
                                                            })}
                                                        </div>
                                                    )}
                                                </td>

                                                {/* 7. AI 통합 분석 근거 */}
                                                <td className="py-3 px-3">
                                                    {isLockedRow ? (
                                                        <p className="text-xs text-slate-600 font-semibold">
                                                            🔒 핵심 경합·승부처 확률 및 복수 마킹 해설은{" "}
                                                            <Link href={`/ko/payment/request?plan=round_pass&billing=once&round=${data.round_id}`} className="text-[#0046b8] underline font-black">
                                                                이번 회차 열람권(3,900원)
                                                            </Link>
                                                            에서 즉시 공개됩니다.
                                                        </p>
                                                    ) : (
                                                        <div className="space-y-1.5">
                                                            {m.ai_detail_report?.metric_pills && m.ai_detail_report.metric_pills.length > 0 && (
                                                                <div className="flex flex-wrap gap-1">
                                                                    {m.ai_detail_report.metric_pills.map((pill, pIdx) => (
                                                                        <span
                                                                            key={pIdx}
                                                                            className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-[11px] font-bold text-slate-700"
                                                                        >
                                                                            {pill}
                                                                        </span>
                                                                    ))}
                                                                </div>
                                                            )}
                                                            <p className="text-xs font-bold text-slate-800 leading-snug">
                                                                {m.ai_detail_report?.tactical_summary || item.strategyReason}
                                                            </p>
                                                        </div>
                                                    )}
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    </section>
                </>
            )}

            {/* ═══════════════════════════════════════════════════════════════════════════
                MODE B: 농구토토 스페셜N 더블/트리플(G055, G056) · 스페셜(G025, G005) · 매치(G015)
               ═══════════════════════════════════════════════════════════════════════════ */}
            {isSpecialGame && (
                <section className="rounded-xl bg-white border-2 border-[#0046b8] p-5 sm:p-6 shadow-xs space-y-5">
                    <div className="border-b border-slate-200 pb-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
                        <div>
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded bg-blue-50 text-[#0046b8] border border-blue-200 text-xs font-extrabold">
                                🏀 {data.game_name} 통합 득점구간 시뮬레이션 표
                            </span>
                            <h2 className="text-lg sm:text-xl font-black text-slate-900 mt-1">
                                {data.round_title} — 대상 {data.matches.length}경기 홈·원정 6구간 득점 확률 리포트
                            </h2>
                            <p className="text-xs text-slate-500 mt-0.5">
                                각 경기의 홈팀·원정팀 6개 득점 구간 중 <strong className="text-[#0046b8]">★1순위 유력 구간</strong>과 <strong className="text-amber-600">☆2순위 보조 구간</strong>을 한 화면에서 바로 확인하세요.
                            </p>
                        </div>
                    </div>

                    <div className="space-y-6">
                        {data.matches.map((m, mIdx) => {
                            const sb = m.special_brackets;
                            if (!sb) return null;
                            const isSpecialLocked = !isPaidUser && mIdx >= 1;
                            return (
                                <div
                                    key={m.game_no}
                                    className="rounded-xl bg-slate-50 border border-slate-300 overflow-hidden"
                                >
                                    <div className="bg-[#1e293b] text-white px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                                        <div className="flex items-center gap-2.5">
                                            <span className="px-2.5 py-1 rounded bg-[#0046b8] text-white text-xs font-black">
                                                {m.game_no}경기 득점구간 분석
                                            </span>
                                            <span className="text-sm sm:text-base font-black">
                                                홈 {m.home_ko}({m.betman_home}) vs 원정 {m.away_ko}({m.betman_away})
                                            </span>
                                        </div>
                                        <div className="text-xs text-slate-300 font-semibold">
                                            {m.league} · {m.kickoff_display}{!isSpecialLocked ? ` · AI 예상 총점 ${sb.expected_total_pts}점` : ""}
                                        </div>
                                    </div>

                                    {isSpecialLocked ? (
                                        <div className="p-6 text-center space-y-3 bg-white">
                                            <p className="text-sm font-black text-slate-900">
                                                🔒 {m.game_no}경기 ({m.home_ko} vs {m.away_ko}) 6구간 유력 득점 분포 및 예상 득점(xPts)은 유료 열람권에서 즉시 공개됩니다.
                                            </p>
                                            <div className="flex flex-wrap justify-center gap-2">
                                                <Link
                                                    href={`/ko/payment/request?plan=round_pass&billing=once&round=${data.round_id}`}
                                                    className="px-4 py-2 rounded-lg bg-[#0046b8] hover:bg-[#00358e] !text-white text-xs font-extrabold transition"
                                                >
                                                    🔓 이번 회차 전체 열기 (3,900원) →
                                                </Link>
                                                <Link
                                                    href="/ko/pricing"
                                                    className="px-4 py-2 rounded-lg bg-slate-100 border border-slate-300 text-slate-800 text-xs font-extrabold"
                                                >
                                                    💎 30일 전 회차 무제한 (29,900원)
                                                </Link>
                                            </div>
                                        </div>
                                    ) : (
                                        <div className="p-4 space-y-4">
                                            {currentGameType === "BASKETBALL_MATCH" && (
                                                <div className="rounded-lg bg-amber-50 border border-amber-200 p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                                                    <span className="font-extrabold text-amber-900">
                                                        ⏱️ 전반(1·2쿼터 합산) 유력 득점구간 시뮬레이션:
                                                    </span>
                                                    <span className="font-black text-slate-900">
                                                        홈({m.betman_home}) 전반 예상 {sb.half_expected_home_pts}점 →{" "}
                                                        <strong className="text-[#0046b8]">[{sb.half_home_top_bracket}]</strong> / 원정({m.betman_away}) 전반 예상 {sb.half_expected_away_pts}점 →{" "}
                                                        <strong className="text-[#0046b8]">[{sb.half_away_top_bracket}]</strong>
                                                    </span>
                                                </div>
                                            )}

                                            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                                                <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
                                                    <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                                                        <div>
                                                            <span className="px-2 py-0.5 rounded bg-blue-50 text-[#0046b8] text-[11px] font-extrabold mr-1.5">
                                                                홈팀
                                                            </span>
                                                            <strong className="text-sm font-black text-slate-900">
                                                                {m.home_ko} ({m.betman_home})
                                                            </strong>
                                                        </div>
                                                        <span className="text-xs font-extrabold text-[#0046b8]">
                                                            AI 예상 {sb.expected_home_pts}점
                                                        </span>
                                                    </div>
                                                    <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5 text-center">
                                                        {sb.home_brackets.map((b) => {
                                                            const isTop1 = b.rank === 1;
                                                            const isTop2 = b.rank === 2;
                                                            return (
                                                                <div
                                                                    key={b.bracket_no}
                                                                    className={`rounded-lg p-2 border ${
                                                                        isTop1
                                                                            ? "bg-[#0046b8] text-white border-[#0046b8] shadow-xs"
                                                                            : isTop2
                                                                            ? "bg-amber-500 text-white border-amber-600"
                                                                            : "bg-slate-50 text-slate-600 border-slate-200"
                                                                    }`}
                                                                >
                                                                    <div className="text-[10px] font-extrabold">
                                                                        {b.bracket_no}구간 {isTop1 ? "★1순위" : isTop2 ? "☆2순위" : ""}
                                                                    </div>
                                                                    <div className="text-[11px] font-black mt-0.5">{b.label}</div>
                                                                    <div className="text-xs font-extrabold mt-1">{b.prob_pct}%</div>
                                                                </div>
                                                            );
                                                        })}
                                                    </div>
                                                    <div className="text-xs text-slate-600 bg-slate-50 rounded-lg px-3 py-2 border border-slate-200">
                                                        유력 구간 분포:{" "}
                                                        <strong className="text-[#0046b8]">1순위 [{sb.home_top1_bracket}]</strong> +{" "}
                                                        <strong className="text-amber-700">2순위 [{sb.home_top2_bracket}]</strong> (합산 기대확률{" "}
                                                        {(sb.home_top1_prob + sb.home_top2_prob).toFixed(1)}%)
                                                    </div>
                                                </div>

                                                <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
                                                    <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                                                        <div>
                                                            <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[11px] font-extrabold mr-1.5">
                                                                원정팀
                                                            </span>
                                                            <strong className="text-sm font-black text-slate-900">
                                                                {m.away_ko} ({m.betman_away})
                                                            </strong>
                                                        </div>
                                                        <span className="text-xs font-extrabold text-indigo-700">
                                                            AI 예상 {sb.expected_away_pts}점
                                                        </span>
                                                    </div>
                                                    <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5 text-center">
                                                        {sb.away_brackets.map((b) => {
                                                            const isTop1 = b.rank === 1;
                                                            const isTop2 = b.rank === 2;
                                                            return (
                                                                <div
                                                                    key={b.bracket_no}
                                                                    className={`rounded-lg p-2 border ${
                                                                        isTop1
                                                                            ? "bg-[#0046b8] text-white border-[#0046b8] shadow-xs"
                                                                            : isTop2
                                                                            ? "bg-amber-500 text-white border-amber-600"
                                                                            : "bg-slate-50 text-slate-600 border-slate-200"
                                                                    }`}
                                                                >
                                                                    <div className="text-[10px] font-extrabold">
                                                                        {b.bracket_no}구간 {isTop1 ? "★1순위" : isTop2 ? "☆2순위" : ""}
                                                                    </div>
                                                                    <div className="text-[11px] font-black mt-0.5">{b.label}</div>
                                                                    <div className="text-xs font-extrabold mt-1">{b.prob_pct}%</div>
                                                                </div>
                                                            );
                                                        })}
                                                    </div>
                                                    <div className="text-xs text-slate-600 bg-slate-50 rounded-lg px-3 py-2 border border-slate-200">
                                                        유력 구간 분포:{" "}
                                                        <strong className="text-[#0046b8]">1순위 [{sb.away_top1_bracket}]</strong> +{" "}
                                                        <strong className="text-amber-700">2순위 [{sb.away_top2_bracket}]</strong> (합산 기대확률{" "}
                                                        {(sb.away_top1_prob + sb.away_top2_prob).toFixed(1)}%)
                                                    </div>
                                                </div>
                                            </div>
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                </section>
            )}

            {/* ═══════════════════════════════════════════════════════════════════════════
                MODE C: 프로토 승부식(G101) — 다수 대상 경기 중 핵심 우위 경기 선별 & 전체 경기 일람표
               ═══════════════════════════════════════════════════════════════════════════ */}
            {!is14PoolGame && !isSpecialGame && (
                <>
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                        <div className="rounded-xl bg-white border border-slate-200 p-5 space-y-3.5 shadow-xs">
                            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                                <div>
                                    <span className="text-[11px] font-extrabold text-[#0046b8]">
                                        프로토 승부식 상위 신뢰도 경기 선별
                                    </span>
                                    <h2 className="text-base sm:text-lg font-black text-slate-900 mt-0.5">
                                        🎯 [{data.round_title}] AI 신뢰도 85% 이상 핵심 우위 경기
                                    </h2>
                                </div>
                                <span className="px-2.5 py-1 rounded bg-blue-50 text-[#0046b8] text-xs font-bold border border-blue-200">
                                    {isPaidUser ? "전체 공개" : "🔒 판매점/커뮤니티 공개"}
                                </span>
                            </div>

                            {isPaidUser ? (
                                <div className="space-y-2">
                                    {data.matches
                                        .filter((m) => m.is_killer_pick)
                                        .slice(0, 4)
                                        .map((m) => (
                                            <div
                                                key={m.game_no}
                                                className="rounded-lg bg-blue-50/40 border border-blue-200 p-3 flex items-center justify-between gap-3"
                                            >
                                                <div>
                                                    <div className="flex items-center gap-2">
                                                        <span className="px-2 py-0.5 rounded bg-[#0046b8] text-white text-xs font-extrabold">
                                                            {m.game_no_label}
                                                        </span>
                                                        <span className="text-xs font-bold text-slate-500">{m.league}</span>
                                                        <span className="text-xs font-extrabold text-emerald-700">
                                                            AI 신뢰도 {m.ai_confidence}%
                                                        </span>
                                                    </div>
                                                    <div className="text-sm font-extrabold text-slate-900 mt-1">
                                                        {m.home_ko} ({m.betman_home}) vs {m.away_ko} ({m.betman_away})
                                                    </div>
                                                </div>
                                                <div className="text-right shrink-0">
                                                    <div className="text-xs font-black text-[#0046b8]">{m.ai_pick_full_label}</div>
                                                    <div className="text-[11px] text-slate-500">기대확률 {m.ai_pick_prob}%</div>
                                                </div>
                                            </div>
                                        ))}
                                </div>
                            ) : (
                                <div className="rounded-lg bg-slate-50 border border-slate-200 p-5 text-center space-y-3">
                                    <p className="text-slate-900 font-extrabold text-sm">
                                        🔒 [{data.round_title}] 전체 {data.total_matches}경기 중 AI 핵심 우위 경기 ({data.killer_picks_count}경기)
                                    </p>
                                    <p className="text-slate-500 text-xs">
                                        고신뢰 핵심 우위 경기의 AI 기대 확률, 추천 픽, 7-Factor 상세 해설은 이번 회차 열람권(3,900원) 또는 월 무제한 패스에서 즉시 공개됩니다.
                                    </p>
                                    <div className="flex flex-wrap justify-center gap-2 pt-1">
                                        <Link
                                            href={`/ko/payment/request?plan=round_pass&billing=once&round=${data.round_id}`}
                                            className="px-4 py-2 rounded-lg bg-[#0046b8] hover:bg-[#00358e] !text-white font-extrabold text-xs transition"
                                        >
                                            🔓 3,900원으로 핵심 우위 전체 열기 →
                                        </Link>
                                    </div>
                                </div>
                            )}
                        </div>

                        <div className="rounded-xl bg-white border border-slate-200 p-5 space-y-3.5 shadow-xs">
                            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                                <div>
                                    <span className="text-[11px] font-extrabold text-rose-600">
                                        변수가 큰 경합 경기 경보 (무료 공개)
                                    </span>
                                    <h2 className="text-base sm:text-lg font-black text-slate-900 mt-0.5">
                                        ⚠️ [{data.round_title}] 이변 · 무승부 주의보 경기
                                    </h2>
                                </div>
                                <span className="px-2.5 py-1 rounded bg-rose-50 text-rose-700 text-xs font-bold border border-rose-200">
                                    복수검토 권장
                                </span>
                            </div>

                            <div className="space-y-2">
                                {data.section_c_traps.slice(0, 3).map((tm) => (
                                    <div
                                        key={tm.game_no}
                                        className="rounded-lg bg-rose-50/40 border border-rose-200 p-3"
                                    >
                                        <div className="flex items-center gap-2">
                                            <span className="px-2 py-0.5 rounded bg-rose-600 text-white text-xs font-extrabold">
                                                {tm.game_no_label} · {tm.league}
                                            </span>
                                            <span className="text-xs font-extrabold text-slate-900">
                                                {tm.home_ko}({tm.betman_home}) vs {tm.away_ko}({tm.betman_away})
                                            </span>
                                        </div>
                                        <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">{tm.trap_reason}</p>
                                    </div>
                                ))}
                            </div>
                        </div>
                    </div>

                    <section className="rounded-xl bg-white border border-slate-300 overflow-hidden shadow-xs">
                        <div className="p-4 sm:p-5 bg-slate-50 border-b border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-4">
                            <div>
                                <h2 className="text-lg sm:text-xl font-black text-slate-900">
                                    📋 {data.round_title} 대상 경기 일정 및 AI 전력 분석표 ({filteredMatches.length}경기)
                                </h2>
                                <p className="text-xs text-slate-500 mt-0.5">
                                    각 대상 경기의 AI 기대 승률과 전술 요약을 한눈에 제공합니다.
                                </p>
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5">
                                {(
                                    [
                                        { id: "ALL", label: `전체 경기 (${data.matches.length})` },
                                        { id: "KILLER", label: `🎯 핵심 우위 (${data.killer_picks_count})` },
                                        { id: "VALUE", label: `📊 데이터 우위 Top 5` },
                                        { id: "TRAP", label: `⚠️ 이변 주의보` },
                                    ] as const
                                ).map((tab) => (
                                    <button
                                        key={tab.id}
                                        onClick={() => setFilterTab(tab.id)}
                                        className={`px-3 py-1.5 rounded-lg text-xs font-bold transition border cursor-pointer ${
                                            filterTab === tab.id
                                                ? "bg-[#0046b8] text-white border-[#0046b8]"
                                                : "bg-white text-slate-700 border-slate-300 hover:bg-slate-100"
                                        }`}
                                    >
                                        {tab.label}
                                    </button>
                                ))}
                                <input
                                    type="text"
                                    value={searchQuery}
                                    onChange={(e) => setSearchQuery(e.target.value)}
                                    placeholder="팀명/경기번호 검색"
                                    className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#0046b8]"
                                />
                            </div>
                        </div>

                        {/* 모바일 전용: 가로 스크롤 없는 프로토 승부식 고대비 카드 리스트 */}
                        <div className="md:hidden divide-y divide-slate-200">
                            {filteredMatches.map((m) => {
                                const lockedKiller = isMatchLockedForUser(m);
                                return (
                                    <div key={m.game_no} className="p-3.5 bg-white space-y-2.5">
                                        {/* 상단: 경기번호 + 종목/대회/일시 */}
                                        <div className="flex items-center justify-between gap-2">
                                            <div className="flex items-center gap-1.5 min-w-0">
                                                <span className="shrink-0 px-2 py-0.5 rounded bg-slate-900 text-white font-black text-xs">
                                                    {m.game_no_label}
                                                </span>
                                                <span className="text-[11px] font-bold text-slate-600 truncate">
                                                    {m.league}
                                                </span>
                                            </div>
                                            <span className="shrink-0 text-[11px] text-slate-500 font-semibold">
                                                {m.kickoff_display}
                                            </span>
                                        </div>

                                        {/* 중단: 대상 경기 + 우측 AI 분석 결론 */}
                                        <div className="flex items-center justify-between gap-2">
                                            <div className="min-w-0">
                                                <div className="font-black text-slate-950 text-base leading-tight">
                                                    <span className="text-[#0046b8]">{m.betman_home}</span>
                                                    <span className="text-slate-400 text-xs font-normal mx-1.5">vs</span>
                                                    <span>{m.betman_away}</span>
                                                </div>
                                                {(m.home_ko !== m.betman_home || m.away_ko !== m.betman_away) && (
                                                    <div className="text-[11px] text-slate-500 mt-0.5 truncate">
                                                        {m.home_ko} vs {m.away_ko}
                                                    </div>
                                                )}
                                            </div>

                                            <div className="shrink-0">
                                                {lockedKiller ? (
                                                    <Link
                                                        href={`/ko/payment/request?plan=round_pass&billing=once&round=${data.round_id}`}
                                                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0046b8] hover:bg-[#00358e] !text-white font-extrabold text-[11px]"
                                                    >
                                                        🔒 3,900원 열기
                                                    </Link>
                                                ) : (
                                                    <div className="flex flex-col items-end">
                                                        <span className="inline-block px-3 py-1 rounded-lg bg-[#0046b8] text-white font-black text-xs shadow-sm">
                                                            {m.ai_pick_label}
                                                        </span>
                                                        <span className="text-[10px] font-bold text-emerald-700 mt-0.5">
                                                            신뢰도 {m.ai_confidence}%
                                                        </span>
                                                    </div>
                                                )}
                                            </div>
                                        </div>

                                        {/* 확률 게이지 바 (잠긴 핵심 경기는 확률 수치까지 블러 마스킹) */}
                                        {lockedKiller ? (
                                            <div className="relative bg-slate-100 rounded-lg p-2.5 border border-slate-200 overflow-hidden">
                                                <div className="select-none blur-[4px] opacity-40 space-y-1">
                                                    <div className="flex justify-between text-[11px] font-extrabold">
                                                        <span>홈승 68%</span>
                                                        <span>원정승 32%</span>
                                                    </div>
                                                    <div className="w-full h-2 rounded-full bg-slate-300" />
                                                </div>
                                                <div className="absolute inset-0 flex items-center justify-center">
                                                    <span className="px-2.5 py-0.5 rounded-full bg-white/95 border border-slate-300 text-[11px] font-black text-slate-800 shadow-2xs">
                                                        🔒 고신뢰 핵심 경기 AI 확률 비공개
                                                    </span>
                                                </div>
                                            </div>
                                        ) : (
                                            <div className="bg-slate-50 rounded-lg p-2 border border-slate-200/80 space-y-1">
                                                <div className="flex justify-between text-[11px] font-extrabold">
                                                    <span className="text-[#0046b8]">홈승 {m.ai_home_prob}%</span>
                                                    {m.ai_draw_prob > 0 && (
                                                        <span className="text-amber-700">무 {m.ai_draw_prob}%</span>
                                                    )}
                                                    <span className="text-slate-700">원정승 {m.ai_away_prob}%</span>
                                                </div>
                                                <div className="w-full h-2 rounded-full bg-slate-200 overflow-hidden flex">
                                                    <div style={{ width: `${m.ai_home_prob}%` }} className="bg-[#0046b8]" />
                                                    <div style={{ width: `${m.ai_draw_prob}%` }} className="bg-amber-500" />
                                                    <div style={{ width: `${m.ai_away_prob}%` }} className="bg-slate-600" />
                                                </div>
                                            </div>
                                        )}

                                        {/* 하단: 3대 배지 + 1줄 요약 */}
                                        {lockedKiller ? (
                                            <p className="text-[11px] text-slate-600 font-semibold">
                                                🔒 핵심 경기 확률·픽·전술 해설은{" "}
                                                <Link href={`/ko/payment/request?plan=round_pass&billing=once&round=${data.round_id}`} className="text-[#0046b8] underline font-black">
                                                    이번 회차 열람권(3,900원)
                                                </Link>
                                                에서 즉시 열람 가능합니다.
                                            </p>
                                        ) : (
                                            <div className="space-y-1">
                                                {m.ai_detail_report?.metric_pills && m.ai_detail_report.metric_pills.length > 0 && (
                                                    <div className="flex flex-wrap gap-1">
                                                        {m.ai_detail_report.metric_pills.map((pill, pIdx) => (
                                                            <span
                                                                key={pIdx}
                                                                className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-[10px] font-bold text-slate-700"
                                                            >
                                                                {pill}
                                                            </span>
                                                        ))}
                                                    </div>
                                                )}
                                                <p className="text-xs font-bold text-slate-800 leading-snug">
                                                    {m.ai_detail_report?.tactical_summary || m.trap_reason}
                                                </p>
                                            </div>
                                        )}
                                    </div>
                                );
                            })}
                        </div>

                        {/* 데스크톱/태블릿 전용: 6열 테이블 */}
                        <div className="hidden md:block overflow-x-auto">
                            <table className="w-full text-left border-collapse">
                                <thead>
                                    <tr className="bg-[#1e293b] text-white text-xs font-bold">
                                        <th className="py-3 px-3 text-center w-24 border-r border-slate-700">경기번호</th>
                                        <th className="py-3 px-3 w-40 border-r border-slate-700">대회명 / 일시</th>
                                        <th className="py-3 px-3 w-64 border-r border-slate-700">대상 경기</th>
                                        <th className="py-3 px-3 w-60 text-center border-r border-slate-700">AI 기대 확률</th>
                                        <th className="py-3 px-3 text-center w-36 border-r border-slate-700">AI 분석 결론</th>
                                        <th className="py-3 px-3">전술 요약 및 분석 사유</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-200 text-xs">
                                    {filteredMatches.map((m, idx) => {
                                        const lockedKiller = isMatchLockedForUser(m);
                                        return (
                                            <tr
                                                key={m.game_no}
                                                className={`${
                                                    idx % 2 === 0 ? "bg-white" : "bg-slate-50/60"
                                                } hover:bg-blue-50/40 transition-colors`}
                                            >
                                                <td className="py-3.5 px-3 text-center border-r border-slate-200 whitespace-nowrap">
                                                    <span className="inline-block px-2.5 py-1 rounded bg-slate-100 border border-slate-300 font-black text-slate-900 text-xs">
                                                        {m.game_no_label}
                                                    </span>
                                                    <div className="mt-1 flex flex-wrap justify-center gap-1">
                                                        {m.proto_market_type && (
                                                            <span className="px-1.5 py-0.5 rounded bg-slate-200/80 text-slate-700 text-[10px] font-semibold">
                                                                {m.proto_market_type}
                                                            </span>
                                                        )}
                                                        {(m.is_killer_pick || m.ai_confidence >= 80) && (
                                                            <span className="px-1.5 py-0.5 rounded bg-blue-100 text-[#0046b8] text-[10px] font-extrabold">
                                                                핵심
                                                            </span>
                                                        )}
                                                        {m.is_trap_candidate && (
                                                            <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 text-[10px] font-extrabold">
                                                                주의
                                                            </span>
                                                        )}
                                                    </div>
                                                </td>
                                                <td className="py-3.5 px-3 border-r border-slate-200 whitespace-nowrap">
                                                    <div className="font-extrabold text-slate-800">{m.league}</div>
                                                    <div className="text-[11px] text-slate-500 mt-0.5">{m.kickoff_display}</div>
                                                </td>
                                                <td className="py-3.5 px-3 border-r border-slate-200">
                                                    <div className="font-black text-slate-900 text-sm">
                                                        {m.betman_home} <span className="text-slate-400 font-normal text-xs">vs</span> {m.betman_away}
                                                    </div>
                                                    {(m.home_ko !== m.betman_home || m.away_ko !== m.betman_away) && (
                                                        <div className="text-[11px] text-slate-500 mt-0.5">
                                                            {m.home_ko} vs {m.away_ko}
                                                        </div>
                                                    )}
                                                </td>
                                                <td className="py-3.5 px-3 border-r border-slate-200">
                                                    {lockedKiller ? (
                                                        <div className="relative rounded-lg bg-slate-100 border border-slate-200 p-2 overflow-hidden">
                                                            <div className="select-none blur-[4px] opacity-40 space-y-1">
                                                                <div className="flex justify-between text-[11px] font-bold">
                                                                    <span>홈 68%</span>
                                                                    <span>원정 32%</span>
                                                                </div>
                                                                <div className="w-full h-2 rounded-full bg-slate-300" />
                                                            </div>
                                                            <div className="absolute inset-0 flex items-center justify-center">
                                                                <span className="px-2 py-0.5 rounded bg-white/95 border border-slate-300 text-[10px] font-black text-slate-800">
                                                                    🔒 AI 확률 비공개
                                                                </span>
                                                            </div>
                                                        </div>
                                                    ) : (
                                                        <>
                                                            <div className="flex justify-between text-[11px] font-bold mb-1">
                                                                <span className="text-[#0046b8]">홈 {m.ai_home_prob}%</span>
                                                                {m.ai_draw_prob > 0 && <span className="text-slate-600">무 {m.ai_draw_prob}%</span>}
                                                                <span className="text-slate-700">원정 {m.ai_away_prob}%</span>
                                                            </div>
                                                            <div className="w-full h-2 rounded-full bg-slate-200 overflow-hidden flex">
                                                                <div style={{ width: `${m.ai_home_prob}%` }} className="bg-[#0046b8]" />
                                                                {m.ai_draw_prob > 0 && (
                                                                    <div style={{ width: `${m.ai_draw_prob}%` }} className="bg-slate-400" />
                                                                )}
                                                                <div style={{ width: `${m.ai_away_prob}%` }} className="bg-slate-700" />
                                                            </div>
                                                        </>
                                                    )}
                                                </td>
                                                <td className="py-3.5 px-3 text-center border-r border-slate-200 whitespace-nowrap">
                                                    {lockedKiller ? (
                                                        <Link
                                                            href={`/ko/payment/request?plan=round_pass&billing=once&round=${data.round_id}`}
                                                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-[#0046b8] hover:bg-[#00358e] !text-white font-extrabold text-xs transition"
                                                        >
                                                            🔓 3,900원 열기 →
                                                        </Link>
                                                    ) : (
                                                        <div>
                                                            <span className="px-2.5 py-1 rounded bg-blue-50 border border-blue-200 text-[#0046b8] font-extrabold text-xs inline-block">
                                                                {m.ai_pick_label}
                                                            </span>
                                                            <div className="text-[11px] text-slate-500 mt-1">
                                                                신뢰도 <strong className="text-emerald-700">{m.ai_confidence}%</strong>
                                                            </div>
                                                        </div>
                                                    )}
                                                </td>
                                                <td className="py-3.5 px-3">
                                                    {lockedKiller ? (
                                                        <p className="text-xs text-slate-600 font-semibold">
                                                            🔒 고신뢰 핵심 경기 확률 및 전술 상세 해설은{" "}
                                                            <Link href={`/ko/payment/request?plan=round_pass&billing=once&round=${data.round_id}`} className="text-[#0046b8] underline font-black">
                                                                이번 회차 열람권(3,900원)
                                                            </Link>
                                                            에서 즉시 공개됩니다.
                                                        </p>
                                                    ) : (
                                                        <div className="space-y-1.5">
                                                            {m.ai_detail_report?.metric_pills && m.ai_detail_report.metric_pills.length > 0 && (
                                                                <div className="flex flex-wrap gap-1">
                                                                    {m.ai_detail_report.metric_pills.map((pill, pIdx) => (
                                                                        <span
                                                                            key={pIdx}
                                                                            className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-[11px] font-bold text-slate-700"
                                                                        >
                                                                            {pill}
                                                                        </span>
                                                                    ))}
                                                                </div>
                                                            )}
                                                            <div className="flex items-center justify-between gap-2">
                                                                <p className="text-xs font-bold text-slate-800 leading-snug">
                                                                    {m.ai_detail_report?.tactical_summary || m.trap_reason}
                                                                </p>
                                                                <button
                                                                    onClick={() => setActiveReportMatch(m)}
                                                                    className="shrink-0 px-2 py-1 rounded bg-blue-50 hover:bg-blue-100 text-[11px] font-extrabold text-[#0046b8] transition cursor-pointer"
                                                                >
                                                                    상세지표 →
                                                                </button>
                                                            </div>
                                                        </div>
                                                    )}
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    </section>
                </>
            )}

            {/* ═══════════════════════════════════════════════════════════════════════════
                💬 회차별 승부예측 커뮤니티 & 전국 6,500개 판매점 비치 현황 / 단골매장 제보 라운지
               ═══════════════════════════════════════════════════════════════════════════ */}
            <CommunityAndStoreLounge
                roundTitle={data.round_title}
                matches={data.matches}
                userNickname={user?.nickname}
                onUnlockReward={handleUnlockReward}
            />

            {/* 프로토 승부식 등에서 7-Factor 세부 지표를 볼 때만 열리는 보조 모달 */}
            {activeReportMatch && (
                <div
                    className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
                    onClick={() => setActiveReportMatch(null)}
                >
                    <div
                        className="bg-white border border-slate-300 rounded-2xl max-w-2xl w-full overflow-hidden shadow-2xl my-8 text-slate-900"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="bg-[#003996] text-white p-5 flex items-start justify-between gap-4">
                            <div>
                                <span className="px-2.5 py-0.5 rounded bg-white text-[#003996] text-xs font-extrabold">
                                    {data.round_title} · {activeReportMatch.game_no_label}
                                </span>
                                <h3 className="text-xl font-black text-white mt-2">
                                    {activeReportMatch.home_ko} ({activeReportMatch.betman_home}) vs {activeReportMatch.away_ko} ({activeReportMatch.betman_away})
                                </h3>
                            </div>
                            <button
                                onClick={() => setActiveReportMatch(null)}
                                className="px-3 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white text-xs font-bold cursor-pointer"
                            >
                                ✕ 닫기
                            </button>
                        </div>
                        <div className="p-5 space-y-4">
                            <p className="text-xs text-slate-700 leading-relaxed">
                                {activeReportMatch.ai_detail_report?.tactical_summary || activeReportMatch.trap_reason}
                            </p>
                            {activeReportMatch.ai_detail_report?.seven_factors && (
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                    {activeReportMatch.ai_detail_report.seven_factors.map((f, idx) => (
                                        <div key={idx} className="rounded-lg bg-slate-50 border border-slate-200 p-2.5">
                                            <div className="flex items-center justify-between text-xs mb-1">
                                                <span className="font-bold text-slate-800">{f.name}</span>
                                                <span className="font-black text-[#0046b8]">{f.score}점</span>
                                            </div>
                                            <div className="w-full h-1.5 rounded-full bg-slate-200 overflow-hidden mb-1">
                                                <div style={{ width: `${f.score}%` }} className="h-full bg-[#0046b8]" />
                                            </div>
                                            <p className="text-[11px] text-slate-500">{f.comment}</p>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            )}

            {/* ═══════════════════════════════════════════════════════════════════════════
                🏛️ 건전 스포츠·레저문화 캠페인 및 공식 유관기관 바로가기 배너 (공신력 강화 백링크)
               ═══════════════════════════════════════════════════════════════════════════ */}
            <section className="rounded-xl bg-white border border-slate-300 p-5 shadow-xs space-y-3.5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
                    <div className="flex items-center gap-2">
                        <span className="px-2.5 py-1 rounded bg-[#003996] text-white text-xs font-extrabold">
                            🏛️ 공식 유관기관 &amp; 건전이용 안내
                        </span>
                        <h3 className="text-sm sm:text-base font-black text-slate-900">
                            건전 스포츠·레저문화 정착 캠페인 및 공식 기관 바로가기
                        </h3>
                    </div>
                    <span className="text-xs text-slate-500 font-medium">
                        클릭 시 각 공식 기관 홈페이지로 이동합니다
                    </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    <a
                        href="https://www.betman.co.kr"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="group rounded-xl bg-slate-50 hover:bg-blue-50/60 border border-slate-200 hover:border-[#0046b8] p-3.5 flex items-center justify-between transition"
                    >
                        <div className="flex items-center gap-3">
                            <div className="w-10 h-10 rounded-xl bg-[#0046b8] text-white flex items-center justify-center font-black text-xs shrink-0">
                                betman
                            </div>
                            <div>
                                <div className="text-xs font-black text-slate-900 group-hover:text-[#0046b8]">
                                    베트맨 공식 홈페이지 ↗
                                </div>
                                <div className="text-[11px] text-slate-500 mt-0.5">
                                    공식 발매일정 · 투표권 안내 (betman.co.kr)
                                </div>
                            </div>
                        </div>
                    </a>

                    <a
                        href="https://www.kspo.or.kr"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="group rounded-xl bg-slate-50 hover:bg-blue-50/60 border border-slate-200 hover:border-[#0046b8] p-3.5 flex items-center justify-between transition"
                    >
                        <div className="flex items-center gap-3">
                            <div className="w-10 h-10 rounded-xl bg-slate-800 text-white flex items-center justify-center font-black text-xs shrink-0">
                                KSPO
                            </div>
                            <div>
                                <div className="text-xs font-black text-slate-900 group-hover:text-[#0046b8]">
                                    국민체육진흥공단 ↗
                                </div>
                                <div className="text-[11px] text-slate-500 mt-0.5">
                                    체육진흥투표권 공익기금 안내 (kspo.or.kr)
                                </div>
                            </div>
                        </div>
                    </a>

                    <a
                        href="https://www.dhlottery.co.kr"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="group rounded-xl bg-slate-50 hover:bg-blue-50/60 border border-slate-200 hover:border-[#0046b8] p-3.5 flex items-center justify-between transition"
                    >
                        <div className="flex items-center gap-3">
                            <div className="w-10 h-10 rounded-xl bg-emerald-700 text-white flex items-center justify-center font-black text-xs shrink-0">
                                복권위
                            </div>
                            <div>
                                <div className="text-xs font-black text-slate-900 group-hover:text-[#0046b8]">
                                    기획재정부 복권위원회 ↗
                                </div>
                                <div className="text-[11px] text-slate-500 mt-0.5">
                                    동행복권 · 건전 복권문화 캠페인
                                </div>
                            </div>
                        </div>
                    </a>

                    <a
                        href="https://www.kcgp.or.kr"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="group rounded-xl bg-slate-50 hover:bg-blue-50/60 border border-slate-200 hover:border-[#0046b8] p-3.5 flex items-center justify-between transition"
                    >
                        <div className="flex items-center gap-3">
                            <div className="w-10 h-10 rounded-xl bg-amber-600 text-white flex items-center justify-center font-black text-xs shrink-0">
                                1336
                            </div>
                            <div>
                                <div className="text-xs font-black text-slate-900 group-hover:text-[#0046b8]">
                                    한국도박문제예방치유원 ↗
                                </div>
                                <div className="text-[11px] text-slate-500 mt-0.5">
                                    과몰입 예방 및 건전이용 상담 (1336)
                                </div>
                            </div>
                        </div>
                    </a>
                </div>

                {/* 하단 법적 고지문 */}
                <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 text-[11px] text-slate-500 leading-relaxed">
                    <strong className="text-slate-700">[스포츠 데이터 분석 리포트 이용 안내]</strong> 스코어닉스(Scorenix)는 불법 사설 스포츠도박을 근절하고 국민체육진흥공단(베트맨) 및 복권위원회의 건전 레저문화 정착 캠페인을 지지하는 독립 스포츠 통계 데이터 연구소입니다. 당사는 어떠한 경우에도 투표권 구매 대행이나 사행성 행위를 중개·권유하지 않으며, 모든 분석 리포트는 스포츠 데이터 연구 및 건전한 경기 관전 참고용으로만 제공됩니다.
                </div>
            </section>
        </div>
    );
}
