"""Local SQLite or hosted Supabase PostgreSQL. No seed data."""
import os
import re
from pathlib import Path
from uuid import uuid4
from datetime import datetime, timezone
from typing import Annotated, Literal
from urllib.parse import urlsplit
from fastapi import FastAPI, HTTPException, Request
from fastapi.staticfiles import StaticFiles
from seo_pages import register_seo_routes
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import create_engine, MetaData, Table, Column, String, Text, Integer, BigInteger, ForeignKey, UniqueConstraint, CheckConstraint, select, insert, event, inspect, JSON
from sqlalchemy.exc import IntegrityError
from sqlalchemy.engine import make_url
from sqlalchemy.pool import NullPool
from sqlalchemy.dialects.postgresql import JSONB
from admin_edit import register_reply_edit_routes, register_review_edit_routes, register_question_edit_routes, reply_edits_enabled, ReviewTarget, resolve_review_targets, review_has_data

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
    Column("additional_targets", JSON(none_as_null=True).with_variant(JSONB(none_as_null=True), "postgresql")),
    Column("year", String(160)), Column("content", Text),
    Column("cool", Integer), Column("sweet", Integer), Column("recommendation", Integer),
    Column("grade", String(10)), Column("source_url", String(2048)),
    Column("created_at", String(40), nullable=False),
    Column("status", String(16), nullable=False, default="pending"),
    CheckConstraint("cool BETWEEN 1 AND 5"), CheckConstraint("sweet BETWEEN 1 AND 5"),
    CheckConstraint("recommendation BETWEEN 1 AND 5", name="ck_reviews_recommendation"),
    CheckConstraint("course_id IS NOT NULL OR question_id IS NOT NULL OR teacher_names IS NOT NULL", name="ck_reviews_course_or_question"),
    CheckConstraint("teacher_names IS NULL OR course_id IS NULL", name="ck_reviews_teacher_only"),
    CheckConstraint("reply_order IS NULL OR (reply_order>0 AND question_id IS NOT NULL)", name="ck_reviews_reply_order"),
    CheckConstraint("additional_targets IS NULL OR course_id IS NOT NULL OR teacher_names IS NOT NULL", name="ck_reviews_target_primary"))
site_stats = Table("site_stats", metadata,
    Column("id", Integer, primary_key=True),
    Column("views", BigInteger, nullable=False, default=0),
    CheckConstraint("id = 1"), CheckConstraint("views >= 0"))
developer_note = Table("developer_note", metadata,
    Column("id", Integer, primary_key=True),
    Column("content", Text, nullable=False),
    Column("images", JSON().with_variant(JSONB(), "postgresql"), nullable=False),
    Column("updated_at", String(40), nullable=False),
    CheckConstraint("id = 1"))
app = FastAPI(title="NTUE Radar")
def init():
    metadata.create_all(engine)
    with engine.begin() as conn:
        if conn.execute(select(site_stats.c.id).where(site_stats.c.id == 1)).scalar_one_or_none() is None:
            conn.execute(insert(site_stats).values(id=1, views=0))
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

class Review(ReviewTarget):
    content: Annotated[str | None, Field(max_length=10000)] = None
    source_url: Annotated[str | None, Field(max_length=2048)] = None
    targets: Annotated[list[ReviewTarget] | None, Field(min_length=1, max_length=20)] = None

    @field_validator("source_url")
    @classmethod
    def url_valid(cls, v):
        if v and (urlsplit(v).scheme not in ("https","http") or not urlsplit(v).hostname):
            raise ValueError("請提供 HTTP 或 HTTPS 網址")
        return v


class LinkedReply(Review):
    teachers: Annotated[list[Annotated[str, Field(max_length=160)]] | None, Field(max_length=20)] = None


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

@app.post("/api/visit")
def visit(request: Request):
    # Anonymous aggregate counter, independent of submission settings.
    origin = request.headers.get("origin")
    if origin and urlsplit(origin).netloc != request.headers.get("host"):
        raise HTTPException(403, "來源不符。")
    with engine.begin() as conn:
        count = conn.execute(site_stats.update().where(site_stats.c.id == 1)
                             .values(views=site_stats.c.views + 1)
                             .returning(site_stats.c.views)).scalar_one()
    return {"views": count}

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
            r.setdefault("additional_targets", None)
        qids = {q["id"] for q in qs}
        rs = [r for r in rs if r["question_id"] is None or r["question_id"] in qids]
        comments = [r for r in rs if r["course_id"] is None]
        rs = [r for r in rs if r["course_id"] is not None]
        ids = {r["course_id"] for r in rs}
        ids.update(t["course_id"] for r in [*rs, *comments]
                   for t in (r["additional_targets"] or [])
                   if isinstance(t, dict) and t.get("course_id"))
        cs = [dict(r) for r in conn.execute(select(courses).where(courses.c.id.in_(ids)).order_by(courses.c.name)).mappings()]
    return {"courses":cs,"questions":qs,"reviews":rs,"comments":comments,"reply_edit_enabled":reply_edits_enabled() and writes_enabled(),"teacher_only_enabled":"teacher_names" in available,"multi_target_enabled":"additional_targets" in available}

@app.post("/api/questions",status_code=201)
def question(body: Question, request: Request):
    write_guard(request)
    qid = uid()
    with engine.begin() as conn:
        conn.execute(insert(questions).values(id=qid,**body.model_dump(),created_at=now(),status=status()))
    return {"id":qid,"status":status()}

def save_review(body, qid=None):
    if (qid and not (body.content and body.content.strip())) or not review_has_data(body):
        raise HTTPException(422, "請填寫心得或修課資訊；留言必須包含文字。")
    with engine.begin() as conn:
        if qid and not conn.execute(select(questions.c.id).where((questions.c.id==qid)&(questions.c.status=="published"))).scalar_one_or_none():
            raise HTTPException(404, "找不到請益貼文。")
        available = review_columns(conn)
        values = resolve_review_targets(conn, body, get_course, available, linked=bool(qid))
        rid, visibility = uid(), status()
        conn.execute(insert(reviews).values(id=rid, question_id=qid, created_at=now(),
                     status=visibility, content=body.content, source_url=body.source_url, **values))
    return {"id":rid,"course_id":values["course_id"],"status":visibility}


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


def developer_note_edits_enabled():
    # Temporarily allow public edits of the developer note only.
    # Set ENABLE_DEVELOPER_NOTE_EDITS=0 to close editing again.
    return os.getenv("ENABLE_DEVELOPER_NOTE_EDITS", "1") == "1"


class DeveloperNoteEdit(BaseModel):
    content: Annotated[str, Field(min_length=1, max_length=25000)]
    images: Annotated[dict[str, str], Field(max_length=10)]

@app.get("/api/developer-note")
def read_developer_note():
    with engine.connect() as conn:
        row = conn.execute(select(developer_note.c.content, developer_note.c.images).where(developer_note.c.id == 1)).mappings().first()
    data = dict(row) if row else {"content": None, "images": {}}
    return {**data, "edit_enabled": developer_note_edits_enabled() and writes_enabled()}

@app.put("/api/developer-note")
def update_developer_note(body: DeveloperNoteEdit, request: Request):
    if not developer_note_edits_enabled():
        raise HTTPException(403, "開發者小記編輯功能已關閉。")
    write_guard(request)
    if not body.content.strip():
        raise HTTPException(422, "文章不得空白。")
    if sum(len(value) for value in body.images.values()) > 1500000:
        raise HTTPException(422, "圖片總大小過大。")
    for key, value in body.images.items():
        if not re.fullmatch(r"image-[a-f0-9-]{36}", key) or len(value) > 400000 or not re.fullmatch(r"data:image/webp;base64,[A-Za-z0-9+/=]+", value):
            raise HTTPException(422, "圖片格式錯誤。")
    values = dict(content=body.content.strip(), images=body.images, updated_at=now())
    if engine.dialect.name == "postgresql":
        from sqlalchemy.dialects.postgresql import insert as upsert
    else:
        from sqlalchemy.dialects.sqlite import insert as upsert
    with engine.begin() as conn:
        conn.execute(upsert(developer_note).values(id=1, **values).on_conflict_do_update(index_elements=[developer_note.c.id], set_=values))
    return {"content": values["content"], "images": values["images"], "edit_enabled": True}

# Register public HTML routes before the static mount.
register_seo_routes(app, ROOT, state)

# Register after API routes so the frontend does not shadow the API.
app.mount("/", StaticFiles(directory=ROOT / "frontend", html=True), name="frontend")
