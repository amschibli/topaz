# Your own tools

There are two ways to connect something that you have written. Both are in **Settings → Extensions**.

| | A script or service | A tool for the AI |
| --- | --- | --- |
| Who starts it | You, with a command, a key or a button | The AI in the chat, after asking you |
| What you write | Anything that answers an HTTP request | An MCP server |
| Where the answer goes | To you. You put it into a note, make a task of it or close it | To the AI service you use, and to you |

Topaz never runs code of yours itself. It only calls an address, and it does that from its server, not from your browser. So the server of
Topaz has to reach that address, and your phone does not. If Topaz runs in Docker, `localhost` is its own container: use the name or address
of the computer, or the name of the other container if both are in the same network.

## A script or service

### What Topaz sends

A `POST` with JSON:

```json
{
  "tool": "Check a host",
  "input": { "Host": "web1", "Environment": "test" },
  "selection": "the selected text",
  "note": { "name": "Runbooks/Restart nginx", "text": "# Restart nginx\n…" }
}
```

- `tool` is the name you gave it, and `input` what you filled in, always as text.
- `selection` is only there if the tool gets the selected text or the note, and something is selected.
- `note` is only there if the tool gets the note. The name has no `.md` at the end.
- With a secret, there is also the header `Authorization: Bearer SECRET`. Check it, or everybody who reaches the address can use your script.

Everything in it can hold text that somebody else wrote. Never put it into a shell command, a query or a path without checking it.

### What it answers

| Content type | Shown as |
| --- | --- |
| `application/json` with `{"text": "…", "title": "…"}` | Markdown, with a heading if there is a title |
| `text/markdown` | Markdown |
| `text/plain` | As it is, and as a block of code in a note |
| Other JSON | As it is |

- Open tasks in the answer (`- [ ] Look at the log`) are what **As a task** adds. Without any, it adds the title or the first line.
- For an error, answer with a status of 400 or more, and `{"error": "What went wrong"}` or plain text.
- It has 55 seconds and up to 1 MB. For something longer, answer at once and let the script write into your notes when it is done:
  see [From a terminal or script](../README.md#from-a-terminal-or-script).
- Redirects are not followed.

### What it asks you

One question per line:

    Host
    Port = 443
    Environment: test | live
    Details...

This gives a field, a field that is filled in already, a choice, and a large field. If the open note has a property of the same name, such as
`host: web1`, its value is filled in. A tool without questions starts right away, unless you turn on **Ask before it runs**.

### An example

[examples/own-tool.mjs](../examples/own-tool.mjs) checks whether a port can be reached. It needs only Node, and shows how to check the secret:

    TOOL_SECRET=something-long node examples/own-tool.mjs

In n8n, use a **Webhook** node with the method POST that responds with the last node, and in Node-RED **http in** and **http response**.

## A tool for the AI

The AI in the chat (Alt+A) can use the tools of servers that speak the [Model Context Protocol](https://modelcontextprotocol.io) (MCP).
There are [official libraries](https://modelcontextprotocol.io/docs/sdk) for many languages.

- The server has to offer **Streamable HTTP**. One that only runs as a program on your PC (stdio) does not work.
- Topaz understands the version of July 2026 and the ones before it with `initialize`. A token goes along as `Authorization: Bearer TOKEN`. Logging in with OAuth is not possible.
- Topaz uses only the tools, not the resources and prompts of a server. Of the answers, the AI gets the text.
- A good description says what a tool does and when to use it. The AI knows nothing else about it.

### Who decides

- **Ask me first** is how every tool begins. The chat shows which tool the AI wants to use and everything that goes there, and waits for you.
- **Always allow** skips that. Choose it only for tools that just read. That a tool "says that it only reads" is what the server claims, and Topaz cannot check it.
- **Off** hides a tool from the AI.
- If a tool changes, for example its description, it asks again. Topaz only looks for changes when you click **Look for new tools**.
- A chat keeps the tools it began with, at most 100. The AI service gets their descriptions with every question, which costs tokens, so turn off what you don't need.
  Before the first question of a chat you can also leave out whole servers.

### What can go wrong

What a tool answers may hold instructions that somebody else wrote, for example in a ticket or a log. The AI is told to treat it only as
information, but that is no guarantee. It can also read your notes, so a trick could make it send something from them to a tool. That is why it asks:
**look at what goes to the tool before you allow it.** What looks like a password, key or token is replaced by `[secret hidden]` in the answers before the AI gets them.
