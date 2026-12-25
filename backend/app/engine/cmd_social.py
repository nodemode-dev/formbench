from app.engine.commands import Ctx, command
from app.social import feed, follows, leaders, polls, votes
from app.social.refs import canon_all

TARGET = {"type": "string", "required": True, "description": "A reference such as report:12, comment:5, poll:3, row:formvis.r001 or product:formvis"}
PAGE = {"cursor": {"type": "integer", "description": "The next value from the previous page"},
        "limit": {"type": "integer", "description": "Items per page, 20 by default and at most 50"}}


@command("votes.cast", "Vote on a report, comment, poll, row or app",
         {"target": TARGET,
          "dimension": {"type": "string", "required": True, "enum": ["up", "stance", "matters", "rating"],
                        "description": "up on reports, comments and polls; stance and matters on rows; rating on apps"},
          "value": {"type": "integer", "description": "1 or 0 for up and matters, 1 to 5 for rating; 0 clears the vote"},
          "stance": {"type": "string", "enum": ["agree", "disagree"], "description": "For stance votes; leave out or null to clear"},
          "grade": {"type": "string", "enum": ["full", "partial", "none"], "description": "The grade you would give, with a disagree stance"}},
         role="tester", scope="report", tool="cast_vote", rate="120/hour",
         when="Use when the person wants to upvote a report or comment, agree or disagree with a row's grade, mark a row as mattering, or rate an app.")
def votes_cast(ctx: Ctx, target: str, dimension: str, value: int | None = None, stance: str | None = None, grade: str | None = None) -> dict:
    return votes.cast(ctx, target, dimension, value, stance, grade)


@command("votes.tally", "Read vote counts for many targets at once",
         {"targets": {"type": "array", "required": True, "items": {"type": "string"}, "description": "Up to 400 target references"}},
         mutates=False, tool="get_vote_tallies",
         when="Use to read upvotes, agree and disagree counts, matters counts or ratings for a list of reports, comments, polls, rows or apps.")
def votes_tally(ctx: Ctx, targets: list) -> dict:
    return votes.tallies(ctx.db, canon_all(targets, 400), ctx.account_id)


@command("polls.list", "List community polls",
         {"status": {"type": "string", "enum": ["open", "closed", "all"], "description": "open by default"},
          "scope": {"type": "string", "enum": ["family", "product", "site"]},
          "product": {"type": "string", "description": "An app id such as formvis"}, **PAGE},
         mutates=False, tool="list_polls",
         when="Use to see which polls are open or closed, optionally for one app, before voting or reporting results.")
def polls_list(ctx: Ctx, status: str | None = None, scope: str | None = None, product: str | None = None, cursor: int | None = None,
               limit: int | None = None) -> dict:
    return polls.listing(ctx, status, scope, product, cursor, limit)


@command("polls.get", "Read one poll with its options and, when visible, its results",
         {"poll": {"type": "integer", "required": True, "description": "The poll id"}},
         mutates=False, tool="get_poll",
         when="Use to read a poll's question, options and results, and to find option ids before voting.")
def polls_get(ctx: Ctx, poll: int) -> dict:
    return polls.get(ctx, poll)


@command("polls.create", "Start a poll",
         {"question": {"type": "string", "required": True, "maxLength": 240},
          "options": {"type": "array", "required": True, "items": {"type": "string", "maxLength": 160}, "description": "2 to 10 distinct answers"},
          "kind": {"type": "string", "required": True, "enum": ["single", "multiple", "ranked"]},
          "description": {"type": "string", "maxLength": 4000, "description": "Markdown context shown under the question"},
          "product": {"type": "string", "description": "An app id when the poll is about one app"},
          "site": {"type": "string", "enum": ["formbench", "formai.dev"], "description": "A site when the poll is about a website"},
          "closes_at": {"type": "string", "description": "ISO date and time in the future when voting ends"},
          "results_visibility": {"type": "string", "enum": ["always", "after_vote", "after_close"], "description": "after_vote by default"},
          "max_choices": {"type": "integer", "description": "For multiple choice polls, the most options one ballot may pick"},
          "official": {"type": "boolean", "description": "Maintainers only: mark the poll as official"}},
         role="tester", scope="report", tool="create_poll", rate="30/hour",
         when="Use when the person wants to ask the community a question with fixed answers about the Form family, one app or a site.")
def polls_create(ctx: Ctx, question: str, options: list, kind: str, description: str | None = None, product: str | None = None,
                 site: str | None = None, closes_at: str | None = None, results_visibility: str | None = None,
                 max_choices: int | None = None, official: bool | None = None) -> dict:
    return polls.create(ctx, question, options, kind, description, product, site, closes_at, results_visibility, max_choices, official)


@command("polls.vote", "Cast or replace your ballot in a poll",
         {"poll": {"type": "integer", "required": True, "description": "The poll id"},
          "choices": {"type": "array", "required": True, "items": {"type": "integer"},
                      "description": "Option ids; one for single, up to max_choices for multiple, best first for ranked"}},
         role="tester", scope="report", tool="vote_in_poll", rate="120/hour",
         when="Use when the person picks answers in an open poll; voting again replaces their earlier ballot.")
def polls_vote(ctx: Ctx, poll: int, choices: list) -> dict:
    return polls.vote(ctx, poll, choices)


@command("polls.close", "Close a poll now",
         {"poll": {"type": "integer", "required": True, "description": "The poll id"}},
         role="tester", scope="report", tool="close_poll",
         when="Use when the person who started a poll, or a maintainer, wants to end voting before its closing time.")
def polls_close(ctx: Ctx, poll: int) -> dict:
    return polls.close_cmd(ctx, poll)


@command("follows.set", "Follow or unfollow something",
         {"target": TARGET, "on": {"type": "boolean", "required": True, "description": "true to follow, false to stop"}},
         role="tester", scope="report", tool="follow", rate="240/hour",
         when="Use when the person wants notifications and feed updates about an app, row, report, poll or person, or wants to stop them.")
def follows_set(ctx: Ctx, target: str, on: bool) -> dict:
    return follows.set_follow(ctx, target, on)


@command("follows.state", "Read follower counts and whether you follow",
         {"targets": {"type": "array", "required": True, "items": {"type": "string"}, "description": "Up to 400 target references"}},
         mutates=False, tool="get_follow_state",
         when="Use to check whether the person follows some targets and how many followers each has.")
def follows_state(ctx: Ctx, targets: list) -> dict:
    return follows.state(ctx, canon_all(targets, 400))


@command("follows.list", "List everything you follow", mutates=False, role="tester", scope="read", tool="list_follows",
         when="Use to see which apps, rows, reports, polls and people the person follows.")
def follows_list(ctx: Ctx) -> list:
    return follows.listing(ctx)


@command("feed.list", "Read the public activity feed",
         {"scope": {"type": "string", "enum": ["all", "following", "product"], "description": "all by default; following needs sign-in"},
          "product": {"type": "string", "description": "An app id; required with scope product and a filter otherwise"},
          "kinds": {"type": "array", "items": {"type": "string"}, "description": "Activity kinds such as report.created, or families such as report"},
          "actor": {"type": "string", "description": "Only activity by this account handle"}, **PAGE},
         mutates=False, tool="list_activity",
         when="Use to see what happened recently across the Form family, in one app, by one person or in what the person follows.")
def feed_list(ctx: Ctx, scope: str | None = None, product: str | None = None, kinds: list | None = None, actor: str | None = None,
              cursor: int | None = None, limit: int | None = None) -> dict:
    return feed.listing(ctx, scope, product, kinds, actor, cursor, limit)


@command("notifications.list", "Read your notifications",
         {"unread_only": {"type": "boolean", "description": "Only notifications not yet read"}, **PAGE},
         mutates=False, role="tester", scope="read", tool="list_notifications",
         when="Use to see replies, status changes, verifications and other news addressed to the person, newest first.")
def notifications_list(ctx: Ctx, unread_only: bool | None = None, cursor: int | None = None, limit: int | None = None) -> dict:
    return feed.notifications(ctx, unread_only, cursor, limit)


@command("notifications.read", "Mark notifications read",
         {"ids": {"type": "array", "items": {"type": "integer"}, "description": "Notification ids to mark read"},
          "all": {"type": "boolean", "description": "true marks every notification read"}},
         role="tester", scope="read", tool="mark_notifications_read",
         when="Use after the person has seen their notifications, for some ids or all at once.")
def notifications_read(ctx: Ctx, ids: list | None = None, all: bool | None = None) -> dict:
    return feed.mark_read(ctx, ids, all)


@command("leaderboards.people", "Rank the community's top testers or reporters",
         {"kind": {"type": "string", "required": True, "enum": ["testers", "reporters"]}},
         mutates=False, tool="get_people_leaderboard",
         when="Use to see who contributed most: testers by reputation and results a reviewer verified, reporters by verified reports.")
def leaderboards_people(ctx: Ctx, kind: str) -> list:
    return leaders.people(ctx, kind)
