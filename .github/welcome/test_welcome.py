"""Tests for the monthly welcome email job. Run: python3 -m unittest discover .github/welcome"""
import os, sys, unittest
sys.path.insert(0, os.path.dirname(__file__))
import welcome


class FakeKit:
    """In-memory stand in for the Kit API v4 calls the job makes."""
    def __init__(self, subscribers, tags, broadcasts=()):
        self.subs = subscribers          # list of dicts: id, email_address, state, tags (list of names)
        self.tags = dict(tags)           # name -> id
        self.broadcasts = list(broadcasts)
        self.created = []
        self.calls = []

    def __call__(self, method, path, body=None, query=None):
        self.calls.append((method, path, body, query))
        q = query or {}
        if method == 'GET' and path == '/v4/subscribers':
            return {'subscribers': [s for s in self.subs if s['state'] == 'active'], 'pagination': {'has_next_page': False}}
        if method == 'GET' and path == '/v4/tags':
            return {'tags': [{'id': i, 'name': n} for n, i in self.tags.items()], 'pagination': {'has_next_page': False}}
        if method == 'POST' and path == '/v4/tags':
            i = 900 + len(self.tags); self.tags[body['name']] = i
            return {'tag': {'id': i, 'name': body['name']}}
        if method == 'GET' and path.startswith('/v4/tags/') and path.endswith('/subscribers'):
            tid = int(path.split('/')[3]); name = [n for n, i in self.tags.items() if i == tid][0]
            return {'subscribers': [s for s in self.subs if name in s['tags'] and s['state'] == 'active'], 'pagination': {'has_next_page': False}}
        if method == 'POST' and path.startswith('/v4/tags/') and '/subscribers/' in path:
            parts = path.split('/'); tid, sid = int(parts[3]), int(parts[5])
            name = [n for n, i in self.tags.items() if i == tid][0]
            [s for s in self.subs if s['id'] == sid][0]['tags'].append(name)
            return {'subscriber': {'id': sid}}
        if method == 'GET' and path == '/v4/email_templates':
            return {'email_templates': [{'id': 42, 'name': 'Text only', 'is_default': True}, {'id': 7, 'name': 'Platform', 'is_default': False}], 'pagination': {'has_next_page': False}}
        if method == 'GET' and path == '/v4/broadcasts':
            return {'broadcasts': self.broadcasts, 'pagination': {'has_next_page': False}}
        if method == 'POST' and path == '/v4/broadcasts':
            self.created.append(body); return {'broadcast': {'id': 1}}
        raise AssertionError('unexpected call ' + method + ' ' + path)


def sub(i, email, *tags, state='active'):
    return {'id': i, 'email_address': email, 'state': state, 'tags': list(tags)}


class WelcomeTest(unittest.TestCase):
    def test_sends_once_to_new_people_only(self):
        kit = FakeKit([sub(1, 'old@x.com', 'Imported from Mailchimp'), sub(2, 'new@x.com'), sub(3, 'done@x.com', 'Welcome sent'),
                       sub(4, 'gone@x.com', state='cancelled'), sub(5, 'new2@x.com', 'Sound Maps Duets')],
                      {'Imported from Mailchimp': 10, 'Welcome sent': 11, 'Sound Maps Duets': 12})
        r = welcome.run(kit, today='2027-01-14')
        self.assertEqual(r['sent_to'], 2)
        self.assertEqual(len(kit.created), 1)
        b = kit.created[0]
        self.assertEqual(b['subject'], 'Welcome to Dyski')
        self.assertEqual(b['preview_text'], 'Thanks for joining the Dyski mailing list')
        self.assertFalse(b['public'])
        self.assertIsNotNone(b['send_at'])
        tid = kit.tags['Welcome 2027-01-14']
        self.assertEqual(b['subscriber_filter'], [{'all': [{'type': 'tag', 'ids': [tid]}], 'any': None, 'none': None}])
        due = sorted(s['email_address'] for s in kit.subs if 'Welcome 2027-01-14' in s['tags'])
        self.assertEqual(due, ['new2@x.com', 'new@x.com'])
        # everyone sent to is marked so next month skips them
        self.assertEqual(sorted(s['id'] for s in kit.subs if 'Welcome sent' in s['tags']), [2, 3, 5])
        again = welcome.run(kit, today='2027-02-14')
        self.assertEqual(again['sent_to'], 0)
        self.assertEqual(len(kit.created), 1, 'nobody new, so no second email')

    def test_nothing_sent_when_nobody_is_new(self):
        kit = FakeKit([sub(1, 'old@x.com', 'Imported from Mailchimp')], {'Imported from Mailchimp': 10})
        self.assertEqual(welcome.run(kit, today='2027-01-14')['sent_to'], 0)
        self.assertEqual(kit.created, [])

    def test_dry_run_changes_nothing(self):
        kit = FakeKit([sub(2, 'new@x.com')], {'Imported from Mailchimp': 10})
        r = welcome.run(kit, today='2027-01-14', dry_run=True)
        self.assertEqual(r['sent_to'], 1)
        self.assertEqual(kit.created, [])
        self.assertFalse([c for c in kit.calls if c[0] == 'POST'])

    def test_latest_newsletter_link_is_the_newest_public_one(self):
        kit = FakeKit([sub(2, 'new@x.com')], {},
                      broadcasts=[{'id': 7, 'public': True, 'send_at': '2026-12-01T09:00:00Z', 'public_url': 'https://dyski.kit.com/posts/december'},
                                  {'id': 8, 'public': True, 'send_at': '2027-01-01T09:00:00Z', 'public_url': 'https://dyski.kit.com/posts/january'},
                                  {'id': 9, 'public': False, 'send_at': '2027-01-10T09:00:00Z', 'public_url': None}])
        welcome.run(kit, today='2027-01-14')
        self.assertIn('href="https://dyski.kit.com/posts/january"', kit.created[0]['content'])

    def test_latest_newsletter_link_falls_back_to_the_newsletter_page(self):
        kit = FakeKit([sub(2, 'new@x.com')], {})
        welcome.run(kit, today='2027-01-14')
        self.assertIn('href="https://dyski.kit.com/"', kit.created[0]['content'])
        self.assertNotIn('{{', kit.created[0]['content'])
        self.assertNotIn('mailchi', kit.created[0]['content'])


if __name__ == '__main__':
    unittest.main()


class DraftAndScheduleTest(unittest.TestCase):
    def test_draft_makes_a_preview_in_kit_and_tags_nobody(self):
        kit = FakeKit([sub(2, 'new@x.com')], {})
        r = welcome.run(kit, today='2026-12-10', mode='draft')
        self.assertEqual(len(kit.created), 1)
        b = kit.created[0]
        self.assertIsNone(b['send_at'])
        self.assertEqual(b['subject'], 'Welcome to Dyski')
        self.assertEqual(b['subscriber_filter'][0]['all'][0]['ids'], [kit.tags['Welcome preview']])
        self.assertEqual(kit.subs[0]['tags'], [], 'nobody is tagged by a preview')

    def test_monthly_run_is_scheduled_two_days_ahead_so_it_can_be_checked(self):
        kit = FakeKit([sub(2, 'new@x.com')], {})
        welcome.run(kit, today='2027-01-12')
        self.assertEqual(kit.created[0]['send_at'], '2027-01-14T09:00:00+00:00')

    def test_right_now_section_is_in_the_email(self):
        kit = FakeKit([sub(2, 'new@x.com')], {})
        welcome.run(kit, today='2027-01-12')
        c = kit.created[0]['content']
        self.assertIn('what’s happening with Dyski right now', c)
        self.assertLess(c.index('Expect a monthly update'), c.index('right now'))
        self.assertLess(c.index('right now'), c.index('Thanks,'))
        self.assertNotIn('{{', c)


class TemplateTest(unittest.TestCase):
    def test_uses_the_same_template_as_the_newsletters(self):
        kit = FakeKit([sub(2, 'new@x.com')], {})
        welcome.run(kit, today='2027-01-12')
        self.assertEqual(kit.created[0]['email_template_id'], 42)
        welcome.run(FakeKit([sub(2, 'n@x.com')], {}), today='2027-01-12', mode='draft')

    def test_preview_draft_uses_it_too(self):
        kit = FakeKit([sub(2, 'new@x.com')], {})
        welcome.run(kit, today='2027-01-12', mode='draft')
        self.assertEqual(kit.created[0]['email_template_id'], 42)


class NoTemplateTest(unittest.TestCase):
    def test_without_the_template_the_field_is_left_out(self):
        kit = FakeKit([sub(2, 'new@x.com')], {})
        orig = kit.__call__
        def call(method, path, body=None, query=None):
            if path == '/v4/email_templates':
                return {'email_templates': [{'id': 3, 'name': 'Platform'}], 'pagination': {'has_next_page': False}}
            return orig(method, path, body, query)
        welcome.run(call, today='2027-01-12', mode='draft')
        self.assertNotIn('email_template_id', kit.created[0])


class LookTest(unittest.TestCase):
    def test_email_is_a_centred_card_like_the_newsletters_not_full_width(self):
        kit = FakeKit([sub(2, 'new@x.com')], {})
        welcome.run(kit, today='2027-01-12', mode='draft')
        c = kit.created[0]['content']
        self.assertIn('max-width:600px', c)
        self.assertIn('background:#dddcc0', c)
        self.assertIn('background:#000000', c)
        self.assertLess(c.index('dyski-logo.png'), c.index('Hello and thanks'))
