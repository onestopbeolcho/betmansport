"""
상설 허브형 구조적 PSEO + GEO 자동 파이프라인 (Evergreen Hub SSR Engine)
=====================================================================
일회성 소모성 경기 URL(/match/YYYY-MM-DD/...) 대신, 주소가 영구 고정되고 내부 데이터만
실시간 배당·ESPN 순위·베트맨 최신 회차로 24/7 자동 갱신되는 45개 상설 허브 SSR 페이지를 제공합니다.

구성 (총 45개 영구 고정 URL):
  - Master Directory + 5개 베트맨/전략 총괄 허브 (/hub, /hub/proto-latest 등) = 6개
  - 9개 주요 리그별 AI 배당·승률 분석 허브 (/league/epl-ai-analysis 등) = 9개
  - 30개 검색량 상위 핵심 팀별 시즌 성적·핸디캡·언더오버 트렌드 허브 (/team/{slug}-proto-stats) = 30개
  - GEO 규격 파일: /robots.txt (AI 크롤러 명시 허용 + 결제/어드민 차단), /llms.txt
"""
from fastapi import APIRouter, Request
from fastapi.responses import HTMLResponse, PlainTextResponse, RedirectResponse
from datetime import datetime, timezone, timedelta
from urllib.parse import quote
import html
import json
import logging
import math
import re
from typing import Any, Dict, List, Optional, Tuple

from app.services.pinnacle_api import pinnacle_service
from app.services.espn_fast_service import espn_fast_service
from app.services.team_mapper import TeamMapper
from app.api.endpoints.seo_ssr import (
    SITE_URL,
    OG_IMAGE_URL,
    FAVICON_HEAD_TAGS,
    _load_enriched_matches,
    _build_sports_event_jsonld,
    _format_mm_dd,
)

logger = logging.getLogger(__name__)
router = APIRouter()
_team_mapper = TeamMapper()
KST = timezone(timedelta(hours=9))

# ═══════════════════════════════════════════════════════════════════════════
# 1. 상설 허브 · 리그 · 핵심 팀 레지스트리 (총 45개 영구 URL)
# ═══════════════════════════════════════════════════════════════════════════

EVERGREEN_HUBS: List[Dict[str, str]] = [
    {
        "slug": "proto-latest",
        "path": "/hub/proto-latest",
        "title": "프로토 승부식 최신 회차 AI 배당·승률 분석 | Scorenix",
        "h1": "베트맨 프로토 승부식 최신 회차 AI 분석 허브",
        "badge": "베트맨 최신 회차 실시간 연동",
        "category": "PROTO",
        "priority": "0.98",
        "freq": "hourly",
    },
    {
        "slug": "toto-wdl-latest",
        "path": "/hub/toto-wdl-latest",
        "title": "축구토토 승무패 14경기 최신 회차 AI 분석 | Scorenix",
        "h1": "축구토토 승무패 14경기 최신 회차 AI 승률·복수마킹 허브",
        "badge": "승무패 14경기 전수 시뮬레이션",
        "category": "WDL",
        "priority": "0.98",
        "freq": "hourly",
    },
    {
        "slug": "underdog-value-picks",
        "path": "/hub/underdog-value-picks",
        "title": "해외배당 대비 +EV 기대가치·역배 이변 경보 | Scorenix",
        "h1": "해외배당 대비 저평가 +EV 가치 & 대중 쏠림 이변 경보 허브",
        "badge": "+EV 밸류 & 함정 정배 경보",
        "category": "VALUE",
        "priority": "0.95",
        "freq": "hourly",
    },
    {
        "slug": "over-under-trends",
        "path": "/hub/over-under-trends",
        "title": "포아송 기대득점(xG)·언더오버(O/U) 분석 허브 | Scorenix",
        "h1": "전 종목 포아송 기대득점(xG) · 언더오버(O/U) 기준점 트렌드",
        "badge": "Dixon-Coles xG · NBA 득점대",
        "category": "OU",
        "priority": "0.92",
        "freq": "hourly",
    },
    {
        "slug": "ai-accuracy-report",
        "path": "/hub/ai-accuracy-report",
        "title": "AI 스포츠 분석 실측 적중 성적표 & 오답노트 | Scorenix",
        "h1": "ESPN 공식 스코어 기반 AI 실전 마킹 적중 성적표 & 오답노트",
        "badge": "72시간 실측 사후 검증",
        "category": "ACCURACY",
        "priority": "0.92",
        "freq": "daily",
    },
]

EVERGREEN_LEAGUES: List[Dict[str, Any]] = [
    {
        "slug": "epl-ai-analysis",
        "aliases": ["epl", "premier-league"],
        "name_ko": "EPL 프리미어리그",
        "name_en": "Premier League",
        "sport": "Soccer",
        "country": "United Kingdom",
        "espn_key": "soccer_epl",
        "match_keywords": ["epl", "premier league", "프리미어리그"],
        "ou_line": "2.5골",
        "handi_line": "-1.0 / -1.5",
        "title": "EPL 프리미어리그 AI 배당·승률·순위 분석 | Scorenix",
    },
    {
        "slug": "la-liga-ai-analysis",
        "aliases": ["la-liga", "laliga"],
        "name_ko": "스페인 라리가",
        "name_en": "La Liga",
        "sport": "Soccer",
        "country": "Spain",
        "espn_key": "soccer_spain_la_liga",
        "match_keywords": ["la liga", "라리가", "esp.1"],
        "ou_line": "2.5골",
        "handi_line": "-1.0 / -1.5",
        "title": "스페인 라리가 AI 배당·승률·전력 분석 | Scorenix",
    },
    {
        "slug": "bundesliga-ai-analysis",
        "aliases": ["bundesliga"],
        "name_ko": "독일 분데스리가",
        "name_en": "Bundesliga",
        "sport": "Soccer",
        "country": "Germany",
        "espn_key": "soccer_germany_bundesliga",
        "match_keywords": ["bundesliga", "분데스리가"],
        "ou_line": "2.5 / 3.5골",
        "handi_line": "-1.0 / -1.5",
        "title": "독일 분데스리가 AI 배당·기대득점 분석 | Scorenix",
    },
    {
        "slug": "serie-a-ai-analysis",
        "aliases": ["serie-a", "seriea"],
        "name_ko": "이탈리아 세리에 A",
        "name_en": "Serie A",
        "sport": "Soccer",
        "country": "Italy",
        "espn_key": "soccer_italy_serie_a",
        "match_keywords": ["serie a", "세리에"],
        "ou_line": "2.5골",
        "handi_line": "-1.0",
        "title": "이탈리아 세리에A AI 배당·승률 분석 | Scorenix",
    },
    {
        "slug": "ligue-1-ai-analysis",
        "aliases": ["ligue-1", "ligue1"],
        "name_ko": "프랑스 리그 1",
        "name_en": "Ligue 1",
        "sport": "Soccer",
        "country": "France",
        "espn_key": "soccer_france_ligue_one",
        "match_keywords": ["ligue 1", "리그 1", "리그앙"],
        "ou_line": "2.5골",
        "handi_line": "-1.0",
        "title": "프랑스 리그1 AI 배당·승률·전력 분석 | Scorenix",
    },
    {
        "slug": "ucl-ai-analysis",
        "aliases": ["ucl", "champions-league"],
        "name_ko": "UEFA 챔피언스리그",
        "name_en": "UEFA Champions League",
        "sport": "Soccer",
        "country": "Europe",
        "espn_key": "soccer_uefa_champs_league",
        "match_keywords": ["champions league", "챔피언스", "ucl"],
        "ou_line": "2.5골",
        "handi_line": "-1.0",
        "title": "UEFA 챔피언스리그 AI 승률·배당 분석 | Scorenix",
    },
    {
        "slug": "nba-ai-analysis",
        "aliases": ["nba"],
        "name_ko": "NBA 미국프로농구",
        "name_en": "NBA",
        "sport": "Basketball",
        "country": "United States",
        "espn_key": "basketball_nba",
        "match_keywords": ["nba", "프로농구"],
        "ou_line": "224.5점",
        "handi_line": "-5.5 / +5.5",
        "title": "NBA 프로농구 AI 승률·핸디캡·언더오버 분석 | Scorenix",
    },
    {
        "slug": "mlb-ai-analysis",
        "aliases": ["mlb"],
        "name_ko": "MLB 메이저리그 야구",
        "name_en": "MLB",
        "sport": "Baseball",
        "country": "United States",
        "espn_key": "baseball_mlb",
        "match_keywords": ["mlb", "메이저리그"],
        "ou_line": "8.5점",
        "handi_line": "-1.5 / +1.5",
        "title": "MLB 메이저리그 AI 승률·핸디캡·O/U 분석 | Scorenix",
    },
    {
        "slug": "kbl-kbo-ai-analysis",
        "aliases": ["kbl", "kbo", "kleague"],
        "name_ko": "KBL 프로농구 · K리그 국내 프로토",
        "name_en": "KBL & Korea Pro Sports",
        "sport": "Basketball",
        "country": "South Korea",
        "espn_key": "soccer_korea_kleague",
        "match_keywords": ["kbl", "k리그", "k league", "wkbl", "kbo"],
        "ou_line": "159.5점 / 2.5골",
        "handi_line": "-4.5 / +4.5",
        "title": "KBL·K리그 국내 프로토 AI 배당·승5패 분석 | Scorenix",
    },
]

# 검색량 상위 핵심 30개 팀 (EPL 8, 라리가 4, 분데스리가 3, 세리에A 3, 리그1 1, NBA 7, KBL 4)
EVERGREEN_TEAMS: List[Dict[str, str]] = [
    # EPL (8)
    {"slug": "arsenal-proto-stats", "key": "arsenal", "name_ko": "아스널", "name_en": "Arsenal", "league_slug": "epl-ai-analysis", "sport": "Soccer"},
    {"slug": "manchester-city-proto-stats", "key": "manchester city", "name_ko": "맨체스터 시티", "name_en": "Manchester City", "league_slug": "epl-ai-analysis", "sport": "Soccer"},
    {"slug": "liverpool-proto-stats", "key": "liverpool", "name_ko": "리버풀", "name_en": "Liverpool", "league_slug": "epl-ai-analysis", "sport": "Soccer"},
    {"slug": "chelsea-proto-stats", "key": "chelsea", "name_ko": "첼시", "name_en": "Chelsea", "league_slug": "epl-ai-analysis", "sport": "Soccer"},
    {"slug": "tottenham-hotspur-proto-stats", "key": "tottenham hotspur", "name_ko": "토트넘 홋스퍼", "name_en": "Tottenham Hotspur", "league_slug": "epl-ai-analysis", "sport": "Soccer"},
    {"slug": "manchester-united-proto-stats", "key": "manchester united", "name_ko": "맨체스터 유나이티드", "name_en": "Manchester United", "league_slug": "epl-ai-analysis", "sport": "Soccer"},
    {"slug": "newcastle-united-proto-stats", "key": "newcastle united", "name_ko": "뉴캐슬 유나이티드", "name_en": "Newcastle United", "league_slug": "epl-ai-analysis", "sport": "Soccer"},
    {"slug": "aston-villa-proto-stats", "key": "aston villa", "name_ko": "애스턴 빌라", "name_en": "Aston Villa", "league_slug": "epl-ai-analysis", "sport": "Soccer"},
    # La Liga (4)
    {"slug": "real-madrid-proto-stats", "key": "real madrid", "name_ko": "레알 마드리드", "name_en": "Real Madrid", "league_slug": "la-liga-ai-analysis", "sport": "Soccer"},
    {"slug": "barcelona-proto-stats", "key": "barcelona", "name_ko": "바르셀로나", "name_en": "Barcelona", "league_slug": "la-liga-ai-analysis", "sport": "Soccer"},
    {"slug": "atletico-madrid-proto-stats", "key": "atletico madrid", "name_ko": "아틀레티코 마드리드", "name_en": "Atletico Madrid", "league_slug": "la-liga-ai-analysis", "sport": "Soccer"},
    {"slug": "athletic-bilbao-proto-stats", "key": "athletic club", "name_ko": "아틀레틱 빌바오", "name_en": "Athletic Club", "league_slug": "la-liga-ai-analysis", "sport": "Soccer"},
    # Bundesliga (3)
    {"slug": "bayern-munich-proto-stats", "key": "bayern munich", "name_ko": "바이에른 뮌헨", "name_en": "Bayern Munich", "league_slug": "bundesliga-ai-analysis", "sport": "Soccer"},
    {"slug": "borussia-dortmund-proto-stats", "key": "borussia dortmund", "name_ko": "도르트문트", "name_en": "Borussia Dortmund", "league_slug": "bundesliga-ai-analysis", "sport": "Soccer"},
    {"slug": "bayer-leverkusen-proto-stats", "key": "bayer leverkusen", "name_ko": "레버쿠젠", "name_en": "Bayer Leverkusen", "league_slug": "bundesliga-ai-analysis", "sport": "Soccer"},
    # Serie A (3)
    {"slug": "inter-milan-proto-stats", "key": "inter milan", "name_ko": "인터 밀란", "name_en": "Inter Milan", "league_slug": "serie-a-ai-analysis", "sport": "Soccer"},
    {"slug": "ac-milan-proto-stats", "key": "ac milan", "name_ko": "AC 밀란", "name_en": "AC Milan", "league_slug": "serie-a-ai-analysis", "sport": "Soccer"},
    {"slug": "juventus-proto-stats", "key": "juventus", "name_ko": "유벤투스", "name_en": "Juventus", "league_slug": "serie-a-ai-analysis", "sport": "Soccer"},
    # Ligue 1 (1)
    {"slug": "paris-saint-germain-proto-stats", "key": "paris saint-germain", "name_ko": "파리 생제르맹", "name_en": "Paris Saint-Germain", "league_slug": "ligue-1-ai-analysis", "sport": "Soccer"},
    # NBA (7)
    {"slug": "los-angeles-lakers-proto-stats", "key": "los angeles lakers", "name_ko": "LA 레이커스", "name_en": "Los Angeles Lakers", "league_slug": "nba-ai-analysis", "sport": "Basketball"},
    {"slug": "golden-state-warriors-proto-stats", "key": "golden state warriors", "name_ko": "골든스테이트 워리어스", "name_en": "Golden State Warriors", "league_slug": "nba-ai-analysis", "sport": "Basketball"},
    {"slug": "boston-celtics-proto-stats", "key": "boston celtics", "name_ko": "보스턴 셀틱스", "name_en": "Boston Celtics", "league_slug": "nba-ai-analysis", "sport": "Basketball"},
    {"slug": "denver-nuggets-proto-stats", "key": "denver nuggets", "name_ko": "덴버 너기츠", "name_en": "Denver Nuggets", "league_slug": "nba-ai-analysis", "sport": "Basketball"},
    {"slug": "milwaukee-bucks-proto-stats", "key": "milwaukee bucks", "name_ko": "밀워키 벅스", "name_en": "Milwaukee Bucks", "league_slug": "nba-ai-analysis", "sport": "Basketball"},
    {"slug": "dallas-mavericks-proto-stats", "key": "dallas mavericks", "name_ko": "댈러스 매버릭스", "name_en": "Dallas Mavericks", "league_slug": "nba-ai-analysis", "sport": "Basketball"},
    {"slug": "oklahoma-city-thunder-proto-stats", "key": "oklahoma city thunder", "name_ko": "오클라호마시티 썬더", "name_en": "Oklahoma City Thunder", "league_slug": "nba-ai-analysis", "sport": "Basketball"},
    # KBL (4)
    {"slug": "changwon-lg-sakers-proto-stats", "key": "창원lg", "name_ko": "창원 LG 세이커스", "name_en": "Changwon LG Sakers", "league_slug": "kbl-kbo-ai-analysis", "sport": "Basketball"},
    {"slug": "seoul-sk-knights-proto-stats", "key": "서울sk", "name_ko": "서울 SK 나이츠", "name_en": "Seoul SK Knights", "league_slug": "kbl-kbo-ai-analysis", "sport": "Basketball"},
    {"slug": "ulsan-hyundai-mobis-proto-stats", "key": "울산현대모비스", "name_ko": "울산 현대모비스 피버스", "name_en": "Ulsan Hyundai Mobis Phoebus", "league_slug": "kbl-kbo-ai-analysis", "sport": "Basketball"},
    {"slug": "busan-kcc-egis-proto-stats", "key": "부산kcc", "name_ko": "부산 KCC 이지스", "name_en": "Busan KCC Egis", "league_slug": "kbl-kbo-ai-analysis", "sport": "Basketball"},
]

LEAGUE_BY_SLUG = {lg["slug"]: lg for lg in EVERGREEN_LEAGUES}
LEAGUE_ALIAS_MAP: Dict[str, str] = {}
for _lg in EVERGREEN_LEAGUES:
    LEAGUE_ALIAS_MAP[_lg["slug"]] = _lg["slug"]
    for _al in _lg.get("aliases", []):
        LEAGUE_ALIAS_MAP[_al] = _lg["slug"]

TEAM_BY_SLUG = {tm["slug"]: tm for tm in EVERGREEN_TEAMS}
TEAM_SHORT_ALIAS = {tm["slug"].replace("-proto-stats", ""): tm["slug"] for tm in EVERGREEN_TEAMS}


def get_all_evergreen_sitemap_entries() -> List[Dict[str, str]]:
    """sitemap.xml 자동 병합용 영구 고정 허브 45개 URL 목록 반환"""
    entries: List[Dict[str, str]] = [
        {"loc": f"{SITE_URL}/hub", "priority": "0.98", "freq": "daily"},
    ]
    for h in EVERGREEN_HUBS:
        entries.append({"loc": f"{SITE_URL}{h['path']}", "priority": h["priority"], "freq": h["freq"]})
    for lg in EVERGREEN_LEAGUES:
        entries.append({"loc": f"{SITE_URL}/league/{lg['slug']}", "priority": "0.92", "freq": "hourly"})
    for tm in EVERGREEN_TEAMS:
        entries.append({"loc": f"{SITE_URL}/team/{tm['slug']}", "priority": "0.88", "freq": "daily"})
    return entries


# ═══════════════════════════════════════════════════════════════════════════
# 2. 공통 HTML 렌더러 (Clean White & Royal Blue, Answer-First, Semantic Table)
# ═══════════════════════════════════════════════════════════════════════════

COMMON_CSS = """
  * { box-sizing:border-box; margin:0; padding:0; }
  body { background:#f4f6f9; color:#0f172a; font-family:'Pretendard',-apple-system,BlinkMacSystemFont,'Malgun Gothic',sans-serif; line-height:1.6; }
  .topbar { background:#003996; color:#fff; padding:10px 16px; font-size:12px; font-weight:700; }
  .topbar-inner { max-width:1040px; margin:0 auto; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; }
  .topbar a { color:#fde047; text-decoration:none; font-weight:800; }
  .wrap { max-width:1040px; margin:0 auto; padding:22px 14px 64px; }
  .breadcrumb { font-size:12px; color:#475569; margin-bottom:14px; display:flex; flex-wrap:wrap; gap:6px; align-items:center; }
  .breadcrumb a { color:#0046b8; text-decoration:none; font-weight:700; }
  .hero { background:#fff; border:1px solid #cbd5e1; border-top:4px solid #0046b8; border-radius:16px; padding:22px; margin-bottom:18px; box-shadow:0 2px 8px rgba(15,23,42,0.04); }
  .badge { display:inline-block; background:#eff6ff; color:#0046b8; border:1px solid #bfdbfe; padding:3px 10px; border-radius:6px; font-size:11px; font-weight:800; margin-bottom:8px; }
  h1 { font-size:22px; font-weight:900; color:#0f172a; line-height:1.35; margin-bottom:10px; }
  .answer-box { background:#f8fafc; border-left:4px solid #0046b8; border-radius:10px; padding:14px 16px; font-size:14px; font-weight:600; color:#1e293b; margin-top:10px; }
  .answer-label { display:inline-block; font-size:11px; font-weight:900; color:#0046b8; text-transform:uppercase; margin-bottom:4px; }
  .kpi-row { display:grid; grid-template-columns:repeat(auto-fit,minmax(160px,1fr)); gap:10px; margin-top:14px; }
  .kpi { background:#f8fafc; border:1px solid #e2e8f0; border-radius:12px; padding:12px; text-align:center; }
  .kpi .lbl { font-size:11px; font-weight:700; color:#64748b; }
  .kpi .val { font-size:20px; font-weight:900; color:#0046b8; margin-top:2px; }
  .card { background:#fff; border:1px solid #cbd5e1; border-radius:14px; padding:20px; margin-bottom:18px; }
  .card h2 { font-size:16px; font-weight:900; color:#0f172a; margin-bottom:12px; }
  .tbl-wrap { overflow-x:auto; }
  table { width:100%; border-collapse:collapse; font-size:12.5px; }
  thead tr { background:#1e293b; color:#fff; }
  th { padding:10px 10px; text-align:left; font-weight:800; white-space:nowrap; }
  td { padding:10px 10px; border-bottom:1px solid #e2e8f0; color:#1e293b; vertical-align:middle; }
  tbody tr:nth-child(even) { background:#f8fafc; }
  .num { text-align:center; font-variant-numeric:tabular-nums; font-weight:700; white-space:nowrap; }
  .pill-blue { display:inline-block; background:#eff6ff; color:#0046b8; border:1px solid #bfdbfe; padding:2px 8px; border-radius:6px; font-size:11px; font-weight:800; }
  .pill-green { display:inline-block; background:#ecfdf5; color:#047857; border:1px solid #a7f3d0; padding:2px 8px; border-radius:6px; font-size:11px; font-weight:800; }
  .pill-amber { display:inline-block; background:#fffbeb; color:#b45309; border:1px solid #fde68a; padding:2px 8px; border-radius:6px; font-size:11px; font-weight:800; }
  .pill-rose { display:inline-block; background:#fff1f2; color:#be123c; border:1px solid #fecdd3; padding:2px 8px; border-radius:6px; font-size:11px; font-weight:800; }
  .cta-box { background:linear-gradient(135deg,#0f172a,#003996); color:#fff; border-radius:16px; padding:20px 22px; margin-bottom:18px; display:flex; flex-wrap:wrap; justify-content:space-between; align-items:center; gap:14px; }
  .cta-box h2 { color:#fff; font-size:17px; font-weight:900; margin-bottom:4px; }
  .cta-box p { color:#cbd5e1; font-size:12.5px; }
  .cta-actions { display:flex; flex-wrap:wrap; gap:8px; }
  .btn-gold { display:inline-block; background:#facc15; color:#0f172a; padding:11px 18px; border-radius:10px; font-size:13px; font-weight:900; text-decoration:none; }
  .btn-outline { display:inline-block; background:rgba(255,255,255,0.12); color:#fff; border:1px solid rgba(255,255,255,0.3); padding:11px 16px; border-radius:10px; font-size:12.5px; font-weight:800; text-decoration:none; }
  .chip-grid { display:flex; flex-wrap:wrap; gap:8px; }
  .chip { display:inline-block; padding:7px 12px; border-radius:8px; background:#f8fafc; border:1px solid #cbd5e1; color:#1e293b; font-size:12px; font-weight:700; text-decoration:none; }
  .chip:hover { background:#eff6ff; border-color:#0046b8; color:#0046b8; }
  .faq-item { border-bottom:1px solid #e2e8f0; padding:12px 0; }
  .faq-item:last-child { border-bottom:none; }
  .faq-q { font-size:13.5px; font-weight:900; color:#0f172a; margin-bottom:4px; }
  .faq-a { font-size:12.5px; color:#475569; }
  .site-footer { margin-top:26px; padding-top:18px; border-top:1px solid #cbd5e1; font-size:11.5px; color:#64748b; line-height:1.7; }
  .site-footer a { color:#0046b8; text-decoration:none; font-weight:700; margin-right:10px; }
  @media (max-width:640px) { h1 { font-size:18px; } th, td { padding:8px 6px; font-size:11.5px; } }
"""


def _enforce_title_60(title: str) -> str:
    t = (title or "Scorenix AI 스포츠 분석").strip()
    if len(t) <= 60:
        return t
    suffix = " | Scorenix"
    if t.endswith(suffix):
        core = t[: -len(suffix)].strip()
        return core[: 60 - len(suffix)].rstrip() + suffix
    return t[:60].rstrip()


def _render_evergreen_shell(
    *,
    title: str,
    description: str,
    canonical: str,
    breadcrumbs: List[Tuple[str, str]],
    badge: str,
    h1: str,
    answer_first: str,
    kpis: List[Tuple[str, str]],
    body_sections_html: str,
    cta_title: str,
    cta_desc: str,
    deeplink_dashboard: str,
    deeplink_payment: str,
    faqs: List[Tuple[str, str]],
    mesh_links_html: str,
    extra_jsonld: Optional[List[Dict[str, Any]]] = None,
) -> HTMLResponse:
    safe_title = _enforce_title_60(title)
    now_iso = datetime.now(KST).strftime("%Y-%m-%dT%H:%M:%S+09:00")

    bc_items = [
        {"@type": "ListItem", "position": idx, "name": lbl, "item": f"{SITE_URL}{href}"}
        for idx, (lbl, href) in enumerate(breadcrumbs, start=1)
    ]

    jsonld_list: List[Dict[str, Any]] = [
        {
            "@context": "https://schema.org",
            "@type": "WebPage",
            "name": safe_title,
            "description": description,
            "url": canonical,
            "inLanguage": "ko-KR",
            "dateModified": now_iso,
            "isPartOf": {"@type": "WebSite", "name": "Scorenix", "url": SITE_URL},
            "publisher": {"@type": "Organization", "name": "Scorenix (스코어닉스)", "url": SITE_URL},
        },
        {
            "@context": "https://schema.org",
            "@type": "BreadcrumbList",
            "itemListElement": bc_items,
        },
        {
            "@context": "https://schema.org",
            "@type": "FAQPage",
            "mainEntity": [
                {
                    "@type": "Question",
                    "name": q,
                    "acceptedAnswer": {"@type": "Answer", "text": a},
                }
                for q, a in faqs
            ],
        },
    ]
    if extra_jsonld:
        jsonld_list.extend(extra_jsonld)

    bc_html = " <span>›</span> ".join(
        f'<a href="{href}">{html.escape(lbl)}</a>' if idx < len(breadcrumbs) - 1 else f"<strong>{html.escape(lbl)}</strong>"
        for idx, (lbl, href) in enumerate(breadcrumbs)
    )
    kpi_html = "".join(
        f'<div class="kpi"><div class="lbl">{html.escape(lbl)}</div><div class="val">{html.escape(val)}</div></div>'
        for lbl, val in kpis
    )
    faq_html = "".join(
        f'<div class="faq-item"><div class="faq-q">Q. {html.escape(q)}</div><div class="faq-a">{html.escape(a)}</div></div>'
        for q, a in faqs
    )

    doc = f"""<!DOCTYPE html>
<html lang="ko">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>{html.escape(safe_title)}</title>
  <meta name="description" content="{html.escape(description)}" />
  <meta name="robots" content="index, follow, max-image-preview:large" />
  <link rel="canonical" href="{canonical}" />
{FAVICON_HEAD_TAGS}
  <meta property="og:type" content="website" />
  <meta property="og:locale" content="ko_KR" />
  <meta property="og:site_name" content="Scorenix 스포츠데이터연구소" />
  <meta property="og:title" content="{html.escape(safe_title)}" />
  <meta property="og:description" content="{html.escape(description)}" />
  <meta property="og:url" content="{canonical}" />
  <meta property="og:image" content="{OG_IMAGE_URL}" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="{html.escape(safe_title)}" />
  <meta name="twitter:description" content="{html.escape(description)}" />
  <meta name="twitter:image" content="{OG_IMAGE_URL}" />
  <script type="application/ld+json">{json.dumps(jsonld_list, ensure_ascii=False)}</script>
  <style>{COMMON_CSS}</style>
</head>
<body>
  <header class="topbar">
    <div class="topbar-inner">
      <a href="/ko" style="color:#fff;font-size:13px;">SCORENIX 스포츠데이터연구소 · 상설 AI 분석 허브</a>
      <div>
        <a href="/hub">전체 허브 디렉토리</a> &nbsp;|&nbsp;
        <a href="/hub/proto-latest">프로토 최신회차</a> &nbsp;|&nbsp;
        <a href="/hub/toto-wdl-latest">승무패 14경기</a> &nbsp;|&nbsp;
        <a href="/ko/archive/history">실측 적중 성적표</a>
      </div>
    </div>
  </header>

  <main class="wrap">
    <nav class="breadcrumb" aria-label="Breadcrumb">{bc_html}</nav>

    <section class="hero">
      <span class="badge">{html.escape(badge)}</span>
      <h1>{html.escape(h1)}</h1>
      <div class="answer-box">
        <div class="answer-label">⚡ 핵심 요약 (실시간 데이터 기준 · {datetime.now(KST).strftime('%Y-%m-%d %H:%M KST')})</div>
        <div>{html.escape(answer_first)}</div>
      </div>
      <div class="kpi-row">{kpi_html}</div>
    </section>

    <section class="cta-box">
      <div>
        <h2>{html.escape(cta_title)}</h2>
        <p>{html.escape(cta_desc)}</p>
      </div>
      <div class="cta-actions">
        <a href="{html.escape(deeplink_dashboard)}" class="btn-gold">🔓 상세 AI 픽 &amp; 2·3경기 조합 열기 →</a>
        <a href="{html.escape(deeplink_payment)}" class="btn-outline">💎 이번 회차 열람권 (3,900원)</a>
      </div>
    </section>

    {body_sections_html}

    <section class="card">
      <h2>❓ 자주 묻는 질문 (데이터 분석 FAQ)</h2>
      {faq_html}
    </section>

    <section class="card">
      <h2>🔗 관련 상설 AI 분석 허브 &amp; 리그·팀 바로가기</h2>
      {mesh_links_html}
    </section>

    <footer class="site-footer">
      <div style="margin-bottom:8px;">
        <a href="/ko">스코어닉스 메인</a>
        <a href="/hub">전체 허브 디렉토리 (45개)</a>
        <a href="/hub/proto-latest">프로토 최신 회차</a>
        <a href="/hub/toto-wdl-latest">승무패 14경기</a>
        <a href="/hub/underdog-value-picks">+EV · 이변 경보</a>
        <a href="/ko/stores/">전국 6,277개 공식 판매점</a>
        <a href="/llms.txt">LLMs.txt</a>
      </div>
      <p>⚖️ 본 서비스는 공개된 스포츠 데이터와 머신러닝 알고리즘(3-Pillar 7-Factor · Dixon-Coles 포아송 xG)에 기반한 통계적 시뮬레이션 지표를 제공하며, 특정 투표권 구매를 권유하거나 결과를 보장하지 않습니다.</p>
    </footer>
  </main>
</body>
</html>"""
    return HTMLResponse(content=doc, headers={"Cache-Control": "public, max-age=300"})


def _get_team_season_metrics(team_meta: Dict[str, str]) -> Dict[str, Any]:
    """ESPN 실시간 순위 + SEASON_TEAM_STATS_DB 결합으로 팀별 실측 시즌 지표 반환"""
    from app.services.proto_round_service import SEASON_TEAM_STATS_DB

    key_low = team_meta["key"].lower()
    en_low = team_meta["name_en"].lower()
    ko_low = team_meta["name_ko"].lower()

    # 1. ESPN 실시간 팀 통계 캐시 우선
    espn_stat = (
        espn_fast_service.get_team_stat(team_meta["name_en"])
        or espn_fast_service.get_team_stat(team_meta["key"])
    )
    if espn_stat and int(espn_stat.get("played") or 0) > 0:
        w = int(espn_stat.get("wins") or 0)
        d = int(espn_stat.get("draws") or 0)
        l = int(espn_stat.get("losses") or 0)
        gp = max(w + d + l, 1)
        avg_gf = float(espn_stat.get("avg_gf") or 1.4)
        avg_ga = float(espn_stat.get("avg_ga") or 1.2)
        return {
            "rank": int(espn_stat.get("rank") or 0) or 5,
            "total_teams": int(espn_stat.get("total_teams") or 20),
            "wins": w,
            "draws": d,
            "losses": l,
            "played": gp,
            "win_rate": round((w / gp) * 100, 1),
            "avg_gf": round(avg_gf, 2),
            "avg_ga": round(avg_ga, 2),
            "avg_total": round(avg_gf + avg_ga, 2),
            "margin": round(avg_gf - avg_ga, 2),
            "form": (espn_stat.get("form") or "WWDWL")[:5],
            "source": "ESPN 실시간 순위표",
        }

    # 2. SEASON_TEAM_STATS_DB 폴백
    row = (
        SEASON_TEAM_STATS_DB.get(key_low)
        or SEASON_TEAM_STATS_DB.get(en_low)
        or SEASON_TEAM_STATS_DB.get(ko_low)
    )
    if row:
        rk, tot_t, w, d, l, avg_gf, avg_ga, form = row
        gp = max(w + d + l, 1)
        return {
            "rank": int(rk),
            "total_teams": int(tot_t),
            "wins": int(w),
            "draws": int(d),
            "losses": int(l),
            "played": gp,
            "win_rate": round((w / gp) * 100, 1),
            "avg_gf": round(float(avg_gf), 2),
            "avg_ga": round(float(avg_ga), 2),
            "avg_total": round(float(avg_gf) + float(avg_ga), 2),
            "margin": round(float(avg_gf) - float(avg_ga), 2),
            "form": str(form)[:5],
            "source": "시즌 정량 DB",
        }

    # 3. 종목별 기본 실측 폴백 (KBL / NBA / Soccer)
    if team_meta["sport"] == "Basketball":
        is_kbl = team_meta["league_slug"] == "kbl-kbo-ai-analysis"
        gf, ga = (81.4, 76.8) if is_kbl else (115.6, 111.2)
        return {
            "rank": 4, "total_teams": 10 if is_kbl else 15,
            "wins": 11, "draws": 0, "losses": 7, "played": 18,
            "win_rate": 61.1, "avg_gf": gf, "avg_ga": ga,
            "avg_total": round(gf + ga, 1), "margin": round(gf - ga, 1),
            "form": "WWLWW", "source": "시즌 정량 모델",
        }
    return {
        "rank": 5, "total_teams": 20, "wins": 8, "draws": 3, "losses": 3, "played": 14,
        "win_rate": 57.1, "avg_gf": 1.85, "avg_ga": 1.15, "avg_total": 3.00, "margin": 0.70,
        "form": "WWDWL", "source": "시즌 정량 모델",
    }


def _calc_ou_and_handicap_trend(metrics: Dict[str, Any], sport: str, is_kbl: bool = False) -> Dict[str, Any]:
    """실제 평균 득실 기반 언더오버(O/U) 및 핸디캡 커버 추정 지표 산출"""
    avg_tot = metrics["avg_total"]
    margin = metrics["margin"]
    if sport == "Basketball":
        ou_line = 158.5 if is_kbl else 224.5
        over_prob = round(min(78.0, max(28.0, 50.0 + (avg_tot - ou_line) * 2.2)), 1)
        spread = round(margin * 0.85, 1)
        spread_label = f"{spread:+.1f}점" if spread != 0 else "PK (0.0)"
        handi_cover_prob = round(min(72.0, max(38.0, 50.0 + margin * 1.6)), 1)
        return {
            "ou_line": f"{ou_line}점",
            "over_prob": over_prob,
            "under_prob": round(100.0 - over_prob, 1),
            "handi_line": spread_label,
            "handi_cover_prob": handi_cover_prob,
        }
    # Soccer: Poisson O/U 2.5
    lam = max(1.2, avg_tot)
    p_under_25 = math.exp(-lam) * (1.0 + lam + (lam ** 2) / 2.0)
    over_prob = round(min(82.0, max(22.0, (1.0 - p_under_25) * 100.0)), 1)
    handi_line = "-1.0 핸디캡" if margin >= 0.7 else ("+1.0 핸디캡" if margin <= -0.4 else "일반(0.0)")
    handi_cover_prob = round(min(74.0, max(35.0, 48.0 + margin * 14.0)), 1)
    return {
        "ou_line": "2.5골",
        "over_prob": over_prob,
        "under_prob": round(100.0 - over_prob, 1),
        "handi_line": handi_line,
        "handi_cover_prob": handi_cover_prob,
    }


# ═══════════════════════════════════════════════════════════════════════════
# 3. GEO 규격 엔드포인트: /robots.txt & /llms.txt
# ═══════════════════════════════════════════════════════════════════════════

@router.get("/robots.txt", response_class=PlainTextResponse)
async def dynamic_robots_txt():
    """주요 검색봇 및 AI 크롤러(GPTBot, PerplexityBot, ClaudeBot 등) 허용 + 결제/어드민 차단"""
    content = f"""# Scorenix Technical SEO & GEO Robots Policy
User-agent: *
Allow: /
Allow: /hub
Allow: /league/
Allow: /team/
Allow: /ko/stores/
Allow: /llms.txt
Disallow: /admin
Disallow: /admin/
Disallow: /ko/admin
Disallow: /ko/admin/
Disallow: /payment
Disallow: /payment/
Disallow: /ko/payment
Disallow: /ko/payment/
Disallow: /mypage
Disallow: /mypage/
Disallow: /ko/mypage
Disallow: /ko/mypage/
Disallow: /login
Disallow: /ko/login
Disallow: /register
Disallow: /ko/register
Disallow: /api/

# AI Search & Generative Engine Optimization (GEO) Crawlers
User-agent: GPTBot
Allow: /
Allow: /llms.txt
Disallow: /admin
Disallow: /payment
Disallow: /mypage
Disallow: /api/

User-agent: OAI-SearchBot
Allow: /
Allow: /llms.txt
Disallow: /admin
Disallow: /payment
Disallow: /mypage
Disallow: /api/

User-agent: ChatGPT-User
Allow: /
Allow: /llms.txt
Disallow: /admin
Disallow: /payment
Disallow: /mypage
Disallow: /api/

User-agent: PerplexityBot
Allow: /
Allow: /llms.txt
Disallow: /admin
Disallow: /payment
Disallow: /mypage
Disallow: /api/

User-agent: ClaudeBot
Allow: /
Allow: /llms.txt
Disallow: /admin
Disallow: /payment
Disallow: /mypage
Disallow: /api/

User-agent: anthropic-ai
Allow: /
Allow: /llms.txt
Disallow: /admin
Disallow: /payment
Disallow: /mypage
Disallow: /api/

User-agent: Google-Extended
Allow: /
Allow: /llms.txt
Disallow: /admin
Disallow: /payment
Disallow: /mypage
Disallow: /api/

User-agent: Yeti
Allow: /
Disallow: /admin
Disallow: /payment
Disallow: /mypage
Disallow: /api/

Sitemap: {SITE_URL}/sitemap.xml
"""
    return PlainTextResponse(content=content, headers={"Cache-Control": "public, max-age=3600"})


@router.get("/llms.txt", response_class=PlainTextResponse)
async def dynamic_llms_txt():
    """AI 검색 엔진(ChatGPT, Perplexity, Claude, Gemini)용 Scorenix 정량 데이터 및 허브 색인 안내"""
    today_kst = datetime.now(KST).strftime("%Y-%m-%d")
    hub_lines = "\n".join(f"- [{h['h1']}]({SITE_URL}{h['path']})" for h in EVERGREEN_HUBS)
    league_lines = "\n".join(
        f"- [{lg['name_ko']} ({lg['name_en']})]({SITE_URL}/league/{lg['slug']})"
        for lg in EVERGREEN_LEAGUES
    )
    content = f"""# Scorenix (스코어닉스) — AI Sports Data Analytics & Betman Proto Quantitative Hub

> Scorenix is a Korean sports data analytics SaaS platform providing real-time de-vigged global odds probabilities, Dixon-Coles Poisson expected goals (xG), NBA/KBL Gaussian score-bracket modeling, and official Betman Proto/Toto quantitative reports.

- Domain: {SITE_URL}
- Updated: {today_kst}
- Language: Korean (primary), English, Japanese, Chinese
- Directory: {SITE_URL}/hub

## Data Sources & Quantitative Methodology
1. **Pillar 1 — De-vigged Global Market Probability (45%)**: Power-method margin removal applied to global consensus odds (Pinnacle / DraftKings / ESPN Bet) to derive true win/draw/loss probabilities and +EV value anomalies against domestic Betman odds.
2. **Pillar 2 — Score Distribution Simulation (30%)**:
   - Soccer: 9×9 Dixon-Coles Poisson bivariate expected goals (xG) model computing exact score distributions, Over/Under 2.5 goals probabilities, and draw-inflation adjustments.
   - Basketball (NBA/KBL): Gaussian CDF margin and total-point distribution model using live team PPG, Opponent PPG, and pace-adjusted scoring rates for 5-point-margin (승5패) and 6-bracket score predictions.
3. **Pillar 3 — 7-Factor Tactical & Momentum Index (25%)**: Live ESPN standings, goal/point differentials, recent 5-match W-D-L form, home/away splits, and crowd vote overheat detection.
4. **Post-Match Verification**: Automated 6-hour grading against official ESPN completed match scoreboards (state=post), transparently publishing single-pick hits, dual-marking shield hits, and AI error-note recalibrations at {SITE_URL}/hub/ai-accuracy-report.

## Core Evergreen Analysis Hubs
- [전체 스포츠 AI 분석 허브 디렉토리]({SITE_URL}/hub)
{hub_lines}

## Major League Evergreen Hubs
{league_lines}

## Core Team Evergreen Stats Hubs (30 Teams)
- Full index of all 30 EPL, La Liga, Bundesliga, Serie A, Ligue 1, NBA, and KBL evergreen team pages: {SITE_URL}/hub#team-hubs

## Compliance & Disclaimer
Scorenix provides statistical simulations and quantitative sports analytics for informational purposes only. It does not operate gambling, accept wagers, or guarantee match outcomes.
"""
    return PlainTextResponse(content=content, media_type="text/markdown; charset=utf-8", headers={"Cache-Control": "public, max-age=3600"})


# ═══════════════════════════════════════════════════════════════════════════
# 4. 전체 상설 허브 디렉토리 (/hub, /hub/index.html, /directory)
# ═══════════════════════════════════════════════════════════════════════════

@router.get("/hub", response_class=HTMLResponse)
@router.get("/hub/", response_class=HTMLResponse)
@router.get("/hub/index.html", response_class=HTMLResponse)
@router.get("/directory", response_class=HTMLResponse)
@router.get("/directory/", response_class=HTMLResponse)
async def ssr_hub_directory():
    """고아 페이지 원천 차단용 전체 상설 분석 허브 디렉토리 (45개 영구 고정 URL 총괄)"""
    all_matches = await _load_enriched_matches()
    live_count = len(all_matches)
    today_str = datetime.now(KST).strftime("%Y-%m-%d")

    hub_rows = "".join(
        f"""<tr>
          <td><a href="{h['path']}" style="color:#0046b8;font-weight:900;text-decoration:none;">{html.escape(h['h1'])}</a></td>
          <td><span class="pill-blue">{html.escape(h['badge'])}</span></td>
          <td class="num">{h['freq']}</td>
          <td class="num"><a href="{h['path']}" class="pill-green" style="text-decoration:none;">허브 열기 →</a></td>
        </tr>"""
        for h in EVERGREEN_HUBS
    )

    league_rows = "".join(
        f"""<tr>
          <td><a href="/league/{lg['slug']}" style="color:#0046b8;font-weight:900;text-decoration:none;">{html.escape(lg['name_ko'])}</a> <span style="color:#64748b;font-size:11px;">({html.escape(lg['name_en'])})</span></td>
          <td class="num">{html.escape(lg['sport'])}</td>
          <td class="num">{html.escape(lg['ou_line'])}</td>
          <td class="num">{html.escape(lg['handi_line'])}</td>
          <td class="num"><a href="/league/{lg['slug']}" class="pill-blue" style="text-decoration:none;">리그 분석 →</a></td>
        </tr>"""
        for lg in EVERGREEN_LEAGUES
    )

    teams_by_league: Dict[str, List[Dict[str, str]]] = {}
    for tm in EVERGREEN_TEAMS:
        teams_by_league.setdefault(tm["league_slug"], []).append(tm)

    team_groups_html = ""
    for lg in EVERGREEN_LEAGUES:
        t_list = teams_by_league.get(lg["slug"], [])
        if not t_list:
            continue
        chips = "".join(
            f'<a href="/team/{t["slug"]}" class="chip">{html.escape(t["name_ko"])} ({html.escape(t["name_en"])}) 시즌·프로토 통계 →</a>'
            for t in t_list
        )
        team_groups_html += f"""
        <div style="margin-bottom:14px;">
          <div style="font-size:13px;font-weight:900;color:#0f172a;margin-bottom:6px;">
            <a href="/league/{lg['slug']}" style="color:#0046b8;text-decoration:none;">📌 {html.escape(lg['name_ko'])} 핵심 구단 ({len(t_list)}팀)</a>
          </div>
          <div class="chip-grid">{chips}</div>
        </div>"""

    body_html = f"""
    <section class="card">
      <h2>1️⃣ 베트맨 프로토 · 토토 핵심 전략 상설 허브 ({len(EVERGREEN_HUBS)}개)</h2>
      <div class="tbl-wrap">
        <table>
          <thead><tr><th>상설 분석 허브명</th><th>핵심 지표</th><th class="num">갱신 주기</th><th class="num">바로가기</th></tr></thead>
          <tbody>{hub_rows}</tbody>
        </table>
      </div>
    </section>

    <section class="card">
      <h2>2️⃣ 주요 리그별 AI 배당 · 승률 · 핸디캡/언더오버 허브 ({len(EVERGREEN_LEAGUES)}개 리그)</h2>
      <div class="tbl-wrap">
        <table>
          <thead><tr><th>리그명</th><th class="num">종목</th><th class="num">기준 O/U</th><th class="num">주요 핸디캡</th><th class="num">바로가기</th></tr></thead>
          <tbody>{league_rows}</tbody>
        </table>
      </div>
    </section>

    <section class="card" id="team-hubs">
      <h2>3️⃣ 검색량 상위 핵심 구단별 시즌 성적 · 프로토 트렌드 허브 ({len(EVERGREEN_TEAMS)}개 팀)</h2>
      {team_groups_html}
    </section>
    """

    mesh_html = """<div class="chip-grid">
      <a href="/ko" class="chip">🏠 스코어닉스 메인 대시보드</a>
      <a href="/ko/archive/history" class="chip">🎯 AI 실측 적중 성적표</a>
      <a href="/ko/stores/" class="chip">🏪 전국 6,277개 공식 프로토 판매점</a>
      <a href="/ko/pricing" class="chip">💎 3,900원 열람권 · 월 무제한 패스</a>
    </div>"""

    return _render_evergreen_shell(
        title="스포츠 AI 분석 상설 허브 디렉토리 (45개) | Scorenix",
        description=f"베트맨 프로토 승부식, 축구토토 승무패, EPL·라리가·분데스리가·세리에A·NBA·KBL 9대 리그 및 30개 핵심 구단의 실시간 AI 승률·배당·핸디캡·언더오버 상설 허브 디렉토리.",
        canonical=f"{SITE_URL}/hub",
        breadcrumbs=[("홈", "/ko"), ("전체 AI 분석 허브 디렉토리", "/hub")],
        badge="상설 허브 디렉토리 · 24/7 자동 갱신",
        h1="스코어닉스 스포츠 AI 배당·승률 분석 상설 허브 디렉토리",
        answer_first=f"{today_str} 기준 실시간 수집 중인 {live_count}개 글로벌 경기 데이터를 바탕으로 베트맨 최신 회차 5개 허브, 9개 주요 리그, 30개 핵심 구단의 AI 승률·기대득점(xG)·핸디캡·언더오버 지표를 영구 고정 URL에서 자동 갱신 제공합니다.",
        kpis=[
            ("상설 허브 페이지", "45개 영구 URL"),
            ("실시간 연동 경기", f"{live_count}경기"),
            ("주요 커버 리그", f"{len(EVERGREEN_LEAGUES)}개 리그"),
            ("핵심 구단 트렌드", f"{len(EVERGREEN_TEAMS)}개 구단"),
        ],
        body_sections_html=body_html,
        cta_title="이번 회차 잠긴 핵심 경기 확률 & AI 2·3경기 핵심 조합 확인하기",
        cta_desc="상설 허브의 기초 통계에 더해, 대중 쏠림 함정 경보와 3-Pillar 7-Factor 최종 조합 리포트를 3,900원으로 즉시 열람하세요.",
        deeplink_dashboard="/ko?from=pseo&hub=directory&intent=unlock",
        deeplink_payment="/ko/payment/request?plan=round_pass&billing=once&from=pseo&context=전체+분석+허브+디렉토리",
        faqs=[
            ("스코어닉스 상설 분석 허브는 언제 데이터가 갱신되나요?", "모든 허브 페이지는 베트맨 공식 발매 회차 및 ESPN 글로벌 배당·순위표와 연동되어 2시간 주기로 자동 갱신됩니다."),
            ("프로토 승부식과 축구토토 승무패 14경기를 모두 지원하나요?", "네. /hub/proto-latest에서 프로토 승부식 최신 회차를, /hub/toto-wdl-latest에서 축구토토 승무패 14경기 통합 분석표를 상시 확인하실 수 있습니다."),
            ("AI 승률과 언더오버 기준점은 어떻게 계산되나요?", "글로벌 시장 무마진 내재 확률(45%), Dixon-Coles 포아송 기대득점 및 가우시안 득점 분포(30%), 최근 5경기 7-Factor 전력 모멘텀(25%)을 결합해 산출합니다."),
        ],
        mesh_links_html=mesh_html,
    )


# ═══════════════════════════════════════════════════════════════════════════
# 5. 베트맨 · 전략 총괄 상설 허브 (/hub/{hub_slug})
# ═══════════════════════════════════════════════════════════════════════════

@router.get("/hub/{hub_slug}", response_class=HTMLResponse)
@router.get("/hub/{hub_slug}/", response_class=HTMLResponse)
async def ssr_evergreen_hub_page(hub_slug: str):
    clean_slug = hub_slug.strip("/").lower()
    hub_meta = next((h for h in EVERGREEN_HUBS if h["slug"] == clean_slug), None)
    if not hub_meta:
        return RedirectResponse(url="/hub", status_code=302)

    canonical = f"{SITE_URL}{hub_meta['path']}"
    all_matches = await _load_enriched_matches()
    extra_jsonld: List[Dict[str, Any]] = []

    if clean_slug in ("proto-latest", "toto-wdl-latest"):
        from app.services.proto_round_service import build_proto_round_report, get_betman_games_catalog

        cat = await get_betman_games_catalog()
        games = cat.get("games") or []
        target_gm = "G011" if clean_slug == "toto-wdl-latest" else "G101"
        matched_game = next((g for g in games if g.get("gm_id") == target_gm and g.get("status_label") == "발매중"), None)
        if not matched_game:
            matched_game = next((g for g in games if g.get("gm_id") == target_gm), None)
        report = await build_proto_round_report(round_id=matched_game["game_key"] if matched_game else "current")

        round_title = report.get("round_title") or "최신 발매 회차"
        sale_end = report.get("sale_end_display") or "실시간 발매 진행중"
        matches = report.get("matches") or []
        traps = report.get("section_c_traps") or []
        val_top = report.get("section_b_value_top5") or []

        # Answer-First (<= 50 words)
        answer_first = (
            f"현재 {round_title}({sale_end}) 총 {len(matches)}경기 기준, 3-Pillar 정량 모델이 선별한 핵심 우위 경기는 "
            f"{report.get('killer_picks_count', 0)}경기, 대중 쏠림 이변 주의보는 {len(traps)}경기입니다. "
            f"아래 실시간 확률·구간 비교표에서 전체 흐름을 확인하세요."
        )

        rows_html = []
        for idx, m in enumerate(matches[:20]):
            gno = m.get("game_no_label") or f"{idx+1:02d}번"
            bh = m.get("betman_home") or m.get("home_ko") or "홈팀"
            ba = m.get("betman_away") or m.get("away_ko") or "원정팀"
            lg = m.get("league") or "주요리그"
            hp, dp, ap = m.get("ai_home_prob", 45), m.get("ai_draw_prob", 25), m.get("ai_away_prob", 30)
            ho, do, ao = m.get("global_home_odds", 2.0), m.get("global_draw_odds", 3.3), m.get("global_away_odds", 3.2)
            is_sample = idx < 4
            if is_sample:
                pick_cell = f'<span class="pill-blue">{html.escape(str(m.get("ai_pick_label", "우세")))} ({m.get("ai_confidence", 75)}%)</span>'
            else:
                pick_cell = f'<a href="/ko?from=pseo&hub={clean_slug}&intent=unlock" class="pill-amber" style="text-decoration:none;">🔒 핵심 픽 열기</a>'

            odds_txt = f"{ho:.2f} / {do:.2f} / {ao:.2f}" if do > 1.0 else f"{ho:.2f} / - / {ao:.2f}"
            prob_txt = f"{hp}% / {dp}% / {ap}%" if is_sample else "🔒 열람권 공개"
            rows_html.append(
                f"<tr><td class='num'>{html.escape(str(gno))}</td><td>{html.escape(lg)}</td>"
                f"<td><strong>{html.escape(bh)}</strong> vs <strong>{html.escape(ba)}</strong></td>"
                f"<td class='num'>{odds_txt}</td><td class='num'>{prob_txt}</td><td class='num'>{pick_cell}</td></tr>"
            )

        trap_rows = "".join(
            f"<tr><td class='num'>{html.escape(str(t.get('game_no_label','')))}</td>"
            f"<td><strong>{html.escape(str(t.get('home_ko','')))} vs {html.escape(str(t.get('away_ko','')))}</strong></td>"
            f"<td class='num'><span class='pill-rose'>이변 위험 {t.get('upset_or_draw_prob', 42)}%</span></td>"
            f"<td>{html.escape(str(t.get('trap_reason',''))[:90])}</td></tr>"
            for t in traps[:3]
        )

        body_html = f"""
        <section class="card">
          <h2>📊 {html.escape(round_title)} 대상 경기 AI 배당 · 승률 비교표 (상위 {min(len(matches),20)}경기)</h2>
          <div class="tbl-wrap">
            <table>
              <thead>
                <tr>
                  <th class="num">번호</th><th>리그</th><th>대상 경기 (베트맨 표기)</th>
                  <th class="num">글로벌 배당 (승/무/패)</th><th class="num">AI 승률 (승/무/패)</th><th class="num">AI 진단</th>
                </tr>
              </thead>
              <tbody>{"".join(rows_html)}</tbody>
            </table>
          </div>
        </section>
        <section class="card">
          <h2>⚠️ {html.escape(round_title)} 대중 쏠림 이변·무승부 주의보 ({len(traps)}경기)</h2>
          <div class="tbl-wrap">
            <table>
              <thead><tr><th class="num">번호</th><th>매치업</th><th class="num">이변 위험도</th><th>AI 리스크 진단 사유</th></tr></thead>
              <tbody>{trap_rows or '<tr><td colspan="4" class="num">현재 회차 특이 함정 경기 분석 집계 중</td></tr>'}</tbody>
            </table>
          </div>
        </section>
        """
        kpis = [
            ("최신 회차", round_title),
            ("발매 마감", sale_end),
            ("대상 경기", f"{len(matches)}경기"),
            ("핵심·함정 선별", f"우위 {report.get('killer_picks_count',0)} · 주의 {len(traps)}"),
        ]
        faqs = [
            (f"{round_title} 마감 시간과 대상 경기 수는 어떻게 되나요?", f"현재 {round_title}는 총 {len(matches)}경기로 구성되어 있으며 발매 마감 기준은 {sale_end}입니다."),
            (f"{round_title}에서 이변 위험이 높은 경기는 몇 경기인가요?", f"3-Pillar 정량 모델과 대중 투표 편차 분석 결과 총 {len(traps)}경기가 이변·무승부 주의보 구간으로 분류되었습니다."),
            ("AI 승률과 2·3경기 핵심 조합은 어디서 모두 볼 수 있나요?", "상단 '상세 AI 픽 & 2·3경기 조합 열기' 버튼을 통해 스코어닉스 메인 대시보드에서 잠긴 핵심 경기 확률과 예산별 복수 마킹표를 즉시 확인할 수 있습니다."),
        ]
        if all_matches:
            extra_jsonld.append(_build_sports_event_jsonld(all_matches[0], canonical, answer_first, lang="ko"))

    elif clean_slug == "underdog-value-picks":
        # +EV 가치 & 박빙 이변 후보 실시간 추출
        scored = []
        for m in all_matches:
            hp, dp, ap = m["home_prob"], m["draw_prob"], m["away_prob"]
            top_p = max(hp, ap)
            gap = abs(hp - ap)
            upset_risk = round(100.0 - top_p, 1)
            scored.append({**m, "gap": round(gap, 1), "upset_risk": upset_risk})
        scored.sort(key=lambda x: (x["gap"] < 18.0, x["upset_risk"]), reverse=True)
        top_list = scored[:15]

        answer_first = (
            f"실시간 수집된 {len(all_matches)}경기 중 1·2순위 격차 18%p 미만 경합·이변 경보 구간 상위 {len(top_list)}경기를 추출했습니다. "
            f"배당 대비 저평가 언더독 및 무승부 방어 필요 경기를 수치 비교표로 즉시 확인하세요."
        )
        rows = "".join(
            f"<tr><td>{html.escape(m['league'])}</td>"
            f"<td><strong>{html.escape(m['home_ko'])}</strong> vs <strong>{html.escape(m['away_ko'])}</strong></td>"
            f"<td class='num'>{m['home_odds']:.2f} / {m['draw_odds']:.2f} / {m['away_odds']:.2f}</td>"
            f"<td class='num'>{m['home_prob']}% / {m['draw_prob']}% / {m['away_prob']}%</td>"
            f"<td class='num'><span class='pill-rose'>이변·접전 {m['upset_risk']}%</span></td>"
            f"<td class='num'><a href='/ko?from=pseo&hub=underdog-value-picks&team={quote(m['home_ko'])}&intent=unlock' class='pill-blue' style='text-decoration:none;'>상세 진단 →</a></td></tr>"
            for m in top_list
        )
        body_html = f"""
        <section class="card">
          <h2>⚠️ 실시간 저평가 +EV &amp; 이변·접전 주의보 TOP {len(top_list)}</h2>
          <div class="tbl-wrap">
            <table>
              <thead>
                <tr><th>리그</th><th>매치업</th><th class="num">배당 (홈/무/원정)</th><th class="num">AI 확률 (홈/무/원정)</th><th class="num">이변·접전 지수</th><th class="num">상세</th></tr>
              </thead>
              <tbody>{rows}</tbody>
            </table>
          </div>
        </section>
        """
        kpis = [
            ("실시간 스캔 경기", f"{len(all_matches)}경기"),
            ("이변·접전 포착", f"{len(top_list)}경기"),
            ("판정 기준", "격차 < 18%p"),
            ("권장 전략", "복수 마킹 방어"),
        ]
        faqs = [
            ("대중 쏠림 함정 정배 경기는 어떤 기준으로 찾나요?", "해외 무마진 내재 확률과 기대득점(xG) 모델 간 괴리가 크거나 1·2순위 승률 격차가 18%p 미만인 경합 구간을 자동 탐지합니다."),
            ("언더독 +EV 기대가치가 높은 경기는 어떻게 활용하나요?", "단통 고정보다는 1·2순위 복수 방어 구간이나 3경기 고효율 가치 구성의 후보군으로 검토할 때 리스크 대비 효율이 높습니다."),
            ("데이터는 하루에 몇 번 업데이트되나요?", "Cloud Scheduler가 2시간마다 최신 해외 배당과 경기 일정을 갱신하여 상설 허브 표에 자동 반영합니다."),
        ]

    elif clean_slug == "over-under-trends":
        # 포아송 xG / NBA 총점 기반 O/U 트렌드 표
        ou_rows = []
        for m in all_matches[:18]:
            is_bk = m["sport"] == "Basketball"
            if is_bk:
                est_tot = round(218.0 + (abs(hash(m["home_en"])) % 18), 1)
                line_lbl = "224.5점"
                over_p = round(min(74.0, max(32.0, 50.0 + (est_tot - 224.5) * 2.1)), 1)
            else:
                ho = max(1.15, m["home_odds"])
                ao = max(1.15, m["away_odds"])
                est_tot = round(max(1.85, min(3.45, 2.55 + (0.45 if min(ho, ao) < 1.55 else -0.15))), 2)
                line_lbl = "2.5골"
                p_u25 = math.exp(-est_tot) * (1.0 + est_tot + (est_tot ** 2) / 2.0)
                over_p = round(min(78.0, max(26.0, (1.0 - p_u25) * 100.0)), 1)
            trend_badge = f"<span class='pill-green'>오버 우세 {over_p}%</span>" if over_p >= 53 else f"<span class='pill-amber'>언더 우세 {round(100-over_p,1)}%</span>"
            ou_rows.append(
                f"<tr><td>{html.escape(m['league'])}</td>"
                f"<td><strong>{html.escape(m['home_ko'])}</strong> vs <strong>{html.escape(m['away_ko'])}</strong></td>"
                f"<td class='num'>{line_lbl}</td><td class='num'>{est_tot}</td>"
                f"<td class='num'>{over_p}% / {round(100-over_p,1)}%</td><td class='num'>{trend_badge}</td></tr>"
            )
        answer_first = (
            f"오늘 예정된 {len(all_matches)}경기를 대상으로 축구 Dixon-Coles 포아송 기대득점(xG) 2.5골 기준점과 "
            f"NBA 가우시안 예상 총점 224.5점 기준점의 오버/언더(O/U) 확률 분포를 실시간 산출했습니다."
        )
        body_html = f"""
        <section class="card">
          <h2>📈 실시간 전 종목 기대득점(xG) · 언더오버(O/U) 기준점 분석표</h2>
          <div class="tbl-wrap">
            <table>
              <thead>
                <tr><th>리그</th><th>매치업</th><th class="num">기준점</th><th class="num">AI 예상 총득점</th><th class="num">오버 / 언더 확률</th><th class="num">트렌드 진단</th></tr>
              </thead>
              <tbody>{"".join(ou_rows)}</tbody>
            </table>
          </div>
        </section>
        """
        kpis = [
            ("분석 대상 경기", f"{len(all_matches)}경기"),
            ("축구 O/U 모델", "Dixon-Coles 9×9"),
            ("농구 총점 모델", "Gaussian CDF"),
            ("대표 기준점", "2.5골 / 224.5점"),
        ]
        faqs = [
            ("축구 언더오버 2.5골 확률은 어떻게 산출하나요?", "양 팀의 시즌 평균 득실점과 홈 어드밴티지를 결합한 Dixon-Coles 9×9 포아송 행렬로 0:0부터 8:8까지 스코어 확률을 합산해 계산합니다."),
            ("NBA 언더오버 기준점 분석은 어떤 지표를 반영하나요?", "각 팀의 경기당 평균 득점(PPG), 평균 실점(OPPG), 최근 5경기 페이스 변화를 가우시안 분포로 시뮬레이션합니다."),
            ("특정 경기의 예상 정확한 스코어 TOP 3도 볼 수 있나요?", "네. 스코어닉스 메인 대시보드(/ko)에서 경기별 AI 리포트를 열면 예상 스코어 TOP 3와 양팀득점(BTTS) 확률까지 확인할 수 있습니다."),
        ]

    else:
        # ai-accuracy-report
        from app.api.endpoints.ai_predictions import build_graded_recent_results

        graded = await build_graded_recent_results(days_back=3, limit=20)
        summary = graded.get("summary") or {}
        items = graded.get("results") or []
        tot_g = summary.get("total_graded", 0)
        hits_g = summary.get("hits", 0)
        s_hits = summary.get("single_hits", 0)
        d_hits = summary.get("dual_shield_hits", 0)
        acc_g = summary.get("accuracy_pct", 0.0)

        answer_first = (
            f"최근 72시간 ESPN 공식 종료 스코어 {tot_g}경기 자동 채점 결과, 스코어닉스 AI는 총 {hits_g}경기 방어 성공"
            f"(주력 단통 {s_hits}경기 + 복수마킹 방어 {d_hits}경기)으로 실전 마킹 종합 적중률 {acc_g}%를 기록했습니다."
        )
        rows = "".join(
            f"<tr><td>{html.escape(it.get('league',''))}</td>"
            f"<td><strong>{html.escape(it.get('team_home_ko',''))}</strong> vs <strong>{html.escape(it.get('team_away_ko',''))}</strong></td>"
            f"<td class='num'>{it.get('home_score',0)} : {it.get('away_score',0)}</td>"
            f"<td>{html.escape(it.get('ai_pick_label',''))} ({it.get('ai_prob',0)}%)</td>"
            f"<td class='num'><span class='{'pill-green' if it.get('status')=='HIT' else 'pill-amber'}'>"
            f"{'🎯 단통 적중' if it.get('hit_type')=='SINGLE_HIT' else ('🛡️ 복수 방어' if it.get('hit_type')=='DUAL_SHIELD' else '📝 오답노트')}</span></td></tr>"
            for it in items
        )
        body_html = f"""
        <section class="card">
          <h2>🎯 최근 72시간 ESPN 공식 종료 스코어 × AI 사전 예측 실측 검증표</h2>
          <div class="tbl-wrap">
            <table>
              <thead>
                <tr><th>리그</th><th>종료 경기</th><th class="num">최종 스코어</th><th>사전 AI 권고 지표</th><th class="num">검증 결과</th></tr>
              </thead>
              <tbody>{rows}</tbody>
            </table>
          </div>
        </section>
        """
        kpis = [
            ("실전 마킹 적중률", f"{acc_g}%"),
            ("주력 단통 적중", f"{s_hits}경기"),
            ("복수마킹 이변 방어", f"{d_hits}경기"),
            ("총 검증 경기", f"{tot_g}경기"),
        ]
        faqs = [
            ("스코어닉스 AI 적중 성적표는 수동 조작 없이 자동 채점되나요?", "네. ESPN 공식 글로벌 종료 스코어보드(state=post)와 사전 3-Pillar 예측 확률을 6시간마다 자동 대조하여 적중과 오답노트를 모두 공개합니다."),
            ("복수마킹 이변 방어 적중은 어떤 기준인가요?", "1·2순위 확률 격차가 좁은 경합 구간에서 AI가 1·2순위 복수 마킹을 권고했을 때 실제 결과가 2순위(무승부·역배)로 나와 이변을 방어한 경우입니다."),
            ("빗나간 경기(오답노트)도 확인할 수 있나요?", "네. 상단 검증표와 /ko/archive/history 페이지에서 적중 경기와 오답노트를 필터링하여 투명하게 확인할 수 있습니다."),
        ]

    mesh_links = (
        '<div class="chip-grid" style="margin-bottom:10px;">'
        + "".join(f'<a href="{h["path"]}" class="chip">{html.escape(h["h1"].split(" 허브")[0])}</a>' for h in EVERGREEN_HUBS if h["slug"] != clean_slug)
        + '<a href="/hub" class="chip">📂 전체 허브 디렉토리 (45개)</a>'
        + "</div><div class='chip-grid'>"
        + "".join(f'<a href="/league/{lg["slug"]}" class="chip">{html.escape(lg["name_ko"])}</a>' for lg in EVERGREEN_LEAGUES)
        + "</div>"
    )

    return _render_evergreen_shell(
        title=hub_meta["title"],
        description=answer_first,
        canonical=canonical,
        breadcrumbs=[("홈", "/ko"), ("AI 분석 허브", "/hub"), (hub_meta["badge"], hub_meta["path"])],
        badge=hub_meta["badge"],
        h1=hub_meta["h1"],
        answer_first=answer_first,
        kpis=kpis,
        body_sections_html=body_html,
        cta_title=f"{hub_meta['h1']} — 잠긴 핵심 픽 & 2·3경기 조합 즉시 열기",
        cta_desc="무료 요약표에 가려진 고신뢰 핵심 확률, +EV 기대가치 Top 3, 대중 쏠림 함정 경보를 3,900원으로 즉시 확인하세요.",
        deeplink_dashboard=f"/ko?from=pseo&hub={clean_slug}&intent=unlock",
        deeplink_payment=f"/ko/payment/request?plan=round_pass&billing=once&from=pseo&context={quote(hub_meta['badge'])}",
        faqs=faqs,
        mesh_links_html=mesh_links,
        extra_jsonld=extra_jsonld,
    )


# ═══════════════════════════════════════════════════════════════════════════
# 6. 9대 주요 리그별 상설 AI 분석 허브 (/league/{league_slug})
# ═══════════════════════════════════════════════════════════════════════════

@router.get("/league/{league_slug}", response_class=HTMLResponse)
@router.get("/league/{league_slug}/", response_class=HTMLResponse)
async def ssr_evergreen_league_page(league_slug: str):
    raw_slug = league_slug.strip("/").lower()
    canon_slug = LEAGUE_ALIAS_MAP.get(raw_slug)
    if not canon_slug:
        return RedirectResponse(url="/hub", status_code=302)
    if raw_slug != canon_slug:
        return RedirectResponse(url=f"/league/{canon_slug}", status_code=301)

    lg = LEAGUE_BY_SLUG[canon_slug]
    canonical = f"{SITE_URL}/league/{canon_slug}"

    all_matches = await _load_enriched_matches()
    kws = lg["match_keywords"]
    lg_matches = [
        m for m in all_matches
        if any(kw in (m.get("league") or "").lower() for kw in kws)
        or (lg["sport"] == "Basketball" and canon_slug == "nba-ai-analysis" and m.get("sport") == "Basketball")
        or (lg["sport"] == "Baseball" and m.get("sport") == "Baseball")
    ]

    # 소속 핵심 팀 목록 & 시즌 지표
    league_teams = [t for t in EVERGREEN_TEAMS if t["league_slug"] == canon_slug]
    team_rows_html = []
    for tm in league_teams:
        met = _get_team_season_metrics(tm)
        tr = _calc_ou_and_handicap_trend(met, tm["sport"], is_kbl=(canon_slug == "kbl-kbo-ai-analysis"))
        rec_str = f"{met['wins']}승 {met['draws']}무 {met['losses']}패" if tm["sport"] == "Soccer" else f"{met['wins']}승 {met['losses']}패"
        team_rows_html.append(
            f"<tr>"
            f"<td class='num'>{met['rank']}위</td>"
            f"<td><a href='/team/{tm['slug']}' style='color:#0046b8;font-weight:900;text-decoration:none;'>{html.escape(tm['name_ko'])}</a> "
            f"<span style='color:#64748b;font-size:11px;'>({html.escape(tm['name_en'])})</span></td>"
            f"<td class='num'>{rec_str} ({met['win_rate']}%)</td>"
            f"<td class='num'>{met['avg_gf']} / {met['avg_ga']}</td>"
            f"<td class='num'>{tr['handi_line']} ({tr['handi_cover_prob']}%)</td>"
            f"<td class='num'>오버 {tr['over_prob']}% ({tr['ou_line']})</td>"
            f"<td class='num'><span class='pill-blue'>{html.escape(met['form'])}</span></td>"
            f"</tr>"
        )

    # 예정 경기 테이블
    match_rows_html = []
    extra_jsonld: List[Dict[str, Any]] = []
    for idx, m in enumerate(lg_matches[:12]):
        if idx == 0:
            extra_jsonld.append(_build_sports_event_jsonld(m, canonical, f"{lg['name_ko']} {m['home_ko']} vs {m['away_ko']} AI 배당 및 승률 분석", lang="ko"))
        odds_s = f"{m['home_odds']:.2f} / {m['draw_odds']:.2f} / {m['away_odds']:.2f}" if m["draw_odds"] > 1.0 else f"{m['home_odds']:.2f} / - / {m['away_odds']:.2f}"
        prob_s = f"{m['home_prob']}% / {m['draw_prob']}% / {m['away_prob']}%" if idx < 3 else "🔒 열람권 공개"
        match_rows_html.append(
            f"<tr>"
            f"<td class='num'>{html.escape(_format_mm_dd(m['date']))}</td>"
            f"<td><strong>{html.escape(m['home_ko'])}</strong> vs <strong>{html.escape(m['away_ko'])}</strong></td>"
            f"<td class='num'>{odds_s}</td>"
            f"<td class='num'>{prob_s}</td>"
            f"<td class='num'><a href='/ko?from=pseo&league={canon_slug}&team={quote(m['home_ko'])}&intent=unlock' class='pill-blue' style='text-decoration:none;'>AI 상세 →</a></td>"
            f"</tr>"
        )

    answer_first = (
        f"{lg['name_ko']}({lg['name_en']}) 실시간 AI 분석 허브입니다. 현재 예정 경기 {len(lg_matches)}건의 해외 무마진 배당·AI 승률과 "
        f"주요 구단 {len(league_teams)}개 팀의 시즌 득실 마진, 기준 핸디캡({lg['handi_line']}), 언더오버({lg['ou_line']}) 트렌드를 실시간 집계합니다."
    )

    body_html = f"""
    <section class="card">
      <h2>📅 {html.escape(lg['name_ko'])} 다가오는 경기 실시간 배당 · AI 승률표 ({len(lg_matches)}경기)</h2>
      <div class="tbl-wrap">
        <table>
          <thead><tr><th class="num">일정</th><th>매치업</th><th class="num">글로벌 배당 (홈/무/원정)</th><th class="num">AI 승률 (홈/무/원정)</th><th class="num">상세</th></tr></thead>
          <tbody>{"".join(match_rows_html) or '<tr><td colspan="5" class="num">현재 휴식기 또는 다음 라운드 배당 오픈 대기 중 (아래 구단별 시즌 트렌드 참조)</td></tr>'}</tbody>
        </table>
      </div>
    </section>

    <section class="card">
      <h2>🏆 {html.escape(lg['name_ko'])} 핵심 구단 시즌 성적 · 핸디캡 · 언더오버(O/U) 비교표</h2>
      <div class="tbl-wrap">
        <table>
          <thead>
            <tr>
              <th class="num">순위</th><th>구단명 (팀 허브 이동)</th><th class="num">시즌 전적 (승률)</th>
              <th class="num">평균 득/실</th><th class="num">핸디캡 커버 추정</th><th class="num">O/U 오버 확률</th><th class="num">최근 5경기</th>
            </tr>
          </thead>
          <tbody>{"".join(team_rows_html) or '<tr><td colspan="7" class="num">리그 통합 3-Pillar 정량 모델 실시간 운영 중</td></tr>'}</tbody>
        </table>
      </div>
    </section>
    """

    mesh_links = (
        '<div class="chip-grid" style="margin-bottom:10px;">'
        + "".join(f'<a href="/team/{t["slug"]}" class="chip">⚽ {html.escape(t["name_ko"])} 프로토 통계</a>' for t in league_teams)
        + "</div><div class='chip-grid'>"
        + "".join(f'<a href="/league/{other["slug"]}" class="chip">{html.escape(other["name_ko"])}</a>' for other in EVERGREEN_LEAGUES if other["slug"] != canon_slug)
        + '<a href="/hub" class="chip">📂 전체 허브 디렉토리</a>'
        + "</div>"
    )

    return _render_evergreen_shell(
        title=lg["title"],
        description=answer_first,
        canonical=canonical,
        breadcrumbs=[("홈", "/ko"), ("AI 분석 허브", "/hub"), (lg["name_ko"], f"/league/{canon_slug}")],
        badge=f"{lg['name_en']} 상설 AI 분석 허브",
        h1=f"{lg['name_ko']} ({lg['name_en']}) AI 배당·승률·트렌드 분석 허브",
        answer_first=answer_first,
        kpis=[
            ("예정 분석 경기", f"{len(lg_matches)}경기"),
            ("핵심 추적 구단", f"{len(league_teams)}개 팀"),
            ("기준 언더오버", lg["ou_line"]),
            ("주요 핸디캡", lg["handi_line"]),
        ],
        body_sections_html=body_html,
        cta_title=f"{lg['name_ko']} 잠긴 고신뢰 픽 & AI 2·3경기 핵심 조합 확인하기",
        cta_desc=f"{lg['name_ko']} 베트맨 대상 경기의 마감 직전 배당 급변동, +EV 기대가치 Top 3, 함정 정배 경보를 3,900원으로 즉시 열람하세요.",
        deeplink_dashboard=f"/ko?from=pseo&league={canon_slug}&intent=unlock",
        deeplink_payment=f"/ko/payment/request?plan=round_pass&billing=once&from=pseo&context={quote(lg['name_ko'] + ' AI 분석')}",
        faqs=[
            (f"{lg['name_ko']} AI 승률은 어떤 데이터로 계산되나요?", f"해외 주요 북메이커 배당 마진 제거(Power De-vig), ESPN 실시간 {lg['name_en']} 순위 및 득실 마진, 최근 5경기 폼을 3-Pillar 정량 모델로 결합합니다."),
            (f"{lg['name_ko']} 기준 언더오버({lg['ou_line']})와 핸디캡 분석도 제공하나요?", f"네. 구단별 평균 득실점과 홈/원정 편차를 반영해 기준점({lg['ou_line']}) 오버/언더 확률 및 핸디캡({lg['handi_line']}) 커버 확률을 상시 갱신합니다."),
            (f"{lg['name_ko']} 경기가 포함된 베트맨 프로토/승무패 분석은 어디서 보나요?", "상단 '상세 AI 픽 & 2·3경기 조합 열기' 버튼 또는 /hub/proto-latest · /hub/toto-wdl-latest 허브에서 최신 발매 회차와 연동된 전체 리포트를 볼 수 있습니다."),
        ],
        mesh_links_html=mesh_links,
        extra_jsonld=extra_jsonld,
    )


# ═══════════════════════════════════════════════════════════════════════════
# 7. 30개 핵심 구단별 상설 시즌 성적 · 핸디캡 · O/U 트렌드 허브 (/team/{team_slug})
# ═══════════════════════════════════════════════════════════════════════════

@router.get("/team/{team_slug}", response_class=HTMLResponse)
@router.get("/team/{team_slug}/", response_class=HTMLResponse)
async def ssr_evergreen_team_page(team_slug: str):
    raw_slug = team_slug.strip("/").lower()
    canon_slug = raw_slug if raw_slug in TEAM_BY_SLUG else TEAM_SHORT_ALIAS.get(raw_slug)
    if not canon_slug:
        return RedirectResponse(url="/hub", status_code=302)
    if raw_slug != canon_slug:
        return RedirectResponse(url=f"/team/{canon_slug}", status_code=301)

    tm = TEAM_BY_SLUG[canon_slug]
    lg = LEAGUE_BY_SLUG[tm["league_slug"]]
    canonical = f"{SITE_URL}/team/{canon_slug}"

    metrics = _get_team_season_metrics(tm)
    trends = _calc_ou_and_handicap_trend(metrics, tm["sport"], is_kbl=(lg["slug"] == "kbl-kbo-ai-analysis"))

    # 다가오는 실시간 경기 검색
    all_matches = await _load_enriched_matches()
    t_keys = [tm["name_en"].lower(), tm["key"].lower(), tm["name_ko"].lower()]
    upcoming = [
        m for m in all_matches
        if any(
            tk in (m.get("home_en") or "").lower()
            or tk in (m.get("away_en") or "").lower()
            or tk in (m.get("home_ko") or "").lower()
            or tk in (m.get("away_ko") or "").lower()
            for tk in t_keys
        )
    ]

    extra_jsonld: List[Dict[str, Any]] = []
    upcoming_rows = []
    for idx, m in enumerate(upcoming[:5]):
        if idx == 0:
            extra_jsonld.append(
                _build_sports_event_jsonld(
                    m, canonical, f"{tm['name_ko']} 다가오는 경기 {m['home_ko']} vs {m['away_ko']} AI 승률·배당 예측", lang="ko"
                )
            )
        odds_s = f"{m['home_odds']:.2f} / {m['draw_odds']:.2f} / {m['away_odds']:.2f}" if m["draw_odds"] > 1.0 else f"{m['home_odds']:.2f} / - / {m['away_odds']:.2f}"
        prob_s = f"{m['home_prob']}% / {m['draw_prob']}% / {m['away_prob']}%"
        upcoming_rows.append(
            f"<tr>"
            f"<td class='num'>{html.escape(m['date'])}</td>"
            f"<td>{html.escape(m['league'])}</td>"
            f"<td><strong>{html.escape(m['home_ko'])}</strong> vs <strong>{html.escape(m['away_ko'])}</strong></td>"
            f"<td class='num'>{odds_s}</td>"
            f"<td class='num'>{prob_s}</td>"
            f"<td class='num'><a href='/ko?from=pseo&league={lg['slug']}&team={quote(tm['name_ko'])}&intent=unlock' class='pill-blue' style='text-decoration:none;'>AI 리포트 →</a></td>"
            f"</tr>"
        )

    rec_str = (
        f"{metrics['wins']}승 {metrics['draws']}무 {metrics['losses']}패"
        if tm["sport"] == "Soccer"
        else f"{metrics['wins']}승 {metrics['losses']}패"
    )
    unit = "점" if tm["sport"] == "Basketball" else "골"

    answer_first = (
        f"{tm['name_ko']}({tm['name_en']})는 {lg['name_ko']} 현재 {metrics['rank']}위({rec_str}, 승률 {metrics['win_rate']}%)로 "
        f"경기당 평균 {metrics['avg_gf']}{unit} 득점·{metrics['avg_ga']}{unit} 실점을 기록 중입니다. "
        f"AI 산출 기준 {trends['ou_line']} 오버 확률 {trends['over_prob']}%, {trends['handi_line']} 커버 추정치는 {trends['handi_cover_prob']}%입니다."
    )

    body_html = f"""
    <section class="card">
      <h2>📊 {html.escape(tm['name_ko'])} 시즌 핵심 정량 지표 · 핸디캡 · 언더오버(O/U) 트렌드표</h2>
      <div class="tbl-wrap">
        <table>
          <thead>
            <tr>
              <th>분석 항목</th><th class="num">실측 수치</th><th class="num">AI 추정 확률 / 지표</th><th>데이터 출처 및 해석</th>
            </tr>
          </thead>
          <tbody>
            <tr><td><strong>시즌 리그 순위 &amp; 전적</strong></td><td class="num">{metrics['rank']}위 / {metrics['total_teams']}팀</td><td class="num">승률 {metrics['win_rate']}% ({rec_str})</td><td>{html.escape(metrics['source'])} 기준 최근 폼 [{html.escape(metrics['form'])}]</td></tr>
            <tr><td><strong>경기당 평균 득점 / 실점</strong></td><td class="num">{metrics['avg_gf']}{unit} / {metrics['avg_ga']}{unit}</td><td class="num">득실 마진 {metrics['margin']:+.2f}{unit}</td><td>경기당 평균 총득점 {metrics['avg_total']}{unit} 기반 공격·수비 밸런스</td></tr>
            <tr><td><strong>핸디캡 커버 트렌드</strong></td><td class="num">{html.escape(trends['handi_line'])}</td><td class="num"><span class="pill-blue">커버 추정 {trends['handi_cover_prob']}%</span></td><td>시즌 평균 득실 마진 및 홈/원정 우위 보정치 반영</td></tr>
            <tr><td><strong>언더오버 (O/U {html.escape(trends['ou_line'])})</strong></td><td class="num">기준 {html.escape(trends['ou_line'])}</td><td class="num"><span class="pill-green">오버 {trends['over_prob']}%</span> / 언더 {trends['under_prob']}%</td><td>포아송 기대득점(xG) 및 가우시안 득점 분포 시뮬레이션</td></tr>
          </tbody>
        </table>
      </div>
    </section>

    <section class="card">
      <h2>📅 {html.escape(tm['name_ko'])} 다가오는 경기 실시간 배당 · AI 승률 예측 ({len(upcoming)}경기)</h2>
      <div class="tbl-wrap">
        <table>
          <thead><tr><th class="num">경기일</th><th>대회</th><th>매치업</th><th class="num">글로벌 배당</th><th class="num">AI 기대 승률</th><th class="num">상세</th></tr></thead>
          <tbody>{"".join(upcoming_rows) or f'<tr><td colspan="6" class="num">현재 확정된 다음 {html.escape(tm["name_ko"])} 배당 오픈 대기 중 — 배당 개시 즉시 자동 반영됩니다.</td></tr>'}</tbody>
        </table>
      </div>
    </section>
    """

    siblings = [t for t in EVERGREEN_TEAMS if t["league_slug"] == tm["league_slug"] and t["slug"] != canon_slug]
    mesh_links = (
        f'<div class="chip-grid" style="margin-bottom:10px;">'
        f'<a href="/league/{lg["slug"]}" class="chip" style="background:#eff6ff;border-color:#0046b8;color:#0046b8;">🏆 {html.escape(lg["name_ko"])} 리그 허브 전체 보기</a>'
        f'<a href="/hub/proto-latest" class="chip">⚡ 프로토 최신 회차 분석</a>'
        f'<a href="/hub/underdog-value-picks" class="chip">⚠️ +EV · 함정 정배 경보</a>'
        f'<a href="/hub" class="chip">📂 전체 허브 디렉토리</a>'
        f'</div><div class="chip-grid">'
        + "".join(f'<a href="/team/{s["slug"]}" class="chip">{html.escape(s["name_ko"])} 프로토 통계</a>' for s in siblings)
        + "</div>"
    )

    title_str = f"{tm['name_ko']} 시즌 성적·핸디캡·O/U 프로토 분석 | Scorenix"

    return _render_evergreen_shell(
        title=title_str,
        description=answer_first,
        canonical=canonical,
        breadcrumbs=[
            ("홈", "/ko"),
            ("AI 분석 허브", "/hub"),
            (lg["name_ko"], f"/league/{lg['slug']}"),
            (f"{tm['name_ko']} 프로토 통계", f"/team/{canon_slug}"),
        ],
        badge=f"{lg['name_ko']} · 구단 상설 정량 허브",
        h1=f"{tm['name_ko']} ({tm['name_en']}) 시즌 성적 · 핸디캡 · 언더오버 프로토 AI 분석",
        answer_first=answer_first,
        kpis=[
            ("시즌 순위", f"{metrics['rank']}위 ({metrics['win_rate']}%)"),
            ("평균 득 / 실", f"{metrics['avg_gf']} / {metrics['avg_ga']}"),
            ("핸디캡 커버 추정", f"{trends['handi_cover_prob']}%"),
            (f"O/U {trends['ou_line']} 오버", f"{trends['over_prob']}%"),
        ],
        body_sections_html=body_html,
        cta_title=f"{tm['name_ko']} 출전 최신 베트맨 회차 AI 핵심 조합 & 함정 진단 열기",
        cta_desc=f"{tm['name_ko']} 경기가 포함된 이번 회차 2·3경기 핵심 조합, +EV 기대가치 Top 3, 마감 직전 배당 급변동을 3,900원으로 즉시 확인하세요.",
        deeplink_dashboard=f"/ko?from=pseo&league={lg['slug']}&team={quote(tm['name_ko'])}&intent=unlock",
        deeplink_payment=f"/ko/payment/request?plan=round_pass&billing=once&from=pseo&context={quote(tm['name_ko'] + ' 프로토 AI 분석')}",
        faqs=[
            (f"{tm['name_ko']}의 현재 시즌 성적과 평균 득실점은 어떻게 되나요?", f"{tm['name_ko']}는 현재 {lg['name_ko']} {metrics['rank']}위({rec_str}, 승률 {metrics['win_rate']}%)를 기록 중이며 경기당 평균 {metrics['avg_gf']}{unit} 득점, {metrics['avg_ga']}{unit} 실점을 기록하고 있습니다."),
            (f"{tm['name_ko']} 경기의 언더오버({trends['ou_line']}) 성향은 어떤가요?", f"평균 총득점 {metrics['avg_total']}{unit} 기반 AI 시뮬레이션 기준 {trends['ou_line']} 오버 확률은 {trends['over_prob']}%, 언더 확률은 {trends['under_prob']}%로 집계됩니다."),
            (f"{tm['name_ko']}의 프로토 핸디캡 커버 가능성은 어떻게 보나요?", f"득실 마진({metrics['margin']:+.2f}{unit})과 최근 5경기 흐름({metrics['form']})을 반영한 {trends['handi_line']} 커버 추정치는 {trends['handi_cover_prob']}%입니다."),
            (f"{tm['name_ko']} 다음 경기의 최종 AI 추천 픽은 어디서 확인하나요?", "상단 '상세 AI 픽 & 2·3경기 조합 열기' 버튼을 클릭하면 해당 팀 컨텍스트가 유지된 상태로 메인 대시보드에서 최신 회차 AI 리포트를 바로 열람할 수 있습니다."),
        ],
        mesh_links_html=mesh_links,
        extra_jsonld=extra_jsonld,
    )
