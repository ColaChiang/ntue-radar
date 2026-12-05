"""Temporary public reply editing. No changes to the database schema."""
import os
from typing import Annotated, Literal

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


def reply_edits_enabled():
    # Temporary maintenance window, explicitly opened for data cleanup.
    # Set ENABLE_REPLY_EDITS=0 and redeploy to disable all reply edits.
    return os.getenv("ENABLE_REPLY_EDITS", "1") == "1"


def register_reply_edit_routes(app, engine, questions, reviews, get_course, has_recommendation, write_guard):
    @app.patch("/api/questions/{qid}/replies/{rid}")
    def edit_reply(qid: str, rid: str, body: ReplyEdit, request: Request, response: Response):
        if not reply_edits_enabled():
            raise HTTPException(403, "留言編輯功能已關閉。")
        write_guard(request)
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
