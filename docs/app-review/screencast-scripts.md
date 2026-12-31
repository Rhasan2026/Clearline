# App Review Screencast Scripts (Phase P8)

All recordings: 1080p minimum, English UI, ≤ 3 minutes each, fictional tenant data, PII blurred, cursor visible, showing **both the permission grant and the resulting API effect**.

## Meta Minimal Permission Set

1. `pages_manage_posts` — Connect Page via OAuth, compose a scheduled post, publish, show returned `externalPostId`.
2. `pages_read_engagement` — View incoming comment event arriving through verified HMAC-SHA256 webhook log.
3. `pages_manage_metadata` — Toggle webhook subscription state inside Connected Accounts.
4. `instagram_basic` — Resolve connected Instagram Professional account & display scopes.
5. `instagram_content_publish` — Publish an Instagram post from the Content Calendar composer.
6. `instagram_manage_comments` — Read a comment in Unified Inbox and dispatch a filtered reply.
7. `instagram_manage_messages` — Dispatch a single 7-day Private Reply linked to a user-initiated comment.

## TikTok Content Posting API

- Fetch `creator_info`, display creator nickname, show non-default privacy dropdown, disable Comment/Duet/Stitch controls when API disallows, label unaudited org posts `SELF_ONLY`, and verify zero superimposed watermark/logo/promo text (INV-3 / INV-4).

## YouTube Data API v3

- Scopes: `youtube.upload`, `youtube.force-ssl`, `yt-analytics.readonly`.
- Show live PT-day quota tracker (`10,000` units/day pool, `50` units per `comments.insert`, separate `100/day` buckets for `search.list` and `videos.insert`).
