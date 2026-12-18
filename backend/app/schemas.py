import re

from pydantic import BaseModel, field_validator

BUDGETS = frozenset(
    {
        "Не определён",
        "До 50 000 ₽",
        "50 000-150 000 ₽",
        "150 000-500 000 ₽",
        "500 000-1 500 000 ₽",
        "Более 1 500 000 ₽",
    }
)

CONTACT_METHODS = frozenset({"Телефон", "Эл. почта", "Telegram", "WhatsApp"})

DEVICES = frozenset({"mobile", "tablet", "desktop", "unknown"})


def clip(value: str, limit: int) -> str:
    return value.replace("\x00", "").strip()[:limit]


class Metrics(BaseModel):
    user_agent: str = ""
    referrer: str = ""
    language: str = ""
    screen_width: int | None = None
    screen_height: int | None = None
    timezone: str = ""
    page_url: str = ""
    utm_source: str = ""
    utm_medium: str = ""
    utm_campaign: str = ""
    utm_term: str = ""
    utm_content: str = ""

    @field_validator(
        "user_agent",
        "referrer",
        "language",
        "timezone",
        "page_url",
        "utm_source",
        "utm_medium",
        "utm_campaign",
        "utm_term",
        "utm_content",
        mode="before",
    )
    @classmethod
    def clip_text(cls, value: object, info) -> str:
        limits = {
            "user_agent": 500,
            "referrer": 1000,
            "language": 40,
            "timezone": 80,
            "page_url": 1000,
            "utm_source": 200,
            "utm_medium": 200,
            "utm_campaign": 200,
            "utm_term": 200,
            "utm_content": 200,
        }
        if value is None:
            return ""
        return clip(str(value), limits[info.field_name])

    @field_validator("screen_width", "screen_height", mode="before")
    @classmethod
    def screen(cls, value: object) -> int | None:
        if value is None or value == "":
            return None
        try:
            number = int(value)
        except (TypeError, ValueError):
            return None
        if number < 0 or number > 20000:
            return None
        return number


class ClientAnalysis(BaseModel):
    device: str = "unknown"
    has_utm: bool = False
    contact_channels: int = 0
    local_hour: int | None = None

    @field_validator("device", mode="before")
    @classmethod
    def device_name(cls, value: object) -> str:
        name = clip(str(value or ""), 20).lower()
        if name not in DEVICES:
            return "unknown"
        return name

    @field_validator("contact_channels", mode="before")
    @classmethod
    def channels(cls, value: object) -> int:
        try:
            number = int(value)
        except (TypeError, ValueError):
            return 0
        return min(2, max(0, number))

    @field_validator("local_hour", mode="before")
    @classmethod
    def hour(cls, value: object) -> int | None:
        if value is None or value == "":
            return None
        try:
            number = int(value)
        except (TypeError, ValueError):
            return None
        if number < 0 or number > 23:
            return None
        return number


class LeadIn(BaseModel):
    name: str
    phone: str | None = None
    email: str | None = None
    company: str | None = None
    business_info: str
    budget: str
    contact_method: str
    comment: str | None = None
    metrics: Metrics = Metrics()
    analysis: ClientAnalysis = ClientAnalysis()

    @field_validator("name", "business_info", mode="before")
    @classmethod
    def required_text(cls, value: object, info) -> str:
        text = clip(str(value or ""), 200 if info.field_name == "name" else 2000)
        if info.field_name == "name" and len(text) < 2:
            raise ValueError("Укажите имя")
        if info.field_name == "business_info" and len(text) < 10:
            raise ValueError("Опишите бизнес и задачу хотя бы в нескольких словах")
        return text

    @field_validator("phone", "email", "company", "comment", mode="before")
    @classmethod
    def optional_text(cls, value: object, info) -> str | None:
        if value is None:
            return None
        limits = {"phone": 40, "email": 200, "company": 200, "comment": 4000}
        text = clip(str(value), limits[info.field_name])
        return text or None

    @field_validator("phone")
    @classmethod
    def phone_digits(cls, value: str | None) -> str | None:
        if value is None:
            return None
        digits = re.sub(r"\D", "", value)
        if len(digits) < 10 or len(digits) > 15:
            raise ValueError("Укажите телефон полностью")
        return value

    @field_validator("email")
    @classmethod
    def email_shape(cls, value: str | None) -> str | None:
        if value is None:
            return None
        if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", value):
            raise ValueError("Укажите почту в формате name@example.com")
        return value.lower()

    @field_validator("budget")
    @classmethod
    def budget_choice(cls, value: str) -> str:
        if value not in BUDGETS:
            raise ValueError("Выберите бюджет из списка")
        return value

    @field_validator("contact_method")
    @classmethod
    def contact_choice(cls, value: str) -> str:
        if value not in CONTACT_METHODS:
            raise ValueError("Выберите способ связи")
        return value

    def require_contact(self) -> None:
        if not self.phone and not self.email:
            raise ValueError("Укажите телефон или электронную почту")


def server_analysis(lead: LeadIn) -> dict:
    width = lead.metrics.screen_width
    if width is None:
        device = "unknown"
    elif width < 768:
        device = "mobile"
    elif width < 1024:
        device = "tablet"
    else:
        device = "desktop"

    metrics = lead.metrics
    has_utm = any(
        (
            metrics.utm_source,
            metrics.utm_medium,
            metrics.utm_campaign,
            metrics.utm_term,
            metrics.utm_content,
        )
    )
    channels = int(bool(lead.phone)) + int(bool(lead.email))
    return {
        "device": device,
        "has_utm": has_utm,
        "contact_channels": channels,
        "has_referrer": bool(metrics.referrer),
    }
