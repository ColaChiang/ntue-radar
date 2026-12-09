"""Public HTML routes and canonical sitemap for the existing SPA."""
import json
import os
import re
from datetime import datetime, timezone
from html import escape
from urllib.parse import quote
from fastapi.responses import HTMLResponse, RedirectResponse, Response
from sqlalchemy.exc import SQLAlchemyError

SITE = os.getenv('SEO_SITE_URL', 'https://ntue-one-for-all.vercel.app').rstrip('/')
NAME = '國北選課沒地雷Plus+'
HOME_TITLE = '國北選課沒地雷Plus｜國北教大修課心得與選課建議｜NTUE+'
COURSES_DESC = '想找國北好課、國北涼課？查詢國北推薦課程相關心得，參考教師評價、涼度與甜度。'
NOTE_DESC = '認識 NTUE+（國北選課沒地雷Plus+），了解網站的誕生、匿名心得機制及開發理念。'
LAUNCH = datetime(2026, 12, 4, 16, tzinfo=timezone.utc)
LEGACY_SOURCE = re.compile(r'(?:facebook\.com|fb\.com|fb\.watch|fb\.me)', re.I)


def path_for(kind, ident=None):
    if kind == 'questions':
        return '/'
    return '/' + kind + ('/' + quote(str(ident), safe='') if ident is not None else '')


def link(kind, ident, label):
    return f'<a href="{escape(path_for(kind, ident), quote=True)}">{escape(str(label))}</a>'


def h(value):
    return escape(str(value if value is not None else ''), quote=True)


def script_json(value):
    return json.dumps(value, ensure_ascii=False, separators=(',', ':')).replace('&', '\\u0026').replace('<', '\\u003c').replace('>', '\\u003e').replace('\u2028', '\\u2028').replace('\u2029', '\\u2029')


def text(value, limit=155):
    return ' '.join(str(value or '').split())[:limit]


def teacher_key(value):
    value = str(value or '').strip()
    return (value[:-2].strip() if value.endswith('老師') else value) or '未提供教師'


def teacher_label(value):
    return value if value == '未提供教師' else value + '老師'


def targets(review):
    extra = review.get('additional_targets') or []
    return [t for t in [review, *(extra if isinstance(extra, list) else [])] if isinstance(t, dict) and (t.get('course_id') or t.get('teacher_names'))]


def teacher_names(target):
    return {teacher_key(n) for n in (target.get('teacher_names') or []) if n and teacher_key(n) != '未提供教師'}


def legacy(row):
    if LEGACY_SOURCE.search(' '.join(str(row.get(k) or '') for k in ('source_url', 'content', 'title'))):
        return True
    try:
        date = datetime.fromisoformat(row['created_at'].replace('Z', '+00:00'))
        return date.tzinfo is None or date < LAUNCH
    except (ValueError, TypeError, KeyError, AttributeError):
        return True


class PublicPages:
    def __init__(self, data):
        self.data = data
        self.courses = {c['id']: c for c in data['courses']}
        self.questions = {q['id']: q for q in data['questions']}
        self.reviews = {r['id']: r for r in [*data['reviews'], *data.get('comments', [])]
                        if not r.get('question_id') or r['question_id'] in self.questions}
        self.by_question = {qid: [] for qid in self.questions}
        self.by_course = {cid: [] for cid in self.courses}
        self.by_teacher = {}
        self.teacher_courses = {}
        for cid, course in self.courses.items():
            name = teacher_key(course.get('teacher'))
            self.teacher_courses.setdefault(name, []).append(course)
        for review in self.reviews.values():
            if review.get('question_id') in self.by_question:
                self.by_question[review['question_id']].append(review)
            seen_courses, seen_teachers = set(), set()
            for target in targets(review):
                cid = target.get('course_id')
                if cid in self.by_course and cid not in seen_courses:
                    self.by_course[cid].append((review, target))
                    seen_courses.add(cid)
                for name in teacher_names(target) - seen_teachers:
                    self.by_teacher.setdefault(name, []).append((review, target))
                    seen_teachers.add(name)
        self.names = sorted(set(self.teacher_courses) | set(self.by_teacher))
        self.include_legacy = os.getenv('SEO_INDEX_LEGACY', '0') == '1'

    def permitted(self, row):
        return self.include_legacy or not legacy(row)

    def indexable(self, kind, ident=None):
        if kind in ('questions', 'courses', 'teachers', 'developer-notes'):
            return True
        if kind == 'question':
            q = self.questions.get(ident)
            return bool(q and self.permitted(q) and all(self.permitted(r) for r in self.by_question[ident]))
        if kind == 'review':
            r = self.reviews.get(ident)
            return bool(r and targets(r) and self.permitted(r))
        if kind == 'course':
            rows = self.by_course.get(ident, [])
            return bool(rows and all(self.permitted(r) for r, _ in rows))
        if kind == 'teacher':
            rows = self.by_teacher.get(ident, [])
            return bool((rows or self.teacher_courses.get(ident)) and all(self.permitted(r) for r, _ in rows))
        return False

    def course_label(self, course):
        name = teacher_key(course.get('teacher'))
        return course['name'] + ('｜' + teacher_label(name) if name != '未提供教師' else '')

    def target_label(self, r):
        labels = []
        for target in targets(r):
            course = self.courses.get(target.get('course_id'))
            if course:
                labels.append(self.course_label(course))
            else:
                labels.extend(teacher_label(n) for n in sorted(teacher_names(target)))
        return '、'.join(dict.fromkeys(labels)) or '修課心得'

    def review_html(self, r, target=None, standalone=False):
        target = target or r
        rating = ' · '.join(f'{label}：{h(target[key])}/5' for key, label in [('recommendation', '推薦程度'), ('cool', '涼度'), ('sweet', '甜度')] if isinstance(target.get(key), int) and 1 <= target[key] <= 5)
        if target.get('grade'):
            rating += (' · ' if rating else '') + '修課成績：' + h(target['grade'])
        related = []
        for t in targets(r):
            c = self.courses.get(t.get('course_id'))
            if c:
                related.append(link('course', c['id'], self.course_label(c)))
            else:
                related.extend(link('teacher', n, teacher_label(n)) for n in sorted(teacher_names(t)))
        if r.get('question_id') in self.questions and standalone:
            related.append(link('question', r['question_id'], '原始請益'))
        if not standalone and targets(r):
            related.append(link('review', r['id'], '單篇心得'))
        return (f'<article class="full-review"><div class="review-meta">{h(r.get("year") or str(r.get("created_at") or "")[:10])}</div>'
                f'<p class="review-content">{h(r.get("content"))}</p><div class="metrics">{rating}</div>'
                f'<div class="source">{" · ".join(dict.fromkeys(related))}</div></article>')

    def listing(self, kind):
        if kind == 'questions':
            title = '最新消息(請益)'
            cards = []
            for q in self.questions.values():
                snippet = text(q.get('content'), 180)
                cards.append(f'<article class="feed-row"><h3>{link("question", q["id"], q["title"])}</h3><p class="feed-snippet">{h(snippet)}</p><span class="muted smalltext">{len(self.by_question[q["id"]])} 則留言</span></article>')
            return HOME_TITLE, None, f'<div class="feed-wrap"><h1>{title}</h1><div>{"".join(cards) or "目前尚無請益貼文"}</div></div>'
        if kind == 'courses':
            cards = [f'<article class="card"><h3>{link("course", c["id"], c["name"])}</h3><p>{link("teacher", teacher_key(c.get("teacher")), teacher_label(teacher_key(c.get("teacher"))))}</p><p class="muted smalltext">{len(self.by_course[c["id"]])} 則心得</p></article>' for c in self.courses.values()]
            return '國北教大課程心得｜' + NAME, COURSES_DESC, '<h1>課程心得</h1><div class="grid">' + ''.join(cards) + '</div>'
        cards = [f'<section class="teacher-card"><h3>{link("teacher", name, teacher_label(name))}</h3><p class="muted smalltext">{len(self.teacher_courses.get(name, []))} 門課程</p></section>' for name in self.names]
        return '國北教大教師評價｜' + NAME, '搜尋國北教大教師與課程心得。', '<h1>教師評價</h1><div class="teacher-grid">' + ''.join(cards) + '</div>'

    def detail(self, kind, ident):
        if kind == 'question' and ident in self.questions:
            q = self.questions[ident]
            replies = sorted(self.by_question[ident], key=lambda r: (r.get('reply_order') is None, r.get('reply_order') or 0, r.get('created_at') or ''))
            body = f'<div class="reading-wrap discussion-thread"><section class="panel question-post"><h1>{h(q["title"])}</h1><p class="textbody">{h(q.get("content"))}</p></section><section class="panel"><h2>留言（{len(replies)} 則）</h2>{"".join(self.review_html(r) for r in replies)}</section></div>'
            return q['title'] + '｜' + NAME, text(q.get('content') or q['title']), body
        if kind == 'course' and ident in self.courses:
            c = self.courses[ident]
            label = self.course_label(c)
            rows = self.by_course[ident]
            body = f'<div class="reading-wrap"><div class="detail-head"><h1>{h(c["name"])}</h1><p>{link("teacher", teacher_key(c.get("teacher")), teacher_label(teacher_key(c.get("teacher"))))} · {len(rows)} 則心得</p></div><section class="panel"><h2>修課心得</h2>{"".join(self.review_html(r, t) for r, t in rows)}</section></div>'
            return label + '｜國北教大修課心得｜' + NAME, text(next((r.get('content') for r, _ in rows if r.get('content')), label + '的修課心得')), body
        if kind == 'teacher' and ident in self.names:
            label = teacher_label(ident)
            courses = self.teacher_courses.get(ident, [])
            rows = self.by_teacher.get(ident, [])
            body = f'<div class="reading-wrap"><div class="detail-head"><h1>{h(label)}</h1></div><section class="panel teacher-course-panel"><h2>課程心得</h2><ul>{"".join("<li>" + link("course", c["id"], c["name"]) + "</li>" for c in courses)}</ul></section><section class="panel teacher-notes-panel"><h2>教師心得</h2>{"".join(self.review_html(r, t) for r, t in rows)}</section></div>'
            return label + '｜國北教大教師評價｜' + NAME, text(next((r.get('content') for r, _ in rows if r.get('content')), label + '的課程與教師心得')), body
        if kind == 'review' and ident in self.reviews and targets(self.reviews[ident]):
            r = self.reviews[ident]
            label = self.target_label(r)
            body = f'<div class="reading-wrap"><section class="panel review-full"><h1>{h(label)}｜修課心得</h1>{self.review_html(r, standalone=True)}</section></div>'
            return label + '｜修課心得｜' + NAME, text(r.get('content') or label + '的修課心得'), body
        return None

    def sitemap_paths(self):
        yield from ('/', '/courses', '/teachers', '/developer-notes')
        for kind, values in [('course', self.courses), ('teacher', self.names), ('question', self.questions), ('review', self.reviews)]:
            for ident in values:
                if self.indexable(kind, ident):
                    yield path_for(kind, ident)


def note_body(data, root):
    content = data.get('content')
    if not content:
        source = (root / 'frontend' / 'developer-notes.js').read_text(encoding='utf-8')
        match = re.fullmatch(r'\s*export const defaultDeveloperNote\s*=\s*(.+);\s*', source, flags=re.S)
        content = json.loads(match[1]) if match else ''
    images = data.get('images') or {}

    def inline(line):
        parts = re.split(r'(https?://[^\s<>"\']+)', line)
        return ''.join(f'<a href="{h(part)}" target="_blank" rel="noopener noreferrer">{h(part)}</a>' if i % 2 else h(part)
                       for i, part in enumerate(parts))

    intro = '這裡是國立臺北教育大學非官方的選課心得分享平台。歡迎大家來查課程心得、教師評價、通識課推薦、涼度、甜度與推薦程度，希望大家可以踴躍分享心得，祝福大家學業順利！(此段官腔說明是為了增加Google觸及機會:))'
    lines = [intro if line.strip() == '這裡是國立臺北教育大學非官方的選課心得分享平台。歡迎大家來查課程心得、教師評價、通識課推薦、涼度、甜度與推薦程度，希望大家可以踴躍分享心得，祝福大家學業順利！' else line for line in content.splitlines() if line.strip()]
    if not any(line.strip() == intro for line in lines):
        first_body = next((i for i, line in enumerate(lines) if not re.match(r'^##\s+', line)), len(lines))
        lines.insert(first_body, intro)
    blocks = []
    for line in lines:
        heading = re.match(r'^(#{2,3})\s+(.+)$', line)
        image = re.fullmatch(r'!\[([^\]]*)\]\(([^)]+)\)\s*', line)
        if heading:
            level = len(heading[1])
            attr = ' class="developer-note-greeting"' if level == 2 else ''
            blocks.append(f'<h{level}{attr}>{inline(heading[2])}</h{level}>')
        elif image:
            src = images.get(image[2]) or image[2]
            if re.fullmatch(r'/assets/developer-(code|spirit|hero)\.webp|data:image/webp;base64,[A-Za-z0-9+/=]+', src):
                blocks.append(f'<figure class="developer-note-meme"><img src="{h(src)}" alt="{h(image[1])}" loading="lazy" decoding="async"></figure>')
            else:
                blocks.append(f'<p class="muted">圖片無法顯示：{h(image[1])}</p>')
        else:
            blocks.append(f'<p>{inline(line)}</p>')
    return '<div class="reading-wrap developer-notes"><div class="heading"><h1>關於NTUE+</h1></div><div class="muted smalltext" style="margin-bottom:12px;line-height:1.6"><div>#ntue #NTUE #NTUE+ #國北 #國北教大 #國北好課 #課程查詢 #國北涼課推薦 #國北老師評價 #國北課程評價 #國北通識課推薦 #國北通識課評價 #國北選課 #國北選課沒地雷 #國北選課沒地雷Plus</div></div><article class="panel developer-note"><div class="developer-note-body">' + ''.join(blocks) + '</div></article></div>'


def breadcrumb_items(pages, kind, ident=None):
    if kind == 'questions':
        return []
    items = [('questions', None, '首頁')]
    if kind == 'question':
        items.append((kind, ident, pages.questions[ident]['title']))
    elif kind == 'course':
        items.extend([('courses', None, '課程心得'), (kind, ident, pages.course_label(pages.courses[ident]))])
    elif kind == 'teacher':
        items.extend([('teachers', None, '教師評價'), (kind, ident, teacher_label(ident))])
    elif kind == 'review':
        r = pages.reviews[ident]
        course = None
        name = None
        for t in targets(r):
            course = pages.courses.get(t.get('course_id'))
            names = sorted(teacher_names(t))
            if course or names:
                name = names[0] if names else None
                break
        if course:
            items.extend([('courses', None, '課程心得'), ('course', course['id'], pages.course_label(course))])
        elif name:
            items.extend([('teachers', None, '教師評價'), ('teacher', name, teacher_label(name))])
        else:
            items.append(('courses', None, '課程心得'))
        items.append((kind, ident, '單篇心得'))
    else:
        items.append((kind, None, {'courses': '課程心得', 'teachers': '教師評價', 'developer-notes': '關於NTUE+'}[kind]))
    return items


def breadcrumb_html(items):
    if not items:
        return '<nav class="breadcrumbs" id="breadcrumbs" aria-label="麵包屑導覽" hidden></nav>'
    detail = ' breadcrumb-detail' if items[-1][0] not in ('courses', 'teachers') else ''
    entries = []
    for i, (kind, ident, label) in enumerate(items):
        if i == len(items) - 1:
            entries.append(f'<li><span aria-current="page">{h(label)}</span></li>')
        else:
            act = 'nav' if ident is None else kind
            entries.append(f'<li><a href="{h(path_for(kind, ident))}" data-act="{h(act)}" data-id="{h(kind if ident is None else ident)}">{h(label)}</a></li>')
    return f'<nav class="breadcrumbs{detail}" id="breadcrumbs" aria-label="麵包屑導覽"><ol>' + ''.join(entries) + '</ol></nav>'


def breadcrumb_schema(items):
    return {'@context': 'https://schema.org', '@type': 'BreadcrumbList', 'itemListElement': [
        {'@type': 'ListItem', 'position': i, 'name': label, 'item': SITE + path_for(kind, ident)}
        for i, (kind, ident, label) in enumerate(items, 1)]}


def build_html(template, path, title, description, body, data=None, structured=None, crumbs=None):
    canonical = SITE + path
    template = re.sub(r'<title>.*?</title>', lambda _: '<title>' + h(title) + '</title>', template, count=1, flags=re.S)
    replacements = {'og:title': title, 'og:url': canonical, 'twitter:title': title}
    for name, value in replacements.items():
        template = re.sub(r'(<meta (?:name|property)="' + re.escape(name) + r'" content=")[^"]*(">)', lambda m: m[1] + h(value) + m[2], template, count=1)
    # The homepage intentionally has no fixed description; other routes retain theirs.
    if description:
        tags = (f'<meta name="description" content="{h(description)}">\n'
                f'<meta property="og:description" content="{h(description)}">\n'
                f'<meta name="twitter:description" content="{h(description)}">\n')
        template = template.replace('</head>', tags + '</head>', 1)
    template = re.sub(r'(<link rel="canonical" href=")[^"]*(">)', lambda m: m[1] + h(canonical) + m[2], template, count=1)
    template = re.sub(r'(<main\b[^>]*>).*?(</main>)', lambda m: m[1] + body + m[2], template, count=1, flags=re.S)
    template = re.sub(r'<nav\b[^>]*id="breadcrumbs"[^>]*>.*?</nav>', lambda _: breadcrumb_html(crumbs or []), template, count=1, flags=re.S)
    scripts = ''
    if crumbs:
        scripts += '<script id="breadcrumb-data" type="application/ld+json">' + script_json(breadcrumb_schema(crumbs)) + '</script>'
    if data is not None:
        scripts += '<script id="initial-data" type="application/json">' + script_json(data) + '</script>'
    if structured:
        scripts += '<script type="application/ld+json">' + script_json(structured) + '</script>'
    return template.replace('</body>', scripts + '</body>', 1)


def register_seo_routes(app, root, public_state, read_note):
    def preview():
        return os.getenv('VERCEL_ENV') in ('preview', 'development')

    def page(kind, ident=None):
        template = (root / 'frontend' / 'index.html').read_text(encoding='utf-8')
        try:
            pages = PublicPages(public_state())
            note = read_note() if kind == 'developer-notes' else None
        except SQLAlchemyError:
            return HTMLResponse(template, status_code=503, headers={'Retry-After': '60', 'X-Robots-Tag': 'noindex', 'Cache-Control': 'no-store'})
        if kind == 'developer-notes':
            result = ('關於NTUE+｜' + NAME, NOTE_DESC, note_body(note, root))
        elif kind in ('questions', 'courses', 'teachers'):
            result = pages.listing(kind)
        else:
            result = pages.detail(kind, ident)
        if result is None:
            return HTMLResponse('<!doctype html><html lang="zh-Hant"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>找不到頁面｜NTUE+</title><h1>找不到頁面</h1><p>此內容可能不存在或尚未公開。</p><a href="/">返回首頁</a></html>', status_code=404, headers={'X-Robots-Tag': 'noindex', 'Cache-Control': 'no-store'})
        title, description, body = result
        path = path_for(kind, ident)
        allowed = pages.indexable(kind, ident) and not preview()
        headers = {'Cache-Control': 'no-store'}
        if not allowed:
            headers['X-Robots-Tag'] = 'noindex, follow'
        # The platform does not record author names. Use truthful WebPage metadata
        # rather than publishing ineligible author-required forum rich-result markup.
        structured = {'@context': 'https://schema.org', '@type': 'WebPage', 'name': title, 'url': SITE + path, 'inLanguage': 'zh-Hant'} if allowed else None
        if structured is not None and description:
            structured['description'] = description
        return HTMLResponse(build_html(template, path, title, description, body, pages.data, structured, breadcrumb_items(pages, kind, ident)), headers=headers)

    @app.middleware('http')
    async def api_robots(request, call_next):
        response = await call_next(request)
        if request.url.path.startswith('/api/'):
            response.headers['X-Robots-Tag'] = 'noindex'
        return response

    @app.api_route('/', methods=['GET', 'HEAD'], include_in_schema=False)
    def home(): return page('questions')

    @app.api_route('/questions', methods=['GET', 'HEAD'], include_in_schema=False)
    def questions_redirect(): return RedirectResponse('/', status_code=308)

    @app.api_route('/courses', methods=['GET', 'HEAD'], include_in_schema=False)
    def courses(): return page('courses')

    @app.api_route('/teachers', methods=['GET', 'HEAD'], include_in_schema=False)
    def teachers(): return page('teachers')

    @app.api_route('/developer-notes', methods=['GET', 'HEAD'], include_in_schema=False)
    def developer_notes(): return page('developer-notes')

    @app.api_route('/course/{ident}', methods=['GET', 'HEAD'], include_in_schema=False)
    def course(ident: str): return page('course', ident)

    @app.api_route('/teacher/{ident:path}', methods=['GET', 'HEAD'], include_in_schema=False)
    def teacher(ident: str):
        canonical = teacher_key(ident)
        if canonical != ident:
            return RedirectResponse(path_for('teacher', canonical), status_code=308)
        return page('teacher', ident)

    @app.api_route('/review/{ident}', methods=['GET', 'HEAD'], include_in_schema=False)
    def review(ident: str): return page('review', ident)

    @app.api_route('/question/{ident}', methods=['GET', 'HEAD'], include_in_schema=False)
    def question(ident: str): return page('question', ident)

    @app.api_route('/sitemap.xml', methods=['GET', 'HEAD'], include_in_schema=False)
    def sitemap():
        try:
            pages = PublicPages(public_state())
        except SQLAlchemyError:
            return Response(status_code=503, headers={'Retry-After': '60', 'Cache-Control': 'no-store'})
        urls = ''.join('<url><loc>' + h(SITE + path) + '</loc></url>' for path in pages.sitemap_paths())
        return Response('<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' + urls + '</urlset>', media_type='application/xml', headers={'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex'})
