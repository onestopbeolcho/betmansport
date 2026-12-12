"""
Google Blogger 회차 총괄 SEO + 백링크 자동 발행 파이프라인
=========================================================
기존 개별 1경기 판박이 양산 방식(조회수 0 / 저품질 필터 위험)을 폐기하고,
실제 검색량이 높은 [베트맨 공식 회차 전체 총정리 + AI 승률표 + 함정 정배 경보 1경기] 1편으로
고품질 발행하며, 본진 상설 허브(/hub/proto-latest, /hub/toto-wdl-latest 등)로
UTM이 부착된 백링크와 전환 딥링크를 직결합니다.
"""
from fastapi import APIRouter, HTTPException
import html
import logging
from datetime import datetime, timezone, timedelta
from urllib.parse import quote

from app.services.blogger_service import blogger_service

router = APIRouter()
logger = logging.getLogger(__name__)
KST = timezone(timedelta(hours=9))
SITE_URL = "https://scorenix.com"

# 검색량 기준 회차 발행 우선순위: 축구토토 승무패 > 프로토 승부식 > 농구토토 승5패 > 기타
GAME_PRIORITY = {
    "G011": 1,  # 축구토토 승무패
    "G101": 2,  # 프로토 승부식
    "G027": 3,  # 농구토토 승5패
    "G102": 4,  # 프로토 기록식
    "G055": 5,  # 농구토토 스페셜N
    "G025": 6,  # 농구토토 매치
}


def _build_dynamic_labels(round_title: str, gm_id: str, game_type: str) -> list:
    base = ["스코어닉스", "베트맨토토", "AI스포츠분석"]
    if gm_id == "G011" or "승무패" in round_title:
        return ["축구토토승무패", "승무패14경기", "해외축구분석", round_title[:30]] + base
    if gm_id == "G027" or "승5패" in round_title:
        return ["농구토토승5패", "NBA분석", "KBL분석", round_title[:30]] + base
    if gm_id in ("G101", "G102") or "프로토" in round_title:
        return ["프로토승부식", "프로토분석", "해외배당분석", round_title[:30]] + base
    if "농구" in round_title or "BASKETBALL" in (game_type or "").upper():
        return ["농구토토", "NBA분석", "KBL분석", round_title[:30]] + base
    return ["스포츠토토분석", round_title[:30]] + base


def _select_hub_path(gm_id: str, game_type: str) -> tuple:
    if gm_id == "G011" or game_type == "SOCCER_WDL":
        return "/hub/toto-wdl-latest", "toto-wdl-latest", "축구토토 승무패 14경기 상설 허브"
    if gm_id == "G027" or "BASKETBALL" in (game_type or "").upper():
        return "/league/nba-ai-analysis", "proto-latest", "NBA · 농구토토 AI 분석 허브"
    return "/hub/proto-latest", "proto-latest", "프로토 승부식 최신 회차 상설 허브"


def _build_round_summary_html(report: dict, game_key: str) -> tuple:
    """실제 검색 의도에 맞춘 회차 전체 총정리 SEO HTML & 제목 생성"""
    now_kst = datetime.now(KST)
    mm_dd = now_kst.strftime("%m/%d")
    gm_id = str(report.get("gm_id") or "")
    game_type = str(report.get("game_type") or "")
    round_title = str(report.get("round_title") or report.get("game_name") or "베트맨 최신 회차").strip()
    sale_end = str(report.get("sale_end_display") or "발매 진행 중")
    matches = report.get("matches") or []
    traps = report.get("section_c_traps") or []
    values = report.get("section_b_value_top5") or []

    total_matches = len(matches)
    hub_path, hub_slug, hub_label = _select_hub_path(gm_id, game_type)

    # 검색량 직결 제목 포맷 (불필요한 대괄호·특수문자 제거)
    if gm_id == "G011" or game_type == "SOCCER_WDL":
        seo_title = f"{round_title} 14경기 AI 승률표 및 함정 경기 경보 총정리 ({mm_dd})"
    elif gm_id == "G027" or game_type == "BASKETBALL_W5L":
        seo_title = f"{round_title} 14경기 AI 승률표 및 5점차 접전 구간 분석 ({mm_dd})"
    else:
        seo_title = f"{round_title} 핵심 경기 AI 배당·승률표 및 이변 주의보 총정리 ({mm_dd})"

    utm_q = f"utm_source=blogger&utm_medium=round_summary&utm_campaign={quote(game_key)}"
    hub_url = f"{SITE_URL}{hub_path}?{utm_q}"
    unlock_url = f"{SITE_URL}/ko?from=pseo&hub={hub_slug}&intent=unlock&{utm_q}"
    trap_hub_url = f"{SITE_URL}/hub/underdog-value-picks?{utm_q}"
    ou_hub_url = f"{SITE_URL}/hub/over-under-trends?{utm_q}"
    acc_hub_url = f"{SITE_URL}/hub/ai-accuracy-report?{utm_q}"
    dir_hub_url = f"{SITE_URL}/hub?{utm_q}"

    # 상위 14경기(또는 최대 16경기) 테이블 행 구성 — 핵심 우위 픽 일부는 본진 전환 유도
    display_matches = matches[:16]
    high_conf_count = sum(1 for m in matches if float(m.get("ai_confidence") or 0) >= 75)
    trap_count = len(traps)

    rows_html = []
    for idx, m in enumerate(display_matches):
        gno = html.escape(str(m.get("game_no_label") or f"{idx+1:02d}번"))
        home = html.escape(str(m.get("betman_home") or m.get("home_ko") or "홈팀"))
        away = html.escape(str(m.get("betman_away") or m.get("away_ko") or "원정팀"))
        league = html.escape(str(m.get("league") or ""))
        hp = float(m.get("ai_home_prob") or 0)
        dp = float(m.get("ai_draw_prob") or 0)
        ap = float(m.get("ai_away_prob") or 0)
        ho = float(m.get("global_home_odds") or m.get("betman_home_odds") or 0)
        ao = float(m.get("global_away_odds") or m.get("betman_away_odds") or 0)
        is_killer = bool(m.get("is_killer_pick"))
        is_trap = bool(m.get("is_trap_candidate"))

        odds_txt = f"{ho:.2f} / {ao:.2f}" if ho > 1.0 and ao > 1.0 else "배당 연동"
        if is_killer:
            prob_cell = f'<a href="{unlock_url}" style="color:#0046b8;font-weight:800;text-decoration:none;">🔒 AI 핵심 우위 (본진 확인)</a>'
            badge = '<span style="background:#fef3c7;color:#92400e;padding:2px 6px;border-radius:4px;font-size:11px;font-weight:800;">핵심 픽</span>'
        else:
            draw_part = f" · 무 {dp:.1f}%" if dp > 0 else ""
            prob_cell = f"홈 {hp:.1f}%{draw_part} · 원정 {ap:.1f}%"
            if is_trap:
                badge = '<span style="background:#ffe4e6;color:#be123c;padding:2px 6px;border-radius:4px;font-size:11px;font-weight:800;">함정 주의</span>'
            else:
                badge = '<span style="background:#eff6ff;color:#0046b8;padding:2px 6px;border-radius:4px;font-size:11px;font-weight:800;">일반</span>'

        bg = "#f8fafc" if idx % 2 == 1 else "#ffffff"
        rows_html.append(
            f'<tr style="background:{bg};border-bottom:1px solid #e2e8f0;">'
            f'<td style="padding:9px 8px;text-align:center;font-weight:700;color:#475569;">{gno}</td>'
            f'<td style="padding:9px 8px;"><strong>{home}</strong> vs <strong>{away}</strong><br/><span style="font-size:11px;color:#64748b;">{league}</span></td>'
            f'<td style="padding:9px 8px;text-align:center;font-variant-numeric:tabular-nums;">{odds_txt}</td>'
            f'<td style="padding:9px 8px;text-align:center;font-variant-numeric:tabular-nums;">{prob_cell}</td>'
            f'<td style="padding:9px 8px;text-align:center;">{badge}</td>'
            f"</tr>"
        )

    # 함정 정배 경보 1경기 스포트라이트
    trap_html = ""
    if traps:
        t0 = traps[0]
        t_gno = html.escape(str(t0.get("game_no_label") or ""))
        t_home = html.escape(str(t0.get("betman_home") or t0.get("home_ko") or ""))
        t_away = html.escape(str(t0.get("betman_away") or t0.get("away_ko") or ""))
        t_reason = html.escape(str(t0.get("trap_reason") or "대중 투표 쏠림 대비 글로벌 배당 내재 승률 괴리 포착"))
        t_upset = float(t0.get("upset_or_draw_prob") or 38.0)
        trap_html = f"""
        <div style="background:#fff1f2;border:1px solid #fecdd3;border-left:5px solid #e11d48;border-radius:12px;padding:16px 18px;margin:20px 0;">
          <h2 style="margin:0 0 8px;font-size:17px;color:#9f1239;">⚠️ 이번 회차 AI 함정 정배 경보 1경기 무료 공개</h2>
          <p style="margin:0 0 6px;font-size:15px;font-weight:800;color:#0f172a;">[{t_gno}] {t_home} vs {t_away} (이변·무승부 리스크 {t_upset:.1f}%)</p>
          <p style="margin:0;font-size:13.5px;color:#475569;line-height:1.6;">{t_reason}</p>
        </div>
        """

    # +EV 기대가치 주목 경기 요약
    ev_items = []
    for v in values[:3]:
        v_gno = html.escape(str(v.get("game_no_label") or ""))
        v_home = html.escape(str(v.get("betman_home") or v.get("home_ko") or ""))
        v_away = html.escape(str(v.get("betman_away") or v.get("away_ko") or ""))
        ev_pct = float(v.get("expected_value_pct") or 0)
        v_reason = html.escape(str(v.get("value_reason") or "글로벌 배당 대비 국내 공시 배당 효율 우위"))
        ev_items.append(
            f'<li style="margin-bottom:6px;"><strong>[{v_gno}] {v_home} vs {v_away}</strong> '
            f'<span style="color:#047857;font-weight:800;">(기대가치 +{ev_pct:.1f}%)</span> — {v_reason}</li>'
        )
    ev_html = ""
    if ev_items:
        ev_html = f"""
        <div style="background:#ecfdf5;border:1px solid #a7f3d0;border-left:5px solid #059669;border-radius:12px;padding:16px 18px;margin:20px 0;">
          <h2 style="margin:0 0 8px;font-size:17px;color:#065f46;">🔥 해외배당 대비 +EV 기대가치 주목 경기 TOP {len(ev_items)}</h2>
          <ul style="margin:0;padding-left:18px;font-size:13.5px;color:#1e293b;line-height:1.65;">
            {"".join(ev_items)}
          </ul>
        </div>
        """

    html_body = f"""
<div style="font-family:'Pretendard',-apple-system,BlinkMacSystemFont,'Malgun Gothic',sans-serif;color:#0f172a;line-height:1.7;max-width:820px;margin:0 auto;">
  <div style="background:#eff6ff;border:1px solid #bfdbfe;border-left:5px solid #0046b8;border-radius:12px;padding:16px 18px;margin-bottom:20px;">
    <div style="font-size:12px;font-weight:900;color:#0046b8;margin-bottom:4px;">⚡ SCORENIX AI 3-PILLAR 핵심 요약 ({mm_dd} 기준)</div>
    <p style="margin:0;font-size:14.5px;font-weight:600;color:#1e293b;">
      <strong>{html.escape(round_title)}</strong>(마감: {html.escape(sale_end)}) 총 <strong>{total_matches}경기</strong>를 글로벌 마진 제거 배당(45%)·포아송 xG/가우시안 분포(30%)·ESPN 7-Factor 전력(25%)으로 전수 시뮬레이션했습니다.
      고신뢰 우위 {high_conf_count}경기와 대중 쏠림 함정 주의 {trap_count}경기를 아래 표에서 한눈에 확인하세요.
    </p>
  </div>

  <h2 style="font-size:18px;font-weight:900;color:#0f172a;margin:22px 0 10px;">📊 {html.escape(round_title)} 대상 경기 AI 배당 · 승률 총정리표</h2>
  <div style="overflow-x:auto;border:1px solid #cbd5e1;border-radius:10px;">
    <table style="width:100%;border-collapse:collapse;font-size:13px;">
      <thead>
        <tr style="background:#1e293b;color:#ffffff;">
          <th style="padding:10px 8px;text-align:center;">번호</th>
          <th style="padding:10px 8px;text-align:left;">매치업 · 리그</th>
          <th style="padding:10px 8px;text-align:center;">해외 배당</th>
          <th style="padding:10px 8px;text-align:center;">AI 기초 승률</th>
          <th style="padding:10px 8px;text-align:center;">분류</th>
        </tr>
      </thead>
      <tbody>
        {"".join(rows_html)}
      </tbody>
    </table>
  </div>

  {trap_html}
  {ev_html}

  <div style="background:linear-gradient(135deg,#0f172a,#003996);color:#ffffff;border-radius:14px;padding:22px 20px;margin:24px 0;text-align:center;">
    <h2 style="margin:0 0 8px;font-size:18px;color:#ffffff;">🔓 잠긴 AI 핵심 픽 · 2·3경기 최적 조합 &amp; 마감 직전 배당 급변동 확인</h2>
    <p style="margin:0 0 16px;font-size:13.5px;color:#cbd5e1;">
      스코어닉스 본진에서는 실시간으로 갱신되는 {html.escape(round_title)} 전 경기 AI 확률과 14경기 복수마킹 시뮬레이터를 바로 확인하실 수 있습니다.
    </p>
    <div style="margin-bottom:10px;">
      <a href="{unlock_url}" style="display:inline-block;margin:4px;padding:12px 22px;background:#facc15;color:#0f172a;font-weight:900;font-size:14px;text-decoration:none;border-radius:10px;">⚡ {html.escape(round_title)} 전체 AI 리포트 열기 →</a>
      <a href="{hub_url}" style="display:inline-block;margin:4px;padding:12px 20px;background:rgba(255,255,255,0.14);color:#ffffff;border:1px solid rgba(255,255,255,0.3);font-weight:800;font-size:13.5px;text-decoration:none;border-radius:10px;">📌 {html.escape(hub_label)}</a>
    </div>
  </div>

  <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:14px 16px;margin-top:20px;font-size:12.5px;">
    <div style="font-weight:900;color:#0f172a;margin-bottom:8px;">🔗 스코어닉스 상설 AI 데이터 분석 허브 바로가기</div>
    <p style="margin:0;line-height:2.0;">
      • <a href="{hub_url}" style="color:#0046b8;font-weight:700;text-decoration:none;">{html.escape(hub_label)}</a><br/>
      • <a href="{trap_hub_url}" style="color:#0046b8;font-weight:700;text-decoration:none;">해외배당 대비 +EV 기대가치 &amp; 함정 정배 경보 허브</a><br/>
      • <a href="{ou_hub_url}" style="color:#0046b8;font-weight:700;text-decoration:none;">전 종목 포아송 기대득점(xG) · 언더오버(O/U) 트렌드</a><br/>
      • <a href="{acc_hub_url}" style="color:#0046b8;font-weight:700;text-decoration:none;">ESPN 공식 스코어 기반 AI 실측 적중 성적표 &amp; 오답노트</a><br/>
      • <a href="{dir_hub_url}" style="color:#0046b8;font-weight:700;text-decoration:none;">전체 45개 리그·구단 상설 AI 분석 허브 디렉토리</a>
    </p>
    <p style="margin:12px 0 0;font-size:11px;color:#64748b;">
      ⚖️ 본 리포트는 공개된 글로벌 스포츠 데이터와 머신러닝 알고리즘에 기반한 통계적 시뮬레이션 지표이며, 특정 투표권 구매를 권유하거나 결과를 보장하지 않습니다.
    </p>
  </div>
</div>
""".strip()

    labels = _build_dynamic_labels(round_title, gm_id, game_type)
    return seo_title, html_body, labels


@router.post("/post")
async def trigger_daily_blogger_post():
    """
    베트맨 공식 활성 회차 1개를 선정하여 [회차 전체 AI 승률표 + 함정 경보 + 상설 허브 백링크]
    고품질 총정리 리포트 1편을 Google Blogger에 자동 발행합니다.
    """
    if not blogger_service.blog_id:
        raise HTTPException(status_code=500, detail="Blogger Blog ID is not configured.")

    try:
        from firebase_admin import firestore
        from app.db.firestore import get_firestore_db
        from app.services.proto_round_service import get_betman_games_catalog, build_proto_round_report

        db = get_firestore_db()
        catalog = await get_betman_games_catalog()
        games = list(catalog.get("games") or [])
        if not games:
            logger.warning("No active Betman games found for Blogger round summary.")
            return {"status": "error", "message": "No active Betman games found"}

        # 검색량 기준 우선순위 정렬 (승무패 > 프로토 승부식 > 승5패 > 기타)
        games.sort(key=lambda g: (GAME_PRIORITY.get(str(g.get("gm_id") or ""), 99), -int(g.get("match_count") or 0)))

        selected_game = None
        skipped_count = 0
        for g in games:
            gkey = str(g.get("game_key") or "").strip()
            if not gkey:
                continue
            doc_id = f"round_summary_{gkey}"
            if db.collection("blogger_published").document(doc_id).get().exists:
                skipped_count += 1
                continue
            selected_game = g
            break

        if not selected_game:
            # 모든 활성 회차가 이미 1회씩 발행된 경우, 최우선 회차를 오늘 날짜 키로 갱신 발행 (최신 배당 변동 반영)
            today_kst = datetime.now(KST).strftime("%Y-%m-%d")
            top_g = games[0]
            gkey = str(top_g.get("game_key") or "current")
            daily_doc_id = f"round_update_{gkey}_{today_kst}"
            if db.collection("blogger_published").document(daily_doc_id).get().exists:
                return {
                    "status": "skipped",
                    "message": f"오늘자 최우선 회차({gkey}) 리포트가 이미 발행되었습니다.",
                    "skipped": skipped_count,
                }
            selected_game = top_g
            pub_doc_id = daily_doc_id
        else:
            pub_doc_id = f"round_summary_{selected_game['game_key']}"

        game_key = str(selected_game.get("game_key") or "current")
        report = await build_proto_round_report(round_id=game_key)
        if not report or not report.get("matches"):
            return {"status": "error", "message": f"Failed to build report for {game_key}"}

        seo_title, html_body, labels = _build_round_summary_html(report, game_key)
        logger.info(f"📝 Publishing Blogger Round Summary: {seo_title} (labels={labels})")
        res = await blogger_service.publish_post(
            title=seo_title,
            content=html_body,
            labels=labels,
        )

        if not res:
            return {"status": "error", "message": f"Blogger API publish failed for {seo_title}"}

        published_url = res.get("url", "")
        db.collection("blogger_published").document(pub_doc_id).set({
            "type": "round_summary",
            "game_key": game_key,
            "round_title": report.get("round_title", ""),
            "match_count": len(report.get("matches") or []),
            "labels": labels,
            "published_at": firestore.SERVER_TIMESTAMP,
            "url": published_url,
            "title": seo_title,
        })
        logger.info(f"✅ Blogger Round Summary published: {published_url}")

        return {
            "status": "success",
            "mode": "round_summary",
            "game_key": game_key,
            "title": seo_title,
            "labels": labels,
            "published": 1,
            "skipped": skipped_count,
            "urls": [published_url],
        }

    except Exception as e:
        logger.error(f"Blogger round summary pipeline error: {e}", exc_info=True)
        return {"status": "error", "message": str(e)}
