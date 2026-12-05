"""Owner-only reply editing. No changes to public posting or database schema."""
import hmac
import os
from typing import Annotated, Literal
from urllib.parse import urlsplit

from fastapi import HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import select, update


class ReplyEdit(BaseModel):
    model_config = ConfigDict(extra="forbid")
    reply_type: Literal["casual", "recommend"]
    content: Annotated[str, Field(min_length=1, max_length=10000)]
    name: Annotated[str | None, Field(max_length=160)] = None
    teacher: Annotated[str | None, Field(max_length=160)] = None
    year: Annotated[str | None, Field(max_length=160)] = None
    cool: Annotated[int | None, Field(ge=1, le=5, strict=True)] = None
    sweet: Annotated[int | None, Field(ge=1, le=5, strict=True)] = None
    recommendation: Annotated[int | None, Field(ge=1, le=5, strict=True)] = None
    grade: Literal["0–59","60–69","70–79","80–84","85–89","90–95","96–100"] | None = None

    @field_validator("content")
    @classmethod
    def nonblank(cls, value):
        if not value.strip():
            raise ValueError("留言不得空白")
        return value


def admin_guard(request: Request):
    secret = os.getenv("ADMIN_EDIT_TOKEN", "")
    # Require a high-entropy secret configured only in the server environment.
    if len(secret) < 32 or len(secret) > 256 or not secret.isascii() or not secret.isprintable() or any(c.isspace() for c in secret):
        raise HTTPException(503, "管理者編輯尚未啟用，請先設定 ADMIN_EDIT_TOKEN。")
    origin = request.headers.get("origin")
    if origin and urlsplit(origin).netloc != request.headers.get("host"):
        raise HTTPException(403, "來源不符。")
    scheme, _, supplied = request.headers.get("authorization", "").partition(" ")
    if scheme.lower() != "bearer" or not hmac.compare_digest(supplied.encode("utf-8"), secret.encode("utf-8")):
        raise HTTPException(401, "管理者密鑰不正確。")


def register_admin_routes(app, engine, questions, reviews, get_course, has_recommendation):
    @app.post("/api/admin/verify")
    def verify(request: Request, response: Response):
        admin_guard(request)
        response.headers["Cache-Control"] = "no-store"
        return {"ok": True}

    @app.patch("/api/admin/questions/{qid}/replies/{rid}")
    def edit_reply(qid: str, rid: str, body: ReplyEdit, request: Request, response: Response):
        admin_guard(request)
        recommend = body.reply_type == "recommend"
        name = (body.name or "").strip()
        teacher = (body.teacher or "").strip()
        if recommend and (not name or not teacher):
            raise HTTPException(422, "推薦課程須填寫課名與授課教師；不確定時請保留輕鬆留言。")
        with engine.begin() as conn:
            # Scope edits to a published reply of this specific published question.
            target = conn.execute(
                select(reviews.c.id, reviews.c.status)
                .join(questions, reviews.c.question_id == questions.c.id)
                .where(reviews.c.id == rid, reviews.c.question_id == qid,
                       reviews.c.status == "published", questions.c.status == "published")
                .with_for_update()
            ).mappings().one_or_none()
            if target is None:
                raise HTTPException(404, "找不到這則公開留言。")
            values = {"content": body.content, "course_id": None,
                      "year": None, "cool": None, "sweet": None, "grade": None}
            supported = has_recommendation(conn)
            if supported:
                values["recommendation"] = None
            if recommend:
                if body.recommendation is not None and not supported:
                    raise HTTPException(503, "請管理員先啟用推薦程度欄位。")
                values.update(course_id=get_course(conn, name, teacher),
                              year=(body.year or "").strip() or None,
                              cool=body.cool, sweet=body.sweet, grade=body.grade)
                if supported:
                    values["recommendation"] = body.recommendation
            # Preserve id, question_id, source_url, created_at and status.
            conn.execute(update(reviews).where(reviews.c.id == rid, reviews.c.question_id == qid).values(**values))
        response.headers["Cache-Control"] = "no-store"
        return {"id": rid, "course_id": values["course_id"], "status": target["status"]}
