# @crombolo/remote-conformance

Checks a server against Crombolo's remote protocol:

```sh
bunx crombolo-remote-conformance https://example.com --token <token> [--environment <id>] [--push]
```

Run it from the same release as the site. Without `--push` it changes nothing, but for a media item's name, which it
changes and changes back.

A site takes changes to what it serves only from a workspace, and may refuse the suite's own. A check that is refused
so passes, and nothing is changed.

What it checks is in
[`docs/remote-protocol.md`](https://github.com/kineco-au/crombolo-cms/blob/main/docs/remote-protocol.md).
