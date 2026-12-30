from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.account import Account
from app.models.parity import Comparison, Product, Row
from app.models.report import Comment, Report
from app.models.social import Activity, Notification, Poll
from app.models.testing import TestSession
from app.models.ticket import Ticket
from app.social.refs import split

NOUNS = {"bug": ("a bug", "bug", "in"), "feature": ("a feature request", "feature request", "for"), "idea": ("an idea", "idea", "for"),
         "feedback": ("feedback", "feedback", "on")}
CREATED = {"bug": ("reported", "a bug"), "feature": ("requested", "a feature"), "idea": ("shared", "an idea"), "feedback": ("left", "feedback")}
SITES = {"formbench": "FormBench","formai.dev": "formai.dev"}
GRADES = {"full": "Full", "partial": "Partial", "none": "Missing"}
OBSERVED = {"works": "working", "partial": "partly working", "broken": "broken", "missing": "missing"}
ROLES = {"banned": "suspended", "visitor": "a visitor", "tester": "a tester", "verified": "a verified tester", "maintainer": "a maintainer",
         "admin": "an admin"}
STATUS_ACTIVE = {
    "open": "{who} reopened {thing}",
    "triaged": "{who} triaged {thing}",
    "verified": "{who} verified {thing}",
    "in_progress": "{who} started work on {thing}",
    "fixed": "{who} marked {thing} fixed{fixed}",
    "verified_fixed": "{who} confirmed the fix for {thing}",
    "roadmap": "{who} put {thing} on the roadmap",
    "wont_fix": "{who} closed {thing} as won't fix",
    "duplicate": "{who} marked {thing} as a duplicate",
    "closed": "{who} closed {thing}",
}
STATUS_PASSIVE = {
    "open": "{Thing} was reopened",
    "triaged": "{Thing} was triaged",
    "verified": "{Thing} was verified",
    "in_progress": "Work started on {thing}",
    "fixed": "{Thing} was fixed{fixed}",
    "verified_fixed": "The fix for {thing} was confirmed",
    "roadmap": "{Thing} went on the roadmap",
    "wont_fix": "{Thing} was closed as won't fix",
    "duplicate": "{Thing} was marked as a duplicate",
    "closed": "{Thing} was closed",
}


def cap(text: str) -> str:
    return text[:1].upper() + text[1:]


def count(n: Any, one: str, many: str | None = None) -> str:
    value = int(n)
    return f"{value:,} {one if value == 1 else many or one + 's'}"


def grade(value: Any) -> str:
    return GRADES.get(str(value), str(value))


def _words(text: str) -> str:
    return text.replace("_", " ").replace("-", " ").strip()


class Phrases:
    def __init__(self, db: Session):
        self.db = db
        self._products: dict[str, str] = {}
        self._lanes: dict[str, dict[str, dict]] = {}
        self._handles: dict[str, str] = {}

    def _get(self, model: Any, key: Any) -> Any:
        if key is None or key == "":
            return None
        if isinstance(key, str):
            if not key.isdigit():
                return None
            key = int(key)
        return self.db.get(model, key)

    def product(self, pid: str | None) -> str | None:
        if not pid:
            return None
        if pid not in self._products:
            found = self.db.get(Product, pid)
            self._products[pid] = found.name if found is not None else pid
        return self._products[pid]

    def lane(self, pid: str | None, key: str | None) -> dict | None:
        if not pid or not key:
            return None
        if pid not in self._lanes:
            comp = self.db.scalars(select(Comparison).where(Comparison.product_id == pid)).first()
            self._lanes[pid] = {str(lane.get("key")): lane for lane in (comp.lanes if comp is not None else []) if isinstance(lane, dict)}
        return self._lanes[pid].get(str(key))

    def person(self, handle: str) -> str:
        if handle not in self._handles:
            found = self.db.scalars(select(Account).where(Account.handle == handle)).first()
            self._handles[handle] = (found.display_name or found.handle) if found is not None else handle
        return self._handles[handle]

    def report_of(self, ref: str | None) -> Report | None:
        kind, key = split(ref)
        if kind == "report":
            return self._get(Report, key)
        if kind == "ticket":
            ticket = self._get(Ticket, key)
            return self._get(Report, ticket.report_id) if ticket is not None else None
        if kind == "comment":
            comment = self._get(Comment, key)
            return self.report_of(comment.target) if comment is not None else None
        return None

    def place(self, report: Report | None, product: str | None = None) -> str | None:
        if report is not None:
            return self.product(report.product_id) or SITES.get(report.site or "")
        return self.product(product)

    def thing(self, report: Report | None, *, owner: str = "a", kind: str | None = None, product: str | None = None) -> str:
        chosen = report.kind if report is not None else kind
        article, noun, prep = NOUNS.get(chosen or "", ("a report", "report", "on"))
        head = f"your {noun}" if owner == "your" else article
        where = self.place(report, product)
        text = f"{head} {prep} {where}" if where else head
        return f"{text} that you follow" if owner == "follow" else text

    def about(self, ref: str | None, product: str | None = None) -> str:
        kind, key = split(ref)
        if kind == "report":
            return self.thing(self._get(Report, key), product=product)
        if kind == "poll":
            poll = self._get(Poll, key)
            name = self.product(poll.product_id if poll is not None else product)
            return f"a poll about {name}" if name else "a poll"
        if kind == "row":
            row = self.db.get(Row, key)
            name = self.product(row.product_id if row is not None else product)
            return f"a {name} capability" if name else "a capability"
        if kind == "product":
            return self.product(key) or "an app"
        if kind == "session":
            session = self._get(TestSession, key)
            name = self.product(session.product_id if session is not None else product)
            return f"a test session on {name}" if name else "a test session"
        if kind == "account":
            return f"{self.person(key)}'s profile"
        if kind == "comment":
            comment = self._get(Comment, key)
            return self.about(comment.target, product) if comment is not None else "a comment"
        if kind == "ticket":
            ticket = self._get(Ticket, key)
            return self.thing(self._get(Report, ticket.report_id)) if ticket is not None else "an issue"
        return self.product(product) or "FormBench"

    def _status(self, who: str | None, thing: str, status: str | None, fixed_in: str | None) -> str:
        fixed = f" in {fixed_in}" if fixed_in else ""
        if status not in STATUS_ACTIVE:
            return f"{who} changed the status of {thing}" if who else f"The status of {thing} changed"
        template = STATUS_ACTIVE[status] if who else STATUS_PASSIVE[status]
        return template.format(who=who, thing=thing, Thing=cap(thing), fixed=fixed)

    def _ticket(self, data: dict, ref: str | None) -> str:
        repo, number = data.get("repo"), data.get("number")
        if repo is None and split(ref)[0] == "ticket":
            ticket = self._get(Ticket, split(ref)[1])
            if ticket is not None:
                repo, number = ticket.repo, ticket.number
        if repo and number:
            return f"issue {repo}#{number}"
        return f"an issue on {repo}" if repo else "a GitHub issue"

    def _generic(self, kind: str, who: str | None, product: str | None) -> str:
        noun, _, verb = kind.partition(".")
        where = f" in {self.product(product)}" if product else ""
        if not verb:
            return f"{who or 'Someone'} was active{where}"
        article = "an" if noun[:1].lower() in "aeiou" else "a"
        if who:
            return f"{who} {_words(verb)} {article} {_words(noun)}{where}"
        return f"{cap(article)} {_words(noun)} was {_words(verb)}{where}"

    def activity(self, item: Activity, who: str | None) -> str:
        data = item.data or {}
        kind = item.kind
        name = who or "Someone"
        product = item.product_id
        if kind.startswith(("report.", "ticket.")):
            report = self.report_of(item.target)
            thing = self.thing(report, kind=data.get("kind"), product=product)
            if kind == "report.created":
                chosen = report.kind if report is not None else data.get("kind")
                verb, noun = CREATED.get(chosen or "", ("filed", "a report"))
                prep = NOUNS.get(chosen or "", ("", "", "on"))[2]
                where = self.place(report, product)
                return f"{name} {verb} {noun} {prep} {where}" if where else f"{name} {verb} {noun}"
            if kind == "report.reproduced":
                release = data.get("release") or ""
                return f"{name} reproduced {thing}" + (f" on {release}" if release else "")
            if kind == "report.verified":
                if who and data.get("via") not in ("consensus", "agent"):
                    return f"{who} verified {thing}"
                return f"{cap(thing)} was verified"
            if kind == "report.status":
                status = data.get("to") or data.get("after") or data.get("status") or (report.status if report is not None else None)
                fixed_in = data.get("fixed_in") or (report.fixed_in if report is not None else None)
                return self._status(who, thing, status, fixed_in)
            if kind == "ticket.opened":
                return f"{name} opened {self._ticket(data, item.target)} for {thing}"
            if kind == "ticket.closed":
                return f"{cap(self._ticket(data, item.target))} for {thing} was closed"
        if kind == "comment.created":
            comment = self._get(Comment, data.get("comment")) if split(item.target)[0] != "comment" else self._get(Comment, split(item.target)[1])
            parent = comment.target if comment is not None and split(item.target)[0] == "comment" else item.target
            verb = "replied on" if (comment is not None and comment.parent_id) or data.get("parent") else "commented on"
            return f"{name} {verb} {self.about(parent, product)}"
        if kind == "poll.created":
            poll = self._get(Poll, split(item.target)[1])
            official = data.get("official") if "official" in data else (poll.official if poll is not None else False)
            where = self.product(product)
            return f"{name} started {'an official' if official else 'a'} poll" + (f" about {where}" if where else "")
        if kind == "poll.closed":
            where = self.product(product)
            ballots = data.get("ballots")
            about = f" about {where}" if where else ""
            tail = f" with {count(ballots, 'ballot')}" if isinstance(ballots, int) else ""
            if data.get("auto") or not who:
                return f"A poll{about} closed{tail}"
            return f"{who} closed a poll{about}{tail}"
        if kind == "session.finished":
            session = self._get(TestSession, split(item.target)[1])
            where = self.product(product or (session.product_id if session is not None else None)) or "an app"
            release = data.get("release") or (session.release if session is not None else "")
            agent = data.get("mode") == "agent" or (session is not None and session.mode == "agent")
            subject = f"{name}'s agent" if agent else name
            rows = data.get("rows")
            if isinstance(rows, int):
                text = f"{subject} tested {count(rows, 'capability', 'capabilities')} of {where}" + (f" {release}" if release else "")
            else:
                text = f"{subject} finished a test session on {where}" + (f" {release}" if release else "")
            agreed = data.get("agreed", data.get("verified"))
            return text + (f", {agreed:,} seen the same by other testers" if isinstance(agreed, int) and agreed > 0 else "")
        if kind == "row.agreed" or (kind == "row.verified" and data.get("via") != "review"):
            where = self.product(product) or "an app"
            observed = OBSERVED.get(str(data.get("observed")))
            tail = (f" {observed}" if observed else "") + (f" on {data['release']}" if data.get("release") else "")
            if who and data.get("via") == "maintainer":
                return f"{who} noted a {where} capability as{tail or ' tested'}"
            return f"Testers agree on a {where} capability{':' + tail if tail else ''}"
        if kind == "row.verified":
            where = self.product(product) or "an app"
            observed = OBSERVED.get(str(data.get("observed")))
            release = data.get("release")
            tail = (f" as {observed}" if observed else "") + (f" on {release}" if release else "")
            return f"A reviewer verified a {where} capability{tail}"
        if kind == "grade.changed":
            where = self.product(product) or "an app"
            lane = self.lane(product, data.get("lane"))
            subject = f"{lane.get('name')} for a {where} capability" if lane and lane.get("kind") != "form" else f"a {where} capability"
            before, after = data.get("from"), data.get("to")
            if before and after:
                return f"{name} regraded {subject} from {grade(before)} to {grade(after)}"
            return f"{name} graded {subject} {grade(after)}" if after else f"{name} regraded {subject}"
        if kind in ("proposal.created", "proposal.accepted", "proposal.rejected"):
            where = self.product(product) or "an app"
            value = data.get("grade")
            if kind == "proposal.created":
                return f"{name} proposed {grade(value)} for a {where} capability" if value else f"{name} proposed a new grade for a {where} capability"
            if kind == "proposal.accepted":
                return f"{name} accepted {grade(value)} for a {where} capability" if value else f"{name} accepted a grade proposal for a {where} capability"
            return f"{name} declined a grade proposal for a {where} capability"
        if kind == "release.published":
            where = self.product(product) or "A Form app"
            version = data.get("version")
            return f"{where} {version} was released" if version else f"{where} has a new release"
        return self._generic(kind, who, product)

    def notice(self, item: Notification, who: str | None) -> str:
        data = item.data or {}
        kind = item.kind
        name = who or "Someone"
        if kind in ("comment.reply", "comment.mention", "comment.upvoted"):
            where = self.about(item.target)
            if kind == "comment.reply":
                return f"{name} replied to your comment on {where}"
            if kind == "comment.mention":
                return f"{name} mentioned you in a comment on {where}"
            return f"{name} upvoted your comment on {where}"
        if kind.startswith(("report.", "ticket.")):
            report = self.report_of(item.target)
            owner = "your" if report is not None and report.author_id == item.account_id else "follow"
            thing = self.thing(report, owner=owner, kind=data.get("kind"), product=data.get("product"))
            if kind == "report.upvoted":
                return f"{name} upvoted {thing}"
            if kind == "report.status":
                status = data.get("to") or data.get("after") or data.get("status") or (report.status if report is not None else None)
                fixed_in = data.get("fixed_in") or (report.fixed_in if report is not None else None)
                return self._status(who, thing, status, fixed_in)
            if kind == "report.verified":
                return f"{cap(thing)} was verified"
            if kind == "report.reproduced":
                return f"{name} reproduced {thing}"
            if kind == "ticket.opened":
                return f"{name} opened {self._ticket(data, item.target)} for {thing}"
            if kind == "ticket.closed":
                return f"{cap(self._ticket(data, item.target))} for {thing} was closed"
        if kind == "proposal.resolved":
            kind_ref, key = split(item.target)
            row = self.db.get(Row, key) if kind_ref == "row" else None
            where = self.product(row.product_id if row is not None else data.get("product")) or "an app"
            decision = str(data.get("decision") or data.get("status") or "")
            value = data.get("grade")
            if decision.startswith("accept"):
                return f"{name} accepted your proposal to grade a {where} capability {grade(value)}" if value else f"{name} accepted your grade proposal for a {where} capability"
            if decision.startswith("reject") or decision.startswith("decline"):
                return f"{name} declined your grade proposal for a {where} capability"
            return f"{name} resolved your grade proposal for a {where} capability"
        if kind == "release.published":
            kind_ref, key = split(item.target)
            where = self.product(key if kind_ref == "product" else data.get("product")) or "A Form app"
            version = data.get("version")
            return f"{where} {version} is out, help verify it" if version else f"{where} has a new release, help verify it"
        if kind in ("role.promoted", "role.changed"):
            role = ROLES.get(str(data.get("role")), str(data.get("role") or "a new role"))
            return f"You are now {role}" if kind == "role.promoted" else f"Your role changed: you are now {role}"
        if kind == "poll.closed":
            poll = self._get(Poll, split(item.target)[1])
            ballots = data.get("ballots", poll.ballots_count if poll is not None else None)
            head = "Your poll closed" if poll is not None and poll.created_by == item.account_id else "A poll you follow closed"
            return head + (f" with {count(ballots, 'ballot')}" if isinstance(ballots, int) else "")
        return self._generic(kind, who, None)
