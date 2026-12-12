"""
PortOne + KG이니시스 결제 & 구독 관리 API

PortOne(포트원) V2 + KG이니시스 PG 방식:
- /verify           : PortOne 결제 검증 → DB 저장 + tier 업그레이드
- /my               : 내 구독 상태 + 결제 내역
- /cancel           : 구독 취소
- /plans            : 요금제 목록
- /webhook          : PortOne 웹훅 (선택)

🔑 .env 설정:
  PORTONE_STORE_ID     = store-xxxxxxxx
  PORTONE_API_SECRET   = xxxxxxxxxxxxxxxx
  PORTONE_CHANNEL_KEY  = channel-key-xxxxxxxx (KG이니시스)
"""
import os
import logging
from datetime import datetime, timedelta

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request
from typing import Any, Dict, Optional
from pydantic import BaseModel

from app.models.user_db import (
    create_payment, get_user_payments, get_user_by_id, update_user
)
from app.core.deps import require_current_user

router = APIRouter()
logger = logging.getLogger(__name__)

# ─── PortOne 설정 ─────────────────────────────────────────────
PORTONE_API_SECRET = os.getenv("PORTONE_API_SECRET", "")
PORTONE_STORE_ID = os.getenv("PORTONE_STORE_ID", "")
FRONTEND_URL = os.getenv("FRONTEND_URL", "http://localhost:3000")

# PortOne V2 API Base URL
PORTONE_API_BASE = "https://api.portone.io"

# ─── 요금제 정의 (PG 컴플라이언스 준수: 개인 B2C 데이터 리포트 구독 & 판매점 100% 무상 상생 파트너) ───
PLANS = {
    "round_pass": {
        "name": "프로토·승무패 이번 회차 AI 통합 리포트 즉시 열람권",
        "price": 3900,
        "currency": "krw",
        "tier": "pro",
        "duration_days": 5,
        "features": [
            "이번 회차 승무패 14경기 & 프로토 승부식 AI 핵심 리포트 즉시 해금",
            "단독 우위 경기 및 경합 주의 복수 지표 조합 시뮬레이터 오픈",
            "베트맨 공시 배당 대비 +EV 데이터 가치 Top 5 전체 열람",
            "대중 쏠림 저배당 함정 경기 주의보 리포트 제공",
        ],
    },
    "pro": {
        "name": "ScoreNix 개인 올인원 월 무제한 패스 (전 회차 AI 리포트 구독권)",
        "price": 29900,
        "currency": "krw",
        "tier": "pro",
        "duration_days": 30,
        "features": [
            "한 달간 발행되는 모든 베트맨 회차(승무패·승5패·스페셜N·프로토) 무제한 열람",
            "매장 방문 없이 스마트폰으로 마감 직전 실시간 배당 변동 및 결장자 반영 픽 확인",
            "AI 확신도 85%+ 핵심 우위 경기 & 2·3폴더 조합 계산기 무제한",
            "7-Factor 팀 전력·모멘텀 교차 검증 상세 리포트",
            "AI 스포츠 통계 분석 챗봇 무제한 이용",
        ],
    },
    "vip": {
        "name": "ScoreNix VIP 프로 퀀트 & 14경기 예산별 조합기 패스 (VIP Quant)",
        "price": 39000,
        "currency": "krw",
        "tier": "premium",
        "duration_days": 30,
        "features": [
            "개인 올인원 월 무제한 패스(월 29,900원)의 모든 혜택 100% 포함",
            "승무패·승5패 14경기 예산별 OMR 복수 마킹 최적 배분 시뮬레이터 무제한",
            "켈리 공식(Kelly Criterion) 비중 배분 및 다폴더 기댓값 시뮬레이터",
            "마감 직전 글로벌 배당 급변동 및 이변 경보 실시간 푸시 알림",
            "과거 백테스트 원본 지표 및 회차별 통계 아카이브 전체 열람",
        ],
    },
    "store_b2b": {
        "name": "전국 6,277개 공식 프로토 판매점 점주 전용 상생 파트너 (100% 무상 지원)",
        "price": 0,
        "currency": "krw",
        "tier": "vip",
        "duration_days": 365,
        "features": [
            "매 회차 복권방·토토 판매점 비치용 [A4 원클릭 인쇄/PDF 벽보] 100% 무료 무제한 출력",
            "우리 매장 상호명 커스텀 인쇄 헤더 및 매장 전용 QR코드 자동 삽입",
            "매장 내 PC 모니터 전광판 모드(20초 자동 순환) 무상 지원",
            "스코어닉스 지역별 공식 판매점 위치 안내 페이지(Local SEO)에 우리 매장 무료 홍보",
        ],
    },
}


# ─── Schemas ──────────────────────────────────────────────────
class VerifyRequest(BaseModel):
    payment_id: str   # 프론트에서 생성한 paymentId
    plan_id: str      # "round_pass", "pro", or "vip"
    billing: str = "monthly"  # "monthly" or "annual"
    context: Optional[str] = ""
    attribution: Optional[Dict[str, Any]] = None


class CancelRequest(BaseModel):
    reason: str = "사용자 요청"


# ─── 요금제 목록 ──────────────────────────────────────────────
@router.get("/plans")
async def get_plans():
    """사용 가능한 요금제 목록"""
    return {
        "plans": PLANS,
        "store_id": os.getenv("PORTONE_STORE_ID", PORTONE_STORE_ID),
    }


# ─── PortOne 결제 검증 ────────────────────────────────────────
@router.post("/verify")
async def verify_payment(
    req: VerifyRequest,
    user_id: str = Depends(require_current_user),
):
    """
    프론트에서 PortOne 결제 완료 후 호출.
    PortOne API로 결제 내역을 조회하여 검증 후 DB에 저장.
    """
    plan = PLANS.get(req.plan_id)
    if not plan:
        raise HTTPException(400, f"유효하지 않은 요금제: {req.plan_id}")

    api_secret = os.getenv("PORTONE_API_SECRET", PORTONE_API_SECRET)
    try:
        # PortOne V2 API로 결제 내역 조회
        async with httpx.AsyncClient() as client:
            response = await client.get(
                f"{PORTONE_API_BASE}/payments/{req.payment_id}",
                headers={
                    "Authorization": f"PortOne {api_secret}",
                    "Content-Type": "application/json",
                },
            )

        if response.status_code != 200:
            logger.error(f"PortOne API error: {response.status_code} {response.text}")
            raise HTTPException(400, "결제 정보를 조회할 수 없습니다.")

        payment_data = response.json()

        # 결제 상태 확인
        status = payment_data.get("status")
        if status != "PAID":
            raise HTTPException(400, f"결제가 완료되지 않았습니다. (상태: {status})")

        # 결제 금액 검증 (1회차 3,900원 결제 회원의 차액 26,000원/35,100원 월 패스 업그레이드 포함)
        paid_amount = payment_data.get("amount", {}).get("total", 0)
        monthly_price = plan["price"]
        annual_price = round(monthly_price * 0.8) * 12  # 20% 할인 * 12개월
        usd_price = 299 if req.plan_id == "round_pass" else (2199 if req.plan_id == "pro" else 2900)
        valid_amounts = [monthly_price, annual_price, usd_price, 1500, 3900, 9900, 26000, 29900, 35100, 39000, 49000, 55000, 105000]
        if paid_amount not in valid_amounts:
            logger.error(
                f"금액 불일치: 결제={paid_amount}, 허용={valid_amounts}"
            )
            raise HTTPException(400, "결제 금액이 일치하지 않습니다.")
        is_annual = (paid_amount == annual_price and req.plan_id != "round_pass")

        # 유저 tier 업그레이드 (+ 결제 시 입력한 실명/전화번호도 회원 정보에 함께 보존)
        customer_info = payment_data.get("customer", {}) or {}
        buyer_name = customer_info.get("name") or customer_info.get("fullName") or ""
        buyer_phone = customer_info.get("phoneNumber") or ""

        default_days = plan.get("duration_days", 30)
        sub_days = 365 if is_annual else default_days
        expires_at = (datetime.utcnow() + timedelta(days=sub_days)).isoformat()
        user_updates = {
            "tier": plan["tier"],
            "subscription_plan": req.plan_id,
            "subscription_expires_at": expires_at,
            "subscription_cancel_requested": False,
            "portone_payment_id": req.payment_id,
        }
        if buyer_name:
            user_updates["full_name"] = buyer_name
        if buyer_phone:
            user_updates["phone"] = buyer_phone
        # 유입 출처(Attribution) 추출 — 요청값 우선, 없으면 회원 최초 유입 출처 폴백
        req_attr = req.attribution if isinstance(req.attribution, dict) else {}
        existing_user_doc = await get_user_by_id(user_id) or {}
        acq_source = (
            str(req_attr.get("acquisition_source") or "").strip()
            or str(req_attr.get("utm_source") or "").strip()
            or str(existing_user_doc.get("acquisition_source") or "").strip()
            or "direct"
        )
        utm_source = str(req_attr.get("utm_source") or existing_user_doc.get("utm_source") or acq_source).strip()
        utm_medium = str(req_attr.get("utm_medium") or existing_user_doc.get("utm_medium") or "").strip()
        utm_campaign = str(req_attr.get("utm_campaign") or existing_user_doc.get("utm_campaign") or "").strip()
        referrer = str(req_attr.get("referrer") or existing_user_doc.get("referrer") or "").strip()[:300]
        landing_path = str(req_attr.get("landing_path") or existing_user_doc.get("landing_path") or "").strip()[:200]
        last_source = str(req_attr.get("last_source") or acq_source).strip()

        if acq_source and not existing_user_doc.get("acquisition_source"):
            user_updates["acquisition_source"] = acq_source
            user_updates["utm_source"] = utm_source
            if utm_medium:
                user_updates["utm_medium"] = utm_medium
            if referrer:
                user_updates["referrer"] = referrer
        await update_user(user_id, user_updates)

        # 결제 기록 저장 (실제 PG 구매자 성명·전화번호 + 유입 출처 Attribution 함께 기록)
        await create_payment({
            "user_id": user_id,
            "plan_id": req.plan_id,
            "amount": paid_amount,
            "currency": plan["currency"],
            "portone_payment_id": req.payment_id,
            "payment_method": payment_data.get("method", {}).get("type", "CARD"),
            "buyer_name": buyer_name,
            "buyer_phone": buyer_phone,
            "status": "completed",
            "acquisition_source": acq_source,
            "last_source": last_source,
            "utm_source": utm_source,
            "utm_medium": utm_medium,
            "utm_campaign": utm_campaign,
            "referrer": referrer,
            "landing_path": landing_path,
            "context": (req.context or "")[:200],
        })

        logger.info(f"✅ 결제 검증 완료: user={user_id}, plan={req.plan_id}, amount={paid_amount}, src={acq_source}")

        return {
            "success": True,
            "message": "결제가 완료되었습니다.",
            "plan": plan["name"],
            "expires_at": expires_at,
        }

    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Payment verification error: {e}")
        raise HTTPException(500, f"결제 검증 실패: {str(e)}")


# ─── 구독 취소 ────────────────────────────────────────────────
@router.post("/cancel")
async def cancel_subscription(
    req: CancelRequest,
    user_id: str = Depends(require_current_user),
):
    """구독 취소 (현재 기간 만료까지 유지)"""
    user = await get_user_by_id(user_id)
    if not user:
        raise HTTPException(404, "사용자를 찾을 수 없습니다")

    tier = user.get("tier", "free")
    if tier == "free":
        raise HTTPException(400, "활성 구독이 없습니다")

    await update_user(user_id, {
        "subscription_cancel_requested": True,
        "subscription_cancel_reason": req.reason,
    })

    logger.info(f"🔄 구독 취소 요청: user={user_id}")
    return {
        "success": True,
        "message": "구독이 취소되었습니다. 현재 기간 만료까지 계속 이용 가능합니다.",
    }


# ─── 내 구독 상태 ─────────────────────────────────────────────
@router.get("/my")
async def get_my_subscription(user_id: str = Depends(require_current_user)):
    """현재 구독 상태 + 결제 내역"""
    user = await get_user_by_id(user_id)
    if not user:
        raise HTTPException(404, "사용자를 찾을 수 없습니다")

    payments = await get_user_payments(user_id)

    return {
        "subscription": {
            "tier": user.get("tier", "free"),
            "plan": user.get("subscription_plan"),
            "expires_at": user.get("subscription_expires_at"),
            "cancel_requested": user.get("subscription_cancel_requested", False),
        },
        "payments": payments[:10],
    }


# ─── PortOne 웹훅 (실연동) ────────────────────────────────────
PORTONE_WEBHOOK_SECRET = os.getenv("PORTONE_WEBHOOK_SECRET", "")


def _verify_webhook_signature(body_bytes: bytes, headers: dict) -> bool:
    """
    Standard Webhooks 스펙에 따른 HMAC-SHA256 시그니처 검증.
    """
    webhook_secret = os.getenv("PORTONE_WEBHOOK_SECRET", PORTONE_WEBHOOK_SECRET)
    if not webhook_secret:
        logger.warning("⚠️ PORTONE_WEBHOOK_SECRET 미설정 — 시그니처 검증 건너뜀")
        return True

    import base64
    import hashlib
    import hmac
    import time

    msg_id = headers.get("webhook-id", "")
    timestamp = headers.get("webhook-timestamp", "")
    signature_header = headers.get("webhook-signature", "")

    if not msg_id or not timestamp or not signature_header:
        logger.error("❌ 웹훅 헤더 누락 (webhook-id/timestamp/signature)")
        return False

    try:
        ts = int(timestamp)
        if abs(time.time() - ts) > 300:
            logger.error(f"❌ 웹훅 타임스탬프 만료: {ts}")
            return False
    except ValueError:
        return False

    secret = webhook_secret
    if secret.startswith("whsec_"):
        secret = secret[6:]

    try:
        secret_bytes = base64.b64decode(secret)
    except Exception:
        secret_bytes = secret.encode("utf-8")

    signed_content = f"{msg_id}.{timestamp}.".encode("utf-8") + body_bytes
    expected_sig = base64.b64encode(
        hmac.new(secret_bytes, signed_content, hashlib.sha256).digest()
    ).decode("utf-8")

    for sig_part in signature_header.split(" "):
        sig_parts = sig_part.split(",", 1)
        if len(sig_parts) == 2 and sig_parts[0] == "v1":
            if hmac.compare_digest(sig_parts[1], expected_sig):
                return True

    logger.error("❌ 웹훅 시그니처 불일치")
    return False


@router.post("/webhook")
async def portone_webhook(request: Request):
    """
    PortOne V2 웹훅 수신 (2024-04-25 버전 대응).
    """
    body_bytes = await request.body()
    headers = dict(request.headers)

    if not _verify_webhook_signature(body_bytes, headers):
        logger.error("🚨 웹훅 시그니처 검증 실패 — 위조 요청 의심")
        return {"error": "Invalid signature"}, 400

    try:
        body = await request.json()
    except Exception:
        logger.error("❌ 웹훅 body JSON 파싱 실패")
        return {"received": True}

    event_type = body.get("type", "")
    data = body.get("data", {})
    payment_id = data.get("paymentId")
    timestamp = body.get("timestamp", "")

    logger.info(f"📨 PortOne 웹훅 수신: {event_type} | paymentId={payment_id} | ts={timestamp}")

    # ─── Transaction.Paid: 결제 완료 (누락 복구) ──────────────
    if event_type == "Transaction.Paid" and payment_id:
        try:
            api_secret = os.getenv("PORTONE_API_SECRET", PORTONE_API_SECRET)
            async with httpx.AsyncClient() as client:
                response = await client.get(
                    f"{PORTONE_API_BASE}/payments/{payment_id}",
                    headers={
                        "Authorization": f"PortOne {api_secret}",
                        "Content-Type": "application/json",
                    },
                )

            if response.status_code != 200:
                logger.error(f"결제 조회 실패: {response.status_code}")
                return {"received": True}

            payment_data = response.json()
            status = payment_data.get("status")

            if status != "PAID":
                logger.warning(f"결제 상태 불일치: 웹훅=Paid, API={status}")
                return {"received": True}

            paid_amount = payment_data.get("amount", {}).get("total", 0)

            # paymentId에서 planId 추출 (SPI_{planId}_{timestamp}_{random})
            plan_id = None
            for known_pid in PLANS.keys():
                if payment_id.startswith(f"SPI_{known_pid}_"):
                    plan_id = known_pid
                    break

            plan = PLANS.get(plan_id) if plan_id else None

            if not plan:
                logger.warning(f"플랜 식별 불가: paymentId={payment_id}")
                return {"received": True}

            monthly_price = plan["price"]
            annual_price = round(monthly_price * 0.8) * 12
            valid_amounts = [monthly_price, annual_price, 1500, 3900, 9900, 26000, 29900, 35100, 39000, 49000]
            if paid_amount not in valid_amounts:
                logger.error(f"⚠️ 금액 불일치 (웹훅): 결제={paid_amount}, 플랜={plan['price']}")
                return {"received": True}

            from app.models.user_db import get_payment_by_portone_id
            existing = None
            try:
                existing = await get_payment_by_portone_id(payment_id)
            except Exception:
                pass

            if existing:
                logger.info(f"✅ 이미 처리된 결제 (중복 웹훅 무시): {payment_id}")
                return {"received": True}

            customer = payment_data.get("customer", {}) or {}
            user_email = customer.get("email", "")
            buyer_name = customer.get("name") or customer.get("fullName") or ""
            buyer_phone = customer.get("phoneNumber") or ""

            if user_email:
                from app.models.user_db import get_user_by_email
                try:
                    user = await get_user_by_email(user_email)
                    if user:
                        user_id = user.get("id") or user.get("uid")
                        sub_days = plan.get("duration_days", 30)
                        expires_at = (datetime.utcnow() + timedelta(days=sub_days)).isoformat()

                        user_updates = {
                            "tier": plan["tier"],
                            "subscription_plan": plan_id,
                            "subscription_expires_at": expires_at,
                            "subscription_cancel_requested": False,
                            "portone_payment_id": payment_id,
                        }
                        if buyer_name:
                            user_updates["full_name"] = buyer_name
                        if buyer_phone:
                            user_updates["phone"] = buyer_phone
                        await update_user(user_id, user_updates)

                        await create_payment({
                            "user_id": user_id,
                            "plan_id": plan_id,
                            "amount": paid_amount,
                            "currency": plan["currency"],
                            "portone_payment_id": payment_id,
                            "payment_method": payment_data.get("method", {}).get("type", "CARD"),
                            "buyer_name": buyer_name,
                            "buyer_phone": buyer_phone,
                            "status": "completed",
                            "source": "webhook",
                        })

                        logger.info(f"✅ 웹훅으로 결제 복구 완료: user={user_id}, plan={plan_id}")
                except Exception as e:
                    logger.error(f"웹훅 결제 복구 실패: {e}")

        except Exception as e:
            logger.error(f"Transaction.Paid 웹훅 처리 오류: {e}")

    # ─── Transaction.Cancelled: 결제 취소/환불 ────────────────
    elif event_type in ("Transaction.Cancelled", "Transaction.PartialCancelled") and payment_id:
        try:
            from app.models.user_db import get_user_by_payment_id
            try:
                user = await get_user_by_payment_id(payment_id)
                if user:
                    user_id = user.get("id") or user.get("uid")
                    await update_user(user_id, {
                        "tier": "free",
                        "subscription_plan": None,
                        "subscription_expires_at": None,
                    })
                    logger.info(f"🔄 결제 취소 → tier 다운그레이드: user={user_id}")
            except Exception:
                pass

            logger.info(f"💸 결제 취소 웹훅 처리: {payment_id} ({event_type})")

        except Exception as e:
            logger.error(f"Transaction.Cancelled 웹훅 처리 오류: {e}")

    # ─── Transaction.Failed: 결제 실패 ───────────────────────
    elif event_type == "Transaction.Failed":
        logger.warning(f"❌ 결제 실패 웹훅: paymentId={payment_id}")

    else:
        logger.info(f"ℹ️ 미처리 웹훅 이벤트: {event_type}")

    return {"received": True}
