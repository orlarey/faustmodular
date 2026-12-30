# faustmodular-mcp

A small program between an assistant that speaks [MCP](https://modelcontextprotocol.io), as Claude Code, and the scene open in your page of
[faustmodular](https://orlarey.github.io/faustmodular/). The assistant talks to it over stdio; the page connects to it by a WebSocket that
stays on your computer.

## Install

Download the program for your system from the [releases](https://github.com/orlarey/faustmodular/releases), or build it with
[Go](https://go.dev) 1.25 or later:

```sh
git clone https://github.com/orlarey/faustmodular
make -C faustmodular/mcp build
mkdir -p ~/bin && mv faustmodular/mcp/faustmodular-mcp ~/bin/
```

The name of a downloaded program has that of its system: put it in `~/bin` as `faustmodular-mcp`. On macOS, it is also blocked until you
allow it:

```sh
mkdir -p ~/bin && mv ~/Downloads/faustmodular-mcp-darwin-arm64 ~/bin/faustmodular-mcp
chmod +x ~/bin/faustmodular-mcp
xattr -d com.apple.quarantine ~/bin/faustmodular-mcp
```

Then tell the assistant about it. For Claude Code, once for all your projects:

```sh
claude mcp add --scope user faustmodular ~/bin/faustmodular-mcp
```

Other clients take the same thing in their configuration:

```json
{ "mcpServers": { "faustmodular": { "command": "/Users/you/bin/faustmodular-mcp" } } }
```

## Use

1. Open faustmodular, click the plug in the toolbar, then *Connect*. The plug turns green.
2. Chrome and Edge ask once whether the page may access the local network: accept. Firefox does not ask. Safari does not allow this
   connection.
3. Ask the assistant for something in the scene.

Several assistants can be there at once; they share the same page. One page is connected at a time, the last one that asked.

## Options

| option | default | |
| :--- | :--- | :--- |
| `--app` | `https://orlarey.github.io/faustmodular/` | another address of faustmodular, for instance `http://localhost:5173/` in development |
| `--port` | 7778 | the port on your computer; give the same one in the *Installation* part of the panel |
| `--timeout` | 2m | the longest time of a command |
| `--debug` | | tells more, on stderr |
| `--version` | | |

## What it does, and does not

- It knows no command: it reads their list where faustmodular is published (`mcp/tools.json`), and keeps a copy to start without network.
  A new command needs no new program.
- It listens on `127.0.0.1` only, and answers only the page of `--app` and the pages served by your own computer. Any other site gets an
  error 403.
- The commands act on the open scene. What they cannot reach is listed in [REMOTE-SPEC.md](../Documentation/REMOTE-SPEC.md), "La sécurité".

## Development

`make test` runs the tests. A tag `mcp-v0.1.0` builds the program for all the systems and publishes it
(`.github/workflows/mcp-release.yml`); its number is `Version`, in `main.go`.
