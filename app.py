"""Local SQLite or hosted Supabase PostgreSQL. No seed data."""
import os
from pathlib import Path
from uuid import uuid4
from datetime import datetime, timezone
from typing import Annotated, Literal
from urllib.parse import urlsplit
from fastapi import FastAPI, HTTPException, Request
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import create_engine, MetaData, Table, Column, String, Text, Integer, ForeignKey, UniqueConstraint, CheckConstraint, select, insert, event, inspect, JSON
from sqlalchemy.exc import IntegrityError
from sqlalchemy.engine import make_url
from sqlalchemy.pool import NullPool
from sqlalchemy.dialects.postgresql import JSONB
from admin_edit import register_reply_edit_routes, register_review_edit_routes, register_question_edit_routes, reply_edits_enabled, linked_teachers

ROOT = Path(__file__).resolve().parent
VERCEL = os.getenv("VERCEL") == "1"
database_url = os.getenv("DATABASE_URL")
if VERCEL and not database_url:
    raise RuntimeError("Set DATABASE_URL in the Vercel project environment variables.")
url = database_url or ("sqlite:///" + str(ROOT / "radar.sqlite3"))
if url.startswith("postgres://"):
    url = url.replace("postgres://", "postgresql+psycopg://", 1)
elif url.startswith("postgresql://"):
    url = url.replace("postgresql://", "postgresql+psycopg://", 1)
db_url = make_url(url)
if VERCEL and db_url.get_backend_name() != "postgresql":
    raise RuntimeError("Vercel deployment requires a persistent PostgreSQL database.")
if db_url.get_backend_name() == "postgresql":
    # Supavisor transaction mode provides server-side pooling.
    # Psycopg automatic prepared statements must be disabled for shared transaction pooling.
    if "sslmode" not in db_url.query:
        db_url = db_url.update_query_dict({"sslmode": "require"})
    engine = create_engine(db_url, poolclass=NullPool,
                           connect_args={"prepare_threshold": None, "connect_timeout": 10})
else:
    engine = create_engine(db_url, pool_pre_ping=True)
if engine.dialect.name == "sqlite":
    @event.listens_for(engine, "connect")
    def sqlite_fk(conn, record):
        conn.execute("PRAGMA foreign_keys=ON")

metadata = MetaData()
courses = Table("courses", metadata,
    Column("id", String(32), primary_key=True),
    Column("name", String(160), nullable=False),
    Column("teacher", String(160), nullable=False, default=""),
    UniqueConstraint("name", "teacher"))
questions = Table("questions", metadata,
    Column("id", String(32), primary_key=True),
    Column("title", String(160), nullable=False),
    Column("content", Text),
    Column("created_at", String(40), nullable=False),
    Column("status", String(16), nullable=False, default="pending"))
reviews = Table("reviews", metadata,
    Column("id", String(32), primary_key=True),
    Column("course_id", String(32), ForeignKey("courses.id"), nullable=True, index=True),
    Column("question_id", String(32), ForeignKey("questions.id"), index=True),
    Column("teacher_names", JSON(none_as_null=True).with_variant(JSONB(none_as_null=True), "postgresql")),
    Column("reply_order", Integer),
    Column("year", String(160)), Column("content", Text),
    Column("cool", Integer), Column("sweet", Integer), Column("recommendation", Integer),
    Column("grade", String(10)), Column("source_url", String(2048)),
    Column("created_at", String(40), nullable=False),
    Column("status", String(16), nullable=False, default="pending"),
    CheckConstraint("cool BETWEEN 1 AND 5"), CheckConstraint("sweet BETWEEN 1 AND 5"),
    CheckConstraint("recommendation BETWEEN 1 AND 5", name="ck_reviews_recommendation"),
    CheckConstraint("course_id IS NOT NULL OR question_id IS NOT NULL OR teacher_names IS NOT NULL", name="ck_reviews_course_or_question"),
    CheckConstraint("teacher_names IS NULL OR course_id IS NULL", name="ck_reviews_teacher_only"),
    CheckConstraint("reply_order IS NULL OR (reply_order>0 AND question_id IS NOT NULL)", name="ck_reviews_reply_order"))
app = FastAPI(title="NTUE Radar")
def init():
    metadata.create_all(engine)
@app.on_event("startup")
def startup():
    # The hosted schema is provisioned separately in Supabase SQL Editor.
    # Do not run DDL on each cold start.
    if engine.dialect.name == "sqlite":
        init()

def uid(): return uuid4().hex
def now(): return datetime.now(timezone.utc).isoformat()
def writes_enabled():
    hosted = VERCEL or engine.dialect.name != "sqlite" or bool(os.getenv("RENDER")) or bool(os.getenv("DATABASE_URL"))
    return os.getenv("ENABLE_WRITES", "0" if hosted else "1") == "1"

def write_guard(request: Request):
    if not writes_enabled():
        raise HTTPException(403, "目前尚未開放投稿。")
    # Browser cross-origin write protection; not a replacement for authentication.
    origin = request.headers.get("origin")
    if origin and urlsplit(origin).netloc != request.headers.get("host"):
        raise HTTPException(403, "來源不符。")
def status():
    # Anonymous submissions publish immediately when writes are enabled.
    # Set REQUIRE_MODERATION=1 to restore review-before-publish mode.
    return "pending" if os.getenv("REQUIRE_MODERATION", "0") == "1" else "published"

class Question(BaseModel):
    title: Annotated[str, Field(min_length=1, max_length=160)]
    content: Annotated[str | None, Field(max_length=10000)] = None
    @field_validator("title")
    @classmethod
    def title_valid(cls, v):
        if not v.strip(): raise ValueError("標題不得空白")
        return v.strip()

class QuestionEdit(Question):
    # Optional for compatibility: editing only the text preserves the original date.
    created_at: Annotated[str | None, Field(max_length=40)] = None

    @field_validator("created_at")
    @classmethod
    def date_valid(cls, v):
        if v is None:
            return None
        try:
            value = datetime.fromisoformat(v)
            if value.utcoffset() is None:
                raise ValueError("missing timezone")
            return value.astimezone(timezone.utc).isoformat(timespec="seconds")
        except (ValueError, OverflowError):
            raise ValueError("請提供有效的發文日期及時間（含時區）。")


class CasualComment(BaseModel):
    content: Annotated[str, Field(min_length=1, max_length=10000)]
    source_url: Annotated[str | None, Field(max_length=2048)] = None
    @field_validator("content")
    @classmethod
    def content_valid(cls, v):
        if not v.strip():
            raise ValueError("留言不得空白")
        return v
    @field_validator("source_url")
    @classmethod
    def source_valid(cls, v):
        if v and (urlsplit(v).scheme not in ("https", "http") or not urlsplit(v).hostname):
            raise ValueError("請提供 HTTP 或 HTTPS 網址")
        return v

class Review(BaseModel):
    name: Annotated[str | None, Field(max_length=160)] = None
    teacher: Annotated[str | None, Field(max_length=160)] = None
    year: Annotated[str | None, Field(max_length=160)] = None
    content: Annotated[str | None, Field(max_length=10000)] = None
    cool: Annotated[int | None, Field(ge=1, le=5, strict=True)] = None
    sweet: Annotated[int | None, Field(ge=1, le=5, strict=True)] = None
    recommendation: Annotated[int | None, Field(ge=1, le=5, strict=True)] = None
    grade: Literal["0–59","60–69","70–79","80–84","85–89","90–95","96–100"] | None = None
    source_url: Annotated[str | None, Field(max_length=2048)] = None
    @field_validator("name")
    @classmethod
    def name_valid(cls, v):
        name = (v or "").strip()
        return None if name in ("", "教師心得（未指定課程）", "教師心得(未指定課程)") else name
    @field_validator("source_url")
    @classmethod
    def url_valid(cls, v):
        if v and (urlsplit(v).scheme not in ("https","http") or not urlsplit(v).hostname):
            raise ValueError("請提供 HTTP 或 HTTPS 網址")
        return v

class LinkedReply(Review):
    name: Annotated[str | None, Field(max_length=160)] = None
    teachers: Annotated[list[Annotated[str, Field(max_length=160)]] | None, Field(max_length=20)] = None

    @field_validator("name")
    @classmethod
    def name_valid(cls, v):
        name = (v or "").strip()
        return None if name in ("", "教師心得（未指定課程）", "教師心得(未指定課程)") else name

def get_course(conn, name, teacher):
    teacher = (teacher or "").strip()
    where = (courses.c.name == name) & (courses.c.teacher == teacher)
    existing = conn.execute(select(courses.c.id).where(where)).scalar_one_or_none()
    if existing: return existing
    # A trailing honorific must not create a duplicate course/teacher combination.
    if teacher:
        alternate = teacher[:-2].strip() if teacher.endswith("老師") else teacher + "老師"
        if alternate:
            existing = conn.execute(select(courses.c.id).where(
                (courses.c.name == name) & (courses.c.teacher == alternate))).scalar_one_or_none()
            if existing: return existing
    cid = uid()
    try:
        with conn.begin_nested():
            conn.execute(insert(courses).values(id=cid,name=name,teacher=teacher))
    except IntegrityError:
        return conn.execute(select(courses.c.id).where(where)).scalar_one()
    return cid

def review_columns(conn):
    return {c["name"] for c in inspect(conn).get_columns("reviews")}

def has_recommendation(conn):
    return "recommendation" in review_columns(conn)

@app.get("/api/state")
def state():
    with engine.connect() as conn:
        qs = [dict(r) for r in conn.execute(select(questions).where(questions.c.status=="published").order_by(questions.c.created_at.desc())).mappings()]
        # Keep the public site readable while the additive migration is pending.
        available = review_columns(conn)
        columns = [c for c in reviews.c if c.name in available]
        rs = [dict(r) for r in conn.execute(select(*columns).where(reviews.c.status=="published").order_by(reviews.c.created_at.desc())).mappings()]
        for r in rs:
            r.setdefault("recommendation", None)
            r.setdefault("teacher_names", None)
            r.setdefault("reply_order", None)
        qids = {q["id"] for q in qs}
        rs = [r for r in rs if r["question_id"] is None or r["question_id"] in qids]
        comments = [r for r in rs if r["course_id"] is None]
        rs = [r for r in rs if r["course_id"] is not None]
        ids = {r["course_id"] for r in rs}
        cs = [dict(r) for r in conn.execute(select(courses).where(courses.c.id.in_(ids)).order_by(courses.c.name)).mappings()]
    return {"courses":cs,"questions":qs,"reviews":rs,"comments":comments,"reply_edit_enabled":reply_edits_enabled() and writes_enabled(),"teacher_only_enabled":"teacher_names" in available}

@app.post("/api/questions",status_code=201)
def question(body: Question, request: Request):
    write_guard(request)
    qid = uid()
    with engine.begin() as conn:
        conn.execute(insert(questions).values(id=qid,**body.model_dump(),created_at=now(),status=status()))
    return {"id":qid,"status":status()}

def save_review(body, qid=None):
    name = (body.name or "").strip()
    names = linked_teachers(body.teacher, getattr(body, "teachers", None), name) if qid or not name else []
    teacher = names[0] if names else (body.teacher or "").strip()
    if not (body.content and body.content.strip()) and (qid or not any(v is not None for v in (body.cool,body.sweet,body.recommendation,body.grade))):
        raise HTTPException(422,"請填寫心得或修課資訊；留言必須包含文字。")
    with engine.begin() as conn:
        if qid and not conn.execute(select(questions.c.id).where((questions.c.id==qid)&(questions.c.status=="published"))).scalar_one_or_none():
            raise HTTPException(404,"找不到請益貼文。")
        values = body.model_dump(exclude={"name","teacher","teachers"})
        available = review_columns(conn)
        if not name:
            if "teacher_names" not in available:
                raise HTTPException(503, "教師心得尚未啟用。")
            values["teacher_names"] = names
            if qid:
                for key in ("year", "cool", "sweet", "grade", "recommendation"):
                    values.pop(key, None)
            cid = None
        else:
            cid = get_course(conn, name, teacher)
        if values.get("recommendation") is None:
            values.pop("recommendation", None)
        elif "recommendation" not in available:
            raise HTTPException(503, "五星推薦程度尚未啟用，請管理員先執行資料庫更新。")
        rid=uid()
        conn.execute(insert(reviews).values(id=rid,course_id=cid,question_id=qid,created_at=now(),status=status(),**values))
    return {"id":rid,"course_id":cid,"status":status()}

@app.post("/api/reviews",status_code=201)
def review(body: Review,request: Request):
    write_guard(request)
    return save_review(body)

@app.post("/api/questions/{qid}/replies",status_code=201)
def reply(qid:str,body:LinkedReply,request:Request):
    write_guard(request)
    return save_review(body,qid)

@app.post("/api/questions/{qid}/comments", status_code=201)
def casual_comment(qid: str, body: CasualComment, request: Request):
    write_guard(request)
    rid, visibility = uid(), status()
    try:
        with engine.begin() as conn:
            if not conn.execute(select(questions.c.id).where(
                (questions.c.id == qid) & (questions.c.status == "published")
            )).scalar_one_or_none():
                raise HTTPException(404, "找不到請益貼文。")
            conn.execute(insert(reviews).values(
                id=rid, course_id=None, question_id=qid, content=body.content,
                source_url=body.source_url, created_at=now(), status=visibility))
    except IntegrityError as exc:
        # Existing deployments must apply the additive SQL migration once.
        orig = exc.orig
        diag = getattr(orig, "diag", None)
        if (getattr(orig, "sqlstate", None) == "23502"
                and getattr(diag, "column_name", None) == "course_id") or (
                    engine.dialect.name == "sqlite" and "reviews.course_id" in str(orig)
                ):
            raise HTTPException(503, "輕鬆留言尚未啟用，請管理員先執行資料庫更新。") from exc
        raise
    return {"id": rid, "status": visibility}

register_reply_edit_routes(app, engine, questions, reviews, get_course, review_columns, write_guard)
register_review_edit_routes(app, engine, reviews, Review, get_course, review_columns, write_guard)
register_question_edit_routes(app, engine, questions, QuestionEdit, write_guard)

# Register after API routes so the frontend does not shadow the API.
app.mount("/", StaticFiles(directory=ROOT / "frontend", html=True), name="frontend")
