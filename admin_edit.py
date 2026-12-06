"""Temporary public editing for replies and standalone course reviews."""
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
    teachers: Annotated[list[Annotated[str, Field(max_length=160)]] | None, Field(max_length=20)] = None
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


def linked_teachers(teacher, teachers, course_name):
    names = []
    for value in (teachers if teachers is not None else [teacher]):
        name = (value or "").strip()
        if name.endswith("老師"):
            name = name[:-2].strip()
        if name and name != "未提供教師" and name not in names:
            names.append(name)
    if not names:
        raise HTTPException(422, "請至少填寫一位授課教師。")
    if course_name and len(names) != 1:
        raise HTTPException(422, "有明確課名時請只選該課的授課教師；多位教師的一般心得請將課名留白。")
    return names


def reply_edits_enabled():
    # Temporary maintenance window, explicitly opened for data cleanup.
    # Set ENABLE_REPLY_EDITS=0 and redeploy to disable all reply edits.
    return os.getenv("ENABLE_REPLY_EDITS", "1") == "1"


def register_reply_edit_routes(app, engine, questions, reviews, get_course, review_columns, write_guard):
    @app.patch("/api/questions/{qid}/replies/{rid}")
    def edit_reply(qid: str, rid: str, body: ReplyEdit, request: Request, response: Response):
        if not reply_edits_enabled():
            raise HTTPException(403, "留言編輯功能已關閉。")
        write_guard(request)
        recommend = body.reply_type == "recommend"
        name = (body.name or "").strip()
        if name in ("教師心得（未指定課程）", "教師心得(未指定課程)"):
            name = ""
        names = linked_teachers(body.teacher, body.teachers, name) if recommend else []
        teacher = names[0] if names else ""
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
            available = review_columns(conn)
            supported = "recommendation" in available
            if "teacher_names" in available:
                values["teacher_names"] = None
            if recommend and not name:
                if "teacher_names" not in available:
                    raise HTTPException(503, "教師心得尚未啟用。")
                values["teacher_names"] = names
            if supported:
                values["recommendation"] = None
            if recommend and name:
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


def register_review_edit_routes(app, engine, reviews, review_model, get_course, review_columns, write_guard):
    @app.patch("/api/reviews/{rid}")
    def edit_review(rid: str, body: review_model, request: Request, response: Response):
        if not reply_edits_enabled():
            raise HTTPException(403, "心得編輯功能已關閉。")
        write_guard(request)
        if not (body.content and body.content.strip()) and not any(
            v is not None for v in (body.cool, body.sweet, body.recommendation, body.grade)
        ):
            raise HTTPException(422, "請填寫心得或修課資訊。")
        with engine.begin() as conn:
            # Only standalone published reviews may use this endpoint.
            # Question-linked reviews must use the existing scoped reply endpoint.
            target = conn.execute(
                select(reviews.c.id, reviews.c.status)
                .where(reviews.c.id == rid, reviews.c.question_id.is_(None),
                       reviews.c.status == "published")
                .with_for_update()
            ).mappings().one_or_none()
            if target is None:
                raise HTTPException(404, "找不到這則公開的獨立心得。")
            values = body.model_dump(exclude={"name", "teacher"})
            values["year"] = (body.year or "").strip() or None
            if "source_url" not in body.model_fields_set:
                values.pop("source_url", None)
            available = review_columns(conn)
            if "recommendation" not in available:
                if body.recommendation is not None:
                    raise HTTPException(503, "推薦程度欄位尚未啟用。")
                values.pop("recommendation", None)
            name = (body.name or "").strip()
            if not name:
                if "teacher_names" not in available:
                    raise HTTPException(503, "教師心得尚未啟用。")
                values["teacher_names"] = linked_teachers(body.teacher, None, "")
                values["course_id"] = None
            else:
                if "teacher_names" in available:
                    values["teacher_names"] = None
                values["course_id"] = get_course(conn, name, body.teacher)
            # Preserve the original id, created_at, question_id, and status.
            conn.execute(update(reviews).where(reviews.c.id == rid).values(**values))
        response.headers["Cache-Control"] = "no-store"
        return {"id": rid, "course_id": values["course_id"], "status": target["status"]}


def register_question_edit_routes(app, engine, questions, question_model, write_guard):
    @app.patch("/api/questions/{qid}")
    def edit_question(qid: str, body: question_model, request: Request, response: Response):
        if not reply_edits_enabled():
            raise HTTPException(403, "請益編輯功能已關閉。")
        write_guard(request)
        with engine.begin() as conn:
            target = conn.execute(
                select(questions.c.id, questions.c.status)
                .where(questions.c.id == qid, questions.c.status == "published")
                .with_for_update()
            ).mappings().one_or_none()
            if target is None:
                raise HTTPException(404, "找不到這篇公開請益。")
            # Preserve identity, visibility and linked reviews. Only update the
            # original timestamp if an explicitly supplied date has been validated.
            values = {"title": body.title, "content": body.content}
            if body.created_at is not None:
                values["created_at"] = body.created_at
            conn.execute(update(questions).where(questions.c.id == qid).values(**values))
        response.headers["Cache-Control"] = "no-store"
        return {"id": qid, "status": target["status"]}
