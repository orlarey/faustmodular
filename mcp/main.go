// faustmodular-mcp : lets an assistant (an MCP client, over stdio) read and change the scene open in a page of faustmodular (over a
// WebSocket on this machine). See ../Documentation/REMOTE-SPEC.md.
package main

import (
	"context"
	"flag"
	"fmt"
	"log/slog"
	"net"
	"net/url"
	"os"
	"os/signal"
	"strconv"
	"syscall"
	"time"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

// Version of the bridge ; that of the commands is in the contract.
const Version = "0.1.0"

func main() {
	app := flag.String("app", "https://orlarey.github.io/faustmodular/", "address of faustmodular")
	port := flag.Int("port", 7778, "port on this machine, the same as in the Assistant panel of faustmodular")
	timeout := flag.Duration("timeout", 2*time.Minute, "longest time of a command")
	debug := flag.Bool("debug", false, "tell more, on stderr")
	version := flag.Bool("version", false, "print the version")
	flag.Parse()
	if *version {
		fmt.Println("faustmodular-mcp", Version)
		return
	}
	level := slog.LevelWarn
	if *debug {
		level = slog.LevelInfo
	}
	// stdout is the MCP channel
	log := slog.New(slog.NewTextHandler(os.Stderr, &slog.HandlerOptions{Level: level}))
	address, err := url.Parse(*app)
	if err == nil {
		_, err = parseOrigin(address.Scheme + "://" + address.Host)
	}
	if err != nil {
		log.Error("--app is not the address of a page", "err", err)
		os.Exit(2)
	}
	contract, err := loadContract(address, keptPath(address), log)
	if err != nil {
		log.Error(err.Error())
		os.Exit(1)
	}
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()
	link := &Link{App: address, Addr: net.JoinHostPort("127.0.0.1", strconv.Itoa(*port)), Contract: contract.Version, Patience: 3 * time.Second, Beat: 20 * time.Second, Log: log}
	ended := make(chan struct{})
	go func() { link.Run(ctx); close(ended) }()
	if err := newServer(contract, link, *timeout).Run(ctx, &mcp.StdioTransport{}); err != nil && ctx.Err() == nil {
		log.Info("the MCP client left", "err", err)
	}
	stop()
	select {
	case <-ended:
	case <-time.After(time.Second):
	}
}
