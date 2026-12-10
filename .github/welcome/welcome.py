"""Monthly welcome email for new Dyski mailing list subscribers (Kit free plan has no automatic welcome email).

Run on the 12th of each month by .github/workflows/welcome.yml. It finds active subscribers who were neither moved
across from Mailchimp (tag "Imported from Mailchimp") nor welcomed before (tag "Welcome sent"), tags them
"Welcome <date>", and schedules one broadcast of welcome_email.html to that tag for 9am on the 14th, so it sits in
Kit's Broadcasts for two days where it can be checked, edited or cancelled. It then tags them "Welcome sent" so they
are never sent it twice. welcome_now.html is the "right now" section, updated with each month's newsletter.
Needs the KIT_API_KEY secret (a Kit V4 API key). MODE=dry lists who would get it and changes nothing;
MODE=draft makes a preview draft in Kit (to the empty tag "Welcome preview") and tags nobody.
"""
import datetime, json, os, sys, urllib.error, urllib.parse, urllib.request

API = 'https://api.kit.com'
SKIP_TAGS = ('Imported from Mailchimp', 'Welcome sent')
SUBJECT = 'Welcome to Dyski'
PREVIEW = 'Thanks for joining the Dyski mailing list'
NEWSLETTER_PAGE = 'https://dyski.kit.com/'
TEMPLATE = 'Text only'  # plain template; the Dyski newsletter look (header, card, colours) is in welcome_email.html
HERE = os.path.dirname(os.path.abspath(__file__))


def http(key):
    def call(method, path, body=None, query=None):
        url = API + path + ('?' + urllib.parse.urlencode(query) if query else '')
        data = json.dumps(body).encode() if body is not None else None
        req = urllib.request.Request(url, data=data, method=method, headers={
            'X-Kit-Api-Key': key, 'Accept': 'application/json', 'Content-Type': 'application/json'})
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                raw = r.read()
                return json.loads(raw) if raw else {}
        except urllib.error.HTTPError as e:
            print('Kit said %s to %s %s: %s' % (e.code, method, path, e.read().decode('utf-8', 'replace')[:500]))
            raise
    return call


def all_pages(kit, path, key, query=None):
    q = dict(query or {}, per_page=1000)
    out = []
    while True:
        r = kit('GET', path, query=q)
        out += r.get(key, [])
        p = r.get('pagination') or {}
        if not p.get('has_next_page'):
            return out
        q['after'] = p['end_cursor']


def tag_id(kit, name, create=True):
    for t in all_pages(kit, '/v4/tags', 'tags'):
        if t['name'] == name:
            return t['id']
    if not create:
        return None
    return kit('POST', '/v4/tags', {'name': name})['tag']['id']


def with_template(kit, body):
    try:
        for t in all_pages(kit, '/v4/email_templates', 'email_templates'):
            if t.get('name') == TEMPLATE:
                print('Using the %s email template (%s)' % (TEMPLATE, t['id']))
                return dict(body, email_template_id=t['id'])
    except Exception as e:
        print('Could not list email templates: %s' % e)
    print('No %s email template found, so Kit\'s default is used' % TEMPLATE)
    return body


def latest_newsletter(kit):
    try:
        sent = [b for b in all_pages(kit, '/v4/broadcasts', 'broadcasts') if b.get('public') and b.get('public_url') and b.get('send_at')]
    except Exception:
        sent = []
    return max(sent, key=lambda b: b['send_at'])['public_url'] if sent else NEWSLETTER_PAGE


def build_html(kit):
    html = open(os.path.join(HERE, 'welcome_email.html'), encoding='utf-8').read()
    now_path = os.path.join(HERE, 'welcome_now.html')
    now = open(now_path, encoding='utf-8').read() if os.path.exists(now_path) else ''
    return html.replace('{{RIGHT_NOW}}', now).replace('{{LATEST_NEWSLETTER}}', latest_newsletter(kit))


def draft(kit, today):
    preview = tag_id(kit, 'Welcome preview')
    now = datetime.datetime.now(datetime.timezone.utc).replace(microsecond=0).isoformat()
    kit('POST', '/v4/broadcasts', with_template(kit, {
        'subject': SUBJECT, 'preview_text': PREVIEW, 'description': 'Welcome email preview ' + today,
        'content': build_html(kit), 'public': False, 'published_at': now, 'send_at': None,
        'subscriber_filter': [{'all': [{'type': 'tag', 'ids': [preview]}], 'any': None, 'none': None}]}))
    print('Preview draft made in Kit')
    return {'sent_to': 0}


def run(kit, today=None, dry_run=False, mode=None):
    today = today or datetime.date.today().isoformat()
    if mode == 'draft':
        return draft(kit, today)
    dry_run = dry_run or mode == 'dry'
    skip = set()
    for name in SKIP_TAGS:
        tid = tag_id(kit, name, create=False)
        if tid:
            skip |= {s['id'] for s in all_pages(kit, '/v4/tags/%d/subscribers' % tid, 'subscribers')}
    new = [s for s in all_pages(kit, '/v4/subscribers', 'subscribers', {'status': 'active'}) if s['id'] not in skip]
    print('%d new subscriber(s) to welcome' % len(new))
    if not new or dry_run:
        return {'sent_to': len(new)}
    batch = tag_id(kit, 'Welcome ' + today)
    done = tag_id(kit, 'Welcome sent')
    for s in new:
        kit('POST', '/v4/tags/%d/subscribers/%d' % (batch, s['id']), {})
    html = build_html(kit)
    day = datetime.date.fromisoformat(today) + datetime.timedelta(days=2)
    send = datetime.datetime(day.year, day.month, day.day, 9, 0, tzinfo=datetime.timezone.utc).isoformat()
    now = datetime.datetime.now(datetime.timezone.utc).replace(microsecond=0).isoformat()
    kit('POST', '/v4/broadcasts', with_template(kit, {
        'subject': SUBJECT, 'preview_text': PREVIEW, 'description': 'Welcome email ' + today,
        'content': html, 'public': False, 'published_at': now, 'send_at': send,
        'subscriber_filter': [{'all': [{'type': 'tag', 'ids': [batch]}], 'any': None, 'none': None}]}))
    for s in new:
        kit('POST', '/v4/tags/%d/subscribers/%d' % (done, s['id']), {})
    return {'sent_to': len(new)}


if __name__ == '__main__':
    key = os.environ.get('KIT_API_KEY')
    if not key:
        print('No KIT_API_KEY secret yet, so nothing was sent.')
        sys.exit(0)
    run(http(key), mode=os.environ.get('MODE') or ('dry' if os.environ.get('DRY_RUN') == '1' else None))
