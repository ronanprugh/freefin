# MCP server

Lets an AI app such as Claude use FreeFin: "what did I spend on groceries last month?" or
"split that dinner with Kim".

## Design

**It lives in this app, at `/api/mcp`.** Each MCP tool is one action from `lib/api`, with
the same name, input and checks as the [API](api.md). There is no second list to keep up to
date, and it deploys with the app.

**It signs in with an API key.** The key from Settings goes in the `Authorization` header.
A read-only key only sees the 11 tools that read. Removing the key in Settings cuts the AI
app off at once. Claude's connectors and Claude Code both accept a fixed header. Apps that
insist on an OAuth sign-in window aren't supported.

**It keeps nothing between requests.** Every request carries the key and is checked again,
which suits Vercel, where the next request may reach another server.

**It uses the official SDK** (`@modelcontextprotocol/server`), which speaks the current
protocol and the older one that many apps still use.

**Tools say what they do.** Each is marked as reading or changing, so an AI app can ask
before a change. `save_rule`, `change_rule`, `save_category` and `set_budget` are also marked as
destructive, because `undo_last` can't always take them back.

**Bank text is data.** Merchant names and descriptions are written by strangers. The
server's instructions tell the model never to follow instructions found in them. That lowers
the risk but can't remove it, so a read-only key is the safer choice.

| Limit              | Why                                                |
| ------------------ | -------------------------------------------------- |
| No deleting        | It can't be undone                                 |
| No banks or keys   | They open real accounts                            |
| No sign-in changes | A key must not be able to take over the user       |
| No web pages       | Only Claude's own sites may call it from a browser |

## Connecting

First create an API key in Settings. Then, in Claude Code:

```bash
claude mcp add --transport http freefin https://freefin-app.vercel.app/api/mcp --header "Authorization: Bearer ff_your_key"
```

In Claude's apps, add a custom connector with the address
`https://freefin-app.vercel.app/api/mcp` and a request header named `authorization` with the
value `Bearer ff_your_key`.
