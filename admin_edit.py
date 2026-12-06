"""Temporary public editing for replies and standalone course reviews."""
import os
from typing import Annotated, Literal

from fastapi import HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import select, update


class ReviewTarget(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: Annotated[str | None, Field(max_length=160)] = None
    teacher: Annotated[str | None, Field(max_length=160)] = None
    year: Annotated[str | None, Field(max_length=160)] = None
    cool: Annotated[int | None, Field(ge=1, le=5, strict=True)] = None
    sweet: Annotated[int | None, Field(ge=1, le=5, strict=True)] = None
    recommendation: Annotated[int | None, Field(ge=1, le=5, strict=True)] = None
    grade: Literal["0–59","60–69","70–79","80–84","85–89","90–95","96–100"] | None = None

    @field_validator("name")
    @classmethod
    def name_valid(cls, v):
        name = (v or "").strip()
        return None if name in ("", "教師心得（未指定課程）", "教師心得(未指定課程)") else name


class ReplyEdit(ReviewTarget):
    reply_type: Literal["casual", "recommend"]
    content: Annotated[str, Field(min_length=1, max_length=10000)]
    teachers: Annotated[list[Annotated[str, Field(max_length=160)]] | None, Field(max_length=20)] = None
    targets: Annotated[list[ReviewTarget] | None, Field(min_length=1, max_length=20)] = None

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

def review_has_data(body):
    return bool(body.content and body.content.strip()) or any(
        value is not None for target in (body.targets or [body])
        for value in (target.cool, target.sweet, target.recommendation, target.grade))


def resolve_review_targets(conn, body, get_course, available, *, linked=False, casual=False):
    """One canonical review, with primary target in legacy columns and independent extra targets."""
    empty = dict(course_id=None, teacher_names=None, year=None, cool=None,
                 sweet=None, recommendation=None, grade=None)
    groups = []
    if not casual:
        targets = body.targets or [body]
        if len(targets) > 1 and "additional_targets" not in available:
            raise HTTPException(503, "多課程心得尚未啟用。")
        seen_courses, seen_teachers = set(), set()
        for target in targets:
            name = target.name
            supplied_names = getattr(body, "teachers", None) if body.targets is None else None
            if linked or not name or len(targets) > 1:
                names = linked_teachers(target.teacher, supplied_names, name)
            else:
                teacher = (target.teacher or "").strip()
                names = [teacher] if teacher else []
            teacher = names[0] if names else ""
            item = dict(empty)
            if name:
                cid = get_course(conn, name, teacher)
                if cid in seen_courses:
                    raise HTTPException(422, "同一課程與教師組合不可重複新增。")
                seen_courses.add(cid)
                item["course_id"] = cid
            else:
                if "teacher_names" not in available:
                    raise HTTPException(503, "教師心得尚未啟用。")
                if seen_teachers.intersection(names):
                    raise HTTPException(422, "同一位未指定課程的教師不可重複新增。")
                seen_teachers.update(names)
                item["teacher_names"] = names
            if name or not linked:
                item.update(year=(target.year or "").strip() or None,
                            cool=target.cool, sweet=target.sweet,
                            recommendation=target.recommendation, grade=target.grade)
            if item["recommendation"] is not None and "recommendation" not in available:
                raise HTTPException(503, "推薦程度欄位尚未啟用。")
            groups.append(item)
    values = dict(groups[0] if groups else empty)
    if "teacher_names" not in available:
        values.pop("teacher_names", None)
    if "recommendation" not in available:
        values.pop("recommendation", None)
    if "additional_targets" in available:
        values["additional_targets"] = groups[1:] or None
    return values


def editable_review_columns(reviews, available):
    cols = [reviews.c.id, reviews.c.status]
    if "additional_targets" in available:
        cols.append(reviews.c.additional_targets)
    return cols


def guard_target_edit(target, body, casual=False):
    if not casual and target.get("additional_targets") and body.targets is None:
        raise HTTPException(409, "這則心得包含多組課程，請重新整理後再編輯。")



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
        with engine.begin() as conn:
            available = review_columns(conn)
            target = conn.execute(
                select(*editable_review_columns(reviews, available))
                .join(questions, reviews.c.question_id == questions.c.id)
                .where(reviews.c.id == rid, reviews.c.question_id == qid,
                       reviews.c.status == "published", questions.c.status == "published")
                .with_for_update()
            ).mappings().one_or_none()
            if target is None:
                raise HTTPException(404, "找不到這則公開留言。")
            guard_target_edit(target, body, casual=not recommend)
            values = resolve_review_targets(conn, body, get_course, available,
                                            linked=True, casual=not recommend)
            values["content"] = body.content
            conn.execute(update(reviews).where(reviews.c.id == rid, reviews.c.question_id == qid).values(**values))
        response.headers["Cache-Control"] = "no-store"
        return {"id": rid, "course_id": values["course_id"], "status": target["status"]}


def register_review_edit_routes(app, engine, reviews, review_model, get_course, review_columns, write_guard):
    @app.patch("/api/reviews/{rid}")
    def edit_review(rid: str, body: review_model, request: Request, response: Response):
        if not reply_edits_enabled():
            raise HTTPException(403, "心得編輯功能已關閉。")
        write_guard(request)
        if not review_has_data(body):
            raise HTTPException(422, "請填寫心得或修課資訊。")
        with engine.begin() as conn:
            available = review_columns(conn)
            target = conn.execute(
                select(*editable_review_columns(reviews, available))
                .where(reviews.c.id == rid, reviews.c.question_id.is_(None),
                       reviews.c.status == "published")
                .with_for_update()
            ).mappings().one_or_none()
            if target is None:
                raise HTTPException(404, "找不到這則公開的獨立心得。")
            guard_target_edit(target, body)
            values = resolve_review_targets(conn, body, get_course, available)
            values["content"] = body.content
            if "source_url" in body.model_fields_set:
                values["source_url"] = body.source_url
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
